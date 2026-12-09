-- 0018 · Job site, job deletion, membership guard and org-staff notifications (Phase 1 Task 11, 9 Dec 2026).
-- Spec: docs/superpowers/specs/2026-12-09-people-jobs-trade-partners-design.md §6.
--   1. Jobs carry an address and a map pin (brought forward from Phase 7) so they show on the Command Center map.
--   2. delete_job: owner or office may delete a job only while it is pre-construction and has never had anyone on
--      it, no files and no invitations. The audit trigger records the delete.
--   3. add_job_member refuses a disabled person and anyone at a removed trade partner company.
--   4. New jobs and trade partner companies added, removed or added back notify the other active owners and office
--      (changes made without a signed-in person, such as scripts and test fixtures, notify nobody).

-- ───────────────────────── 1 · Job site ─────────────────────────
alter table public.jobs
  add column address_line1 text check (address_line1 is null or char_length(btrim(address_line1)) between 1 and 120),
  add column address_line2 text check (address_line2 is null or char_length(btrim(address_line2)) between 1 and 120),
  add column city text check (city is null or char_length(btrim(city)) between 1 and 120),
  add column region text check (region is null or char_length(btrim(region)) between 1 and 120),
  add column postal_code text check (postal_code is null or char_length(btrim(postal_code)) between 1 and 20),
  add column site_lat numeric(8, 6) check (site_lat between -90 and 90),
  add column site_lng numeric(9, 6) check (site_lng between -180 and 180),
  add constraint jobs_site_complete check ((site_lat is null) = (site_lng is null));

-- 0002 grants UPDATE on jobs column by column; the new columns need their own grant (jobs_update RLS still
-- limits writes to owner and office).
grant update (address_line1, address_line2, city, region, postal_code, site_lat, site_lng) on public.jobs to authenticated;

update public.audit_field_policy
  set columns = columns || array['address_line1', 'address_line2', 'city', 'region', 'postal_code', 'site_lat', 'site_lng']
  where table_name = 'jobs';

-- ───────────────────────── 2 · Deleting an empty job ─────────────────────────
create function public.delete_job(p_job uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if not public.is_org_staff() then
    raise exception 'Only owner or office can delete a job' using errcode = '42501';
  end if;
  select status into v_status from public.jobs where id = p_job for update;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_status <> 'pre_construction'
    or exists (select 1 from public.job_members where job_id = p_job)
    or exists (select 1 from public.files where job_id = p_job)
    or exists (select 1 from public.invitations where job_id = p_job)
  then
    raise exception 'Only an empty pre-construction job can be deleted' using errcode = '22023';
  end if;
  delete from public.jobs where id = p_job;
end;
$$;
revoke execute on function public.delete_job(uuid) from public, anon;
grant execute on function public.delete_job(uuid) to authenticated;

-- ───────────────────────── 3 · Only people with access join a job ─────────────────────────
create or replace function public.add_job_member(p_job uuid, p_user uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_status public.user_status;
  v_company_status text;
begin
  if not public.is_org_staff() then
    raise exception 'Only owner or office can add job members' using errcode = '42501';
  end if;
  if not exists (select 1 from public.jobs where id = p_job) then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  select p.status, s.status into v_status, v_company_status
    from public.profiles p left join public.sub_companies s on s.id = p.sub_company_id
    where p.id = p_user;
  if not found then
    raise exception 'Person not found' using errcode = 'P0002';
  end if;
  if v_status <> 'active' then
    raise exception 'This person is disabled' using errcode = '22023';
  end if;
  if v_company_status = 'removed' then
    raise exception 'This person''s company has been removed' using errcode = '22023';
  end if;
  if exists (select 1 from public.job_members where job_id = p_job and user_id = p_user and removed_at is null) then
    return;
  end if;
  insert into public.job_members (job_id, user_id, job_role, added_by)
    values (p_job, p_user, 'crew', auth.uid()); -- job_role is replaced by the derive trigger
end;
$$;

-- ───────────────────────── 4 · Org staff notifications ─────────────────────────
-- Every active owner and office except whoever made the change. A change with no signed-in person (auth.uid()
-- null: the bootstrap script, test fixtures, the secret key) notifies nobody; every product path that creates a
-- job or a trade partner company runs as a signed-in owner or office.
create function public.notify_org_staff(
  p_kind text, p_title text, p_link text, p_entity_type text, p_entity_id uuid
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_recipient uuid;
begin
  if auth.uid() is null then
    return;
  end if;
  for v_recipient in
    select p.id from public.profiles p
    where p.role in ('owner', 'office') and p.status = 'active' and p.id is distinct from auth.uid()
  loop
    perform public.notify(v_recipient, p_kind, p_title, null, p_link, p_entity_type, p_entity_id);
  end loop;
end;
$$;
revoke execute on function public.notify_org_staff(text, text, text, text, uuid) from public, anon, authenticated;

create function public.notify_job_created() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.notify_org_staff('job_created', 'New job: ' || new.name, '/office/jobs/' || new.id, 'job', new.id);
  return new;
end;
$$;
create trigger jobs_notify_created after insert on public.jobs
  for each row execute function public.notify_job_created();

create function public.notify_trade_partner_change() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_org_staff('trade_partner_added', 'Trade partner added: ' || new.name, '/office/trade-partners',
      'sub_company', new.id);
  elsif new.status = 'removed' and old.status <> 'removed' then
    perform public.notify_org_staff('trade_partner_removed', 'Trade partner removed: ' || new.name, '/office/trade-partners',
      'sub_company', new.id);
  elsif old.status = 'removed' and new.status <> 'removed' then
    perform public.notify_org_staff('trade_partner_restored', 'Trade partner added back: ' || new.name,
      '/office/trade-partners', 'sub_company', new.id);
  end if;
  return new;
end;
$$;
create trigger sub_companies_notify_added after insert on public.sub_companies
  for each row execute function public.notify_trade_partner_change();
create trigger sub_companies_notify_status after update of status on public.sub_companies
  for each row execute function public.notify_trade_partner_change();

revoke execute on function public.notify_job_created(), public.notify_trade_partner_change() from public, anon, authenticated;
