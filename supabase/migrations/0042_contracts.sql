-- 0042 · Contracts and e-sign (Phase 4, Chris 17 Dec 2026). Spec docs/superpowers/specs/2026-12-17-phase-4-contracts-design.md,
-- plan docs/superpowers/plans/2026-12-17-phase-4-contracts.md.
--
-- Part 1 (Task 2): every job made on New projects has a customer, and the homeowner invite goes out or is held as on
-- Win. Owner and office only; every write goes through a security-definer function.

-- ───────────────────────── 1 · Customers on jobs ─────────────────────────
alter table public.jobs
  add column invite_email text
    constraint jobs_invite_email check (invite_email is null or (invite_email = lower(btrim(invite_email)) and position('@' in invite_email) > 1)),
  add column invite_held_at timestamptz,
  add constraint jobs_invite_hold_has_email check (invite_held_at is null or invite_email is not null);
update public.audit_field_policy set columns = columns || array['invite_email', 'invite_held_at'] where table_name = 'jobs';

-- The customer a job is made for: an existing one (not archived), or a new one from a name and a phone or an email
-- (as create_lead). Internal: create_job and set_job_customer call it after their own checks.
create function public.job_customer(p_customer uuid, p_name text, p_phone text, p_email text) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.customers;
  v_id uuid;
begin
  if p_customer is not null then
    select * into v from public.customers where id = p_customer for share;
    if not found then
      raise exception 'Customer not found' using errcode = 'P0002';
    end if;
    if v.archived_at is not null then
      raise exception 'This customer is archived. Restore them first.' using errcode = '22023';
    end if;
    return v.id;
  end if;
  if nullif(btrim(p_name), '') is null then
    raise exception 'Add the customer' using errcode = '22023';
  end if;
  insert into public.customers (display_name, phone, email)
    values (btrim(p_name), nullif(btrim(p_phone), ''), nullif(lower(btrim(p_email)), ''))
    returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.job_customer(uuid, text, text, text) from public, anon, authenticated;

-- Invites the job's customer to the portal: at once while homeowner messages are on, else held on the job (as Win
-- holds a lead's invite). Nothing happens when the customer has no email. Internal.
create function public.invite_job_customer(p_job uuid, p_token text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_name text;
  v_email text;
begin
  select c.display_name, c.email into v_name, v_email
    from public.jobs j join public.customers c on c.id = j.customer_id where j.id = p_job;
  if v_email is null then
    return;
  end if;
  if (select homeowner_messages_enabled from public.company_lead_settings) then
    perform public.create_invitation_with_email(v_email, v_name, 'homeowner', p_token, now() + interval '7 days', p_job);
  else
    update public.jobs set invite_email = v_email, invite_held_at = now() where id = p_job;
  end if;
end;
$$;
revoke execute on function public.invite_job_customer(uuid, text) from public, anon, authenticated;

drop function public.create_job(text, text, jsonb, text, text);

-- As in 0033, plus the customer (required) and the portal invite. A new house always belongs to the job's customer.
create function public.create_job(
  p_name text, p_status text, p_site jsonb, p_work_details text default null, p_crew_notes text default null,
  p_customer uuid default null, p_customer_name text default null, p_phone text default null, p_email text default null,
  p_invite boolean default false, p_invite_token text default null
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_customer uuid;
  v_property uuid;
  v_job uuid;
  v_line1 text := nullif(btrim(p_site ->> 'address_line1'), '');
  v_line2 text := nullif(btrim(p_site ->> 'address_line2'), '');
  v_city text := nullif(btrim(p_site ->> 'city'), '');
  v_region text := nullif(btrim(p_site ->> 'region'), '');
  v_postal text := nullif(btrim(p_site ->> 'postal_code'), '');
  v_lat numeric := (p_site ->> 'site_lat')::numeric;
  v_lng numeric := (p_site ->> 'site_lng')::numeric;
  v_source text := nullif(p_site ->> 'site_pin_source', '');
begin
  perform public.require_org_staff();
  v_customer := public.job_customer(p_customer, p_customer_name, p_phone, p_email);
  if coalesce(v_line1, v_line2, v_city, v_region, v_postal) is not null or v_lat is not null then
    insert into public.properties (customer_id, address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source)
      values (v_customer, v_line1, v_line2, v_city, v_region, v_postal, v_lat, v_lng, v_source)
      returning id into v_property;
  end if;
  insert into public.jobs (name, status, property_id, customer_id, work_details)
    values (btrim(p_name), p_status, v_property, v_customer, nullif(public.trim_whitespace(p_work_details), ''))
    returning id into v_job;
  perform public.set_job_crew_notes(v_job, p_crew_notes);
  if p_invite then
    perform public.invite_job_customer(v_job, p_invite_token);
  end if;
  return v_job;
end;
$$;
revoke execute on function public.create_job(text, text, jsonb, text, text, uuid, text, text, text, boolean, text) from public, anon;
grant execute on function public.create_job(text, text, jsonb, text, text, uuid, text, text, text, boolean, text) to authenticated;

-- Gives a job made by hand its customer (a job made before 0042, or a change before the homeowner joined). A job won
-- from a lead takes its customer from the lead and is refused. Returns the customer id.
create function public.set_job_customer(
  p_job uuid, p_customer uuid default null, p_customer_name text default null, p_phone text default null, p_email text default null
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.jobs;
  v_customer uuid;
begin
  perform public.require_org_staff();
  select * into v from public.jobs where id = p_job for update;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v.lead_id is not null then
    raise exception 'This job''s customer comes from its lead' using errcode = '22023';
  end if;
  if exists (select 1 from public.job_members m where m.job_id = p_job and m.job_role = 'homeowner' and m.removed_at is null) then
    raise exception 'The homeowner has already joined this job' using errcode = '22023';
  end if;
  v_customer := public.job_customer(p_customer, p_customer_name, p_phone, p_email);
  update public.jobs set customer_id = v_customer, invite_email = null, invite_held_at = null where id = p_job;
  update public.properties set customer_id = v_customer where id = v.property_id and customer_id is null;
  return v_customer;
end;
$$;
revoke execute on function public.set_job_customer(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.set_job_customer(uuid, uuid, text, text, text) to authenticated;

-- Sends a job's held homeowner invite (the job panel's Send invite, and each Settings · Leads save); null when nothing
-- is held. Refused while homeowner messages are off, as release_held_invite.
create function public.send_job_invite(p_job uuid, p_token text) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.jobs;
  v_name text;
  v_id uuid;
begin
  perform public.require_org_staff();
  if not (select homeowner_messages_enabled from public.company_lead_settings) then
    raise exception 'Turn on messages to homeowners first' using errcode = '22023';
  end if;
  select * into v from public.jobs where id = p_job for update;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v.invite_held_at is null then
    return null;
  end if;
  select display_name into v_name from public.customers where id = v.customer_id;
  v_id := public.create_invitation_with_email(v.invite_email, coalesce(v_name, v.invite_email), 'homeowner', p_token, now() + interval '7 days', p_job);
  update public.jobs set invite_held_at = null where id = p_job;
  return v_id;
end;
$$;
revoke execute on function public.send_job_invite(uuid, text) from public, anon;
grant execute on function public.send_job_invite(uuid, text) to authenticated;
