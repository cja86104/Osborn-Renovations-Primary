-- 0031 · Customers: Archive and Delete (Chris, 10 Dec 2026). Spec: docs/superpowers/specs/2026-12-10-customer-archive-delete-design.md.
-- Tests: tests/isolated/customer-archive-delete.test.ts.
--   Archive (owner and office): takes a customer off the lists, undoable; refused while they have an open lead.
--   Delete (owner only): removes the customer completely and wipes their personal details from the audit log;
--   refused while they have any job (contracts and payments are records to keep).

-- ───────────────────────── 1 · Archive columns ─────────────────────────
-- Set only by archive_customer / restore_customer (no column grant).
alter table public.customers
  add column archived_at timestamptz,
  add column archived_by uuid references auth.users (id) on delete set null,
  add constraint customers_archive_complete check (archived_at is not null or archived_by is null);
create index customers_archived_idx on public.customers (archived_at desc) where archived_at is not null;
update public.audit_field_policy set columns = columns || array['archived_at', 'archived_by'] where table_name = 'customers';

-- ───────────────────────── 2 · Archive and restore ─────────────────────────
create function public.archive_customer(p_customer uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.require_org_staff();
  perform 1 from public.customers where id = p_customer for update;
  if not found then
    raise exception 'Customer not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.leads where customer_id = p_customer and stage not in ('won', 'lost')) then
    raise exception 'Win or lose their open leads first' using errcode = '22023';
  end if;
  update public.customers set archived_at = now(), archived_by = auth.uid() where id = p_customer and archived_at is null;
end;
$$;

create function public.restore_customer(p_customer uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.require_org_staff();
  update public.customers set archived_at = null, archived_by = null where id = p_customer;
  if not found then
    raise exception 'Customer not found' using errcode = 'P0002';
  end if;
end;
$$;

-- A new lead for an archived customer is refused (create_lead locks the customer for share before inserting).
create function public.refuse_lead_for_archived_customer() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.customers where id = new.customer_id and archived_at is not null) then
    raise exception 'This customer is archived. Restore them first.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger leads_customer_not_archived before insert on public.leads
  for each row execute function public.refuse_lead_for_archived_customer();

-- ───────────────────────── 3 · Delete ─────────────────────────
-- Owner only. The typed name must match (case and spacing don't count). Returns the storage paths of the photos it
-- removed, for the server to delete from storage right after.
create function public.delete_customer(p_customer uuid, p_confirm_name text) returns text[]
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.customers;
  v_properties uuid[];
  v_leads uuid[];
  v_activities uuid[];
  v_visits uuid[];
  v_files uuid[];
  v_paths text[];
  v_erased constant jsonb := jsonb_build_object('erased', true);
begin
  if public.app_role() is distinct from 'owner' then
    raise exception 'Only the owner can delete a customer' using errcode = '42501';
  end if;
  select * into v from public.customers where id = p_customer for update;
  if not found then
    raise exception 'Customer not found' using errcode = 'P0002';
  end if;
  if lower(regexp_replace(btrim(coalesce(p_confirm_name, '')), '\s+', ' ', 'g')) <> lower(regexp_replace(btrim(v.display_name), '\s+', ' ', 'g')) then
    raise exception 'Type the customer''s name exactly to delete them' using errcode = '22023';
  end if;

  select coalesce(array_agg(id), '{}') into v_properties from public.properties where customer_id = p_customer;
  if exists (select 1 from public.jobs where customer_id = p_customer or property_id = any (v_properties)) then
    raise exception 'This customer has a job. Archive them instead.' using errcode = '22023';
  end if;

  select coalesce(array_agg(id), '{}') into v_leads from public.leads where customer_id = p_customer;
  select coalesce(array_agg(id), '{}') into v_activities from public.lead_activities where lead_id = any (v_leads);
  select coalesce(array_agg(id), '{}') into v_visits from public.site_visits where lead_id = any (v_leads);
  select coalesce(array_agg(id), '{}'), coalesce(array_agg(path), '{}') into v_files, v_paths
    from public.files where lead_id = any (v_leads);

  -- Other customers' leads that name them as the referrer (Chris: they become source Other).
  update public.leads
    set source = 'other', source_note = 'Referral (customer removed)', referred_by_customer_id = null
    where referred_by_customer_id = p_customer and customer_id <> p_customer;

  delete from public.notifications where entity_id = any (v_leads);
  if v.email is not null then
    delete from public.outbound_operations
      where recipient = v.email and template in ('visit_confirmation', 'visit_reminder', 'proposal_nudge');
  end if;
  delete from public.files where id = any (v_files) and derivative_of is not null;
  delete from public.files where id = any (v_files);
  delete from public.site_visits where id = any (v_visits);
  delete from public.lead_activities where id = any (v_activities);
  delete from public.leads where id = any (v_leads);
  delete from public.properties where id = any (v_properties);
  delete from public.customers where id = p_customer;

  -- Wipe their personal details from the audit history, the delete rows just written included (Chris). The rows stay
  -- with table, row, action, actor and time.
  update public.audit_log set
      before = case when before is null then null else v_erased end,
      after = case when after is null then null else v_erased end
    where (table_name = 'customers' and row_id = p_customer::text)
      or (table_name = 'properties' and row_id = any (select unnest(v_properties)::text))
      or (table_name = 'leads' and row_id = any (select unnest(v_leads)::text))
      or (table_name = 'lead_activities' and row_id = any (select unnest(v_activities)::text))
      or (table_name = 'site_visits' and row_id = any (select unnest(v_visits)::text))
      or (table_name = 'files' and row_id = any (select unnest(v_files)::text));
  return v_paths;
end;
$$;

-- ───────────────────────── 4 · Function access ─────────────────────────
revoke execute on function public.archive_customer(uuid), public.restore_customer(uuid), public.delete_customer(uuid, text)
  from public, anon;
grant execute on function public.archive_customer(uuid), public.restore_customer(uuid), public.delete_customer(uuid, text)
  to authenticated;
revoke execute on function public.refuse_lead_for_archived_customer() from public, anon, authenticated;
