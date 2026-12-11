-- 0029 · Phase 2 deep review fixes (10 Dec 2026). 0022–0028 are applied to Osborn Testing and stay as they are.
-- Each change has a test in tests/isolated/deep-review-fixes.test.ts.
--   1  Row rules check the role once per query: the role functions are wrapped in a sub-select, so Postgres runs
--      them once instead of once per row. Who can read or write is unchanged (Chris: audit_log and the Phase 2 tables).
--   2  An open lead always has an owner who can open leads: reopening gives a lead whose owner is no longer an active
--      owner or office person to the person reopening; a person can't change their own role or status away from
--      owner/office while they own open leads (Chris: refuse, "Give your open leads to someone first").
--   3  Win cancels a scheduled site visit and says so in the lead's activity (Chris).
--   4  Changing a visit without sending notes keeps its notes; an empty note still clears them.
--   5  The proposal nudge waits 10 days by default (Chris).
--   6  create_job(): a new job and its house are saved in one transaction; nobody moves a job to another house by
--      writing the job row (only save_job and create_job set it).
--   7  address_key() matches the app's addressKey() for every kind of space and for capitals: both treat the same
--      characters as spaces and lowercase only A–Z, whatever the database's locale. Stored keys that change are redone.

-- ───────────────────────── 1 · Role checked once per query ─────────────────────────
alter policy audit_log_select on public.audit_log using ((select public.app_role()) = 'owner');
alter policy audit_field_policy_select on public.audit_field_policy using ((select public.app_role()) = 'owner');
alter policy customers_select on public.customers using ((select public.is_org_staff()));
alter policy customers_insert on public.customers with check ((select public.is_org_staff()));
alter policy customers_update on public.customers using ((select public.is_org_staff())) with check ((select public.is_org_staff()));
alter policy properties_select on public.properties using ((select public.is_org_staff()));
alter policy properties_insert on public.properties with check ((select public.is_org_staff()));
alter policy properties_update on public.properties using ((select public.is_org_staff())) with check ((select public.is_org_staff()));
alter policy leads_select on public.leads using ((select public.is_org_staff()));
alter policy lead_activities_select on public.lead_activities using ((select public.is_org_staff()));
alter policy site_visits_select on public.site_visits using ((select public.is_org_staff()));
alter policy company_lead_settings_select on public.company_lead_settings using ((select public.is_org_staff()));
alter policy company_lead_settings_update on public.company_lead_settings
  using ((select public.is_org_staff())) with check ((select public.is_org_staff()));

-- ───────────────────────── 2 · Lead owners ─────────────────────────
-- As in 0025, except that a person changing themselves is refused while they own open leads, instead of keeping them.
create or replace function public.hand_over_leads(p_from uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_lead uuid;
  v_actor uuid := auth.uid();
  v_name text;
begin
  if v_actor is null then
    return;
  end if;
  if v_actor = p_from then
    if exists (select 1 from public.leads where owner_id = p_from and stage not in ('won', 'lost')) then
      raise exception 'Give your open leads to someone first' using errcode = '22023';
    end if;
    return;
  end if;
  select display_name into v_name from public.profiles where id = v_actor;
  for v_lead in
    update public.leads set owner_id = v_actor where owner_id = p_from and stage not in ('won', 'lost') returning id
  loop
    perform public.log_lead(v_lead, 'system', 'Given to ' || v_name);
    perform public.notify(v_actor, 'lead_assigned', public.notification_title('Lead given to you: ', public.lead_display_name(v_lead)),
      null, '/office/leads/' || v_lead, 'lead', v_lead);
  end loop;
end;
$$;

-- As in 0025, plus: an owner who is no longer an active owner or office person is replaced by the person reopening.
create or replace function public.reopen_lead(p_lead uuid, p_next_step text, p_next_step_due timestamptz) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_stage text;
  v_owner uuid;
  v_actor uuid := auth.uid();
  v_name text;
begin
  perform public.require_org_staff();
  select stage, owner_id into v_stage, v_owner from public.leads where id = p_lead for update;
  if not found then
    raise exception 'Lead not found' using errcode = 'P0002';
  end if;
  if v_stage <> 'lost' then
    raise exception 'Only a lost lead can be reopened' using errcode = '22023';
  end if;
  update public.leads
    set stage = 'new', stage_entered_at = now(), lost_reason = null, lost_note = null, lost_at = null,
      next_step = nullif(btrim(p_next_step), ''), next_step_due = p_next_step_due, stall_reminded_at = null, overdue_reminded_at = null
    where id = p_lead;
  perform public.log_lead(p_lead, 'stage', 'Reopened');
  if not exists (select 1 from public.profiles where id = v_owner and role in ('owner', 'office') and status = 'active') then
    update public.leads set owner_id = v_actor where id = p_lead;
    select display_name into v_name from public.profiles where id = v_actor;
    perform public.log_lead(p_lead, 'system', 'Given to ' || v_name);
  end if;
end;
$$;

-- ───────────────────────── 3 · Win cancels a booked visit ─────────────────────────
-- As in 0026, plus: a scheduled visit is cancelled, so it leaves Site visits and no homeowner reminder goes out.
create or replace function public.win_lead(p_lead uuid, p_job_name text, p_invite_email text default null, p_invite_token text default null) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.leads;
  v_job uuid;
  v_name text;
  v_email text := nullif(lower(btrim(p_invite_email)), '');
  v_cancelled integer;
begin
  perform public.require_org_staff();
  select * into v from public.leads where id = p_lead for update;
  if not found then
    raise exception 'Lead not found' using errcode = 'P0002';
  end if;
  select id into v_job from public.jobs where lead_id = p_lead;
  if v_job is not null then
    return v_job;
  end if;
  if v.stage = 'lost' then
    raise exception 'A lost lead can''t be won. Reopen it first.' using errcode = '22023';
  end if;

  insert into public.jobs (name, status, property_id, customer_id, lead_id)
    values (btrim(p_job_name), 'pre_construction', v.property_id, v.customer_id, p_lead)
    returning id into v_job;
  update public.files set job_id = v_job where lead_id = p_lead;
  update public.leads
    set stage = 'won', stage_entered_at = now(), won_at = now(), next_step = null, next_step_due = null
    where id = p_lead;
  perform public.log_lead(p_lead, 'stage', 'Won · job ' || btrim(p_job_name) || ' created');
  update public.site_visits set status = 'cancelled' where lead_id = p_lead and status = 'scheduled';
  get diagnostics v_cancelled = row_count;
  if v_cancelled > 0 then
    perform public.log_lead(p_lead, 'visit', 'Site visit cancelled: the lead was won');
  end if;

  if v_email is not null then
    select display_name into v_name from public.customers where id = v.customer_id;
    if (select homeowner_messages_enabled from public.company_lead_settings) then
      perform public.create_invitation_with_email(v_email, v_name, 'homeowner', p_invite_token, now() + interval '7 days', v_job);
      perform public.log_lead(p_lead, 'system', 'Homeowner portal invite sent to ' || v_email);
    else
      update public.leads set invite_email = v_email, invite_held_at = now() where id = p_lead;
      perform public.log_lead(p_lead, 'system', 'Homeowner portal invite held until email is on');
    end if;
  end if;
  return v_job;
end;
$$;

-- ───────────────────────── 4 · Visit notes kept ─────────────────────────
-- As in 0028, except that no notes (null) keeps the visit's notes; an empty note still clears them.
create or replace function public.update_site_visit(p_visit uuid, p_status text, p_starts_at timestamptz default null, p_notes text default null) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.site_visits;
begin
  perform public.require_org_staff();
  select * into v from public.site_visits where id = p_visit for update;
  if not found then
    raise exception 'Site visit not found' using errcode = 'P0002';
  end if;
  if p_status is null or p_status not in ('scheduled', 'done', 'cancelled') then
    raise exception 'A visit is scheduled, done or cancelled' using errcode = '22023';
  end if;
  if p_status = 'scheduled' and exists (select 1 from public.leads where id = v.lead_id and stage in ('won', 'lost')) then
    raise exception 'This lead is closed' using errcode = '22023';
  end if;
  update public.site_visits
    set starts_at = coalesce(p_starts_at, starts_at), status = p_status,
      notes = case when p_notes is null then notes else nullif(btrim(p_notes), '') end
    where id = p_visit;
  if p_status = 'scheduled' and p_starts_at is not null and p_starts_at is distinct from v.starts_at then
    perform public.log_lead(v.lead_id, 'visit', 'Site visit moved to ' || public.company_local_label(p_starts_at));
    -- A new time is a new confirmation (its key carries the time); the reminder follows the new time too.
    perform public.queue_visit_confirmation(p_visit);
  elsif p_status = 'done' and v.status <> 'done' then
    perform public.log_lead(v.lead_id, 'visit', 'Site visit done');
  elsif p_status = 'cancelled' and v.status <> 'cancelled' then
    perform public.log_lead(v.lead_id, 'visit', 'Site visit cancelled');
  end if;
end;
$$;

-- ───────────────────────── 5 · Proposal nudge after 10 days ─────────────────────────
alter table public.company_lead_settings alter column proposal_nudge_days set default 10;
update public.company_lead_settings set proposal_nudge_days = 10 where proposal_nudge_days = 7;

-- ───────────────────────── 6 · A new job and its house together ─────────────────────────
-- Creates a job and, when the site isn't empty, its property, in one transaction. Returns the job id.
create function public.create_job(p_name text, p_status text, p_site jsonb) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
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
  if coalesce(v_line1, v_line2, v_city, v_region, v_postal) is not null or v_lat is not null then
    insert into public.properties (address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source)
      values (v_line1, v_line2, v_city, v_region, v_postal, v_lat, v_lng, v_source)
      returning id into v_property;
  end if;
  insert into public.jobs (name, status, property_id) values (btrim(p_name), p_status, v_property) returning id into v_job;
  return v_job;
end;
$$;
revoke execute on function public.create_job(text, text, jsonb) from public, anon;
grant execute on function public.create_job(text, text, jsonb) to authenticated;

-- Only save_job and create_job set a job's house (the server code that wrote it directly is gone).
revoke update (property_id) on public.jobs from authenticated;

-- ───────────────────────── 7 · House key matches the app ─────────────────────────
-- JavaScript's whitespace (what the app's trim() and \s treat as space), written out so the locale can't change it.
create function public.address_part(p_value text) returns text
language sql immutable
set search_path = ''
as $$
  select regexp_replace(
    regexp_replace(coalesce(p_value, ''), '[\t\n\v\f\r    -     　﻿]+', ' ', 'g'),
    '^ | $', '', 'g')
$$;

-- Mirrors addressKey() in app/lib/job-site.ts: the lookup line ("street, town, ST ZIP") with every run of spaces
-- made one space, A–Z lowercased; '' when there is no street, or neither a ZIP nor both a town and a state.
create or replace function public.address_key(p_line1 text, p_city text, p_region text, p_postal text) returns text
language sql immutable
set search_path = ''
as $$
  select case
    when public.address_part(p_line1) = '' then ''
    when public.address_part(p_postal) = '' and (public.address_part(p_city) = '' or public.address_part(p_region) = '') then ''
    else translate(
      concat_ws(', ',
        public.address_part(p_line1),
        nullif(public.address_part(p_city), ''),
        nullif(concat_ws(' ', nullif(public.address_part(p_region), ''), nullif(public.address_part(p_postal), '')), '')),
      'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz')
  end
$$;

-- Redo only the stored keys the new rule changes (a stored generated column is recomputed when its row is written).
update public.properties set address_line1 = address_line1
  where address_key is distinct from public.address_key(address_line1, city, region, postal_code);
