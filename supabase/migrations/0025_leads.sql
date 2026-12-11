-- 0025 · Leads, activity, site visits and lead settings (10 Dec 2026).
-- Spec: docs/superpowers/specs/2026-12-10-phase-2-leads-crm-design.md §5–§6.
-- Owner and office only, at every layer. Every change to a lead goes through a function here (no direct writes),
-- so each one is checked, logged as activity and audited. Win arrives in 0026, reminders in 0027.

-- ───────────────────────── 1 · Tables ─────────────────────────
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete restrict,
  property_id uuid not null references public.properties (id) on delete restrict,
  description text not null check (char_length(btrim(description)) between 1 and 300),
  stage text not null default 'new'
    check (stage in ('new', 'contacted', 'site_visit', 'estimating', 'proposal_sent', 'won', 'lost')),
  stage_entered_at timestamptz not null default now(),
  owner_id uuid not null references public.profiles (id) on delete restrict,
  source text not null check (source in ('referral', 'repeat_customer', 'yard_sign_truck', 'website', 'other')),
  referred_by_customer_id uuid references public.customers (id) on delete restrict,
  source_note text check (source_note is null or char_length(btrim(source_note)) between 1 and 120),
  next_step text check (next_step is null or char_length(btrim(next_step)) between 1 and 160),
  next_step_due timestamptz,
  lost_reason text check (lost_reason is null or lost_reason in ('price', 'went_elsewhere', 'timing', 'not_a_fit', 'no_response', 'other')),
  lost_note text check (lost_note is null or char_length(btrim(lost_note)) between 1 and 500),
  won_at timestamptz,
  lost_at timestamptz,
  -- A homeowner invite asked for at Win while homeowner email is off (0026); null otherwise.
  invite_email text check (invite_email is null or (invite_email = lower(btrim(invite_email)) and position('@' in invite_email) > 1)),
  invite_held_at timestamptz,
  stall_reminded_at timestamptz,
  overdue_reminded_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint leads_referral_has_referrer check ((source = 'referral') = (referred_by_customer_id is not null)),
  constraint leads_referrer_not_self check (referred_by_customer_id is distinct from customer_id),
  constraint leads_other_has_note check (source <> 'other' or source_note is not null),
  constraint leads_open_has_next_step check (stage in ('won', 'lost') or (next_step is not null and next_step_due is not null)),
  constraint leads_closed_has_no_next_step check (stage not in ('won', 'lost') or (next_step is null and next_step_due is null)),
  constraint leads_lost_has_reason check ((stage = 'lost') = (lost_reason is not null)),
  constraint leads_lost_other_has_note check (lost_reason is distinct from 'other' or lost_note is not null),
  constraint leads_invite_hold_has_email check (invite_held_at is null or invite_email is not null)
);
create index leads_open_idx on public.leads (stage, next_step_due) where stage not in ('won', 'lost');
create index leads_owner_idx on public.leads (owner_id) where stage not in ('won', 'lost');
create index leads_customer_idx on public.leads (customer_id);
create index leads_property_idx on public.leads (property_id);
create index leads_referred_by_idx on public.leads (referred_by_customer_id) where referred_by_customer_id is not null;
create trigger leads_updated_at before update on public.leads
  for each row execute function public.set_updated_at();
create trigger leads_created_by before insert on public.leads
  for each row execute function public.stamp_created_by();

create table public.lead_activities (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete restrict,
  kind text not null check (kind in ('note', 'call', 'stage', 'visit', 'system')),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp(),
  created_by uuid references auth.users (id) on delete set null
);
create index lead_activities_lead_idx on public.lead_activities (lead_id, created_at);
create trigger lead_activities_created_by before insert on public.lead_activities
  for each row execute function public.stamp_created_by();

create table public.site_visits (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete restrict,
  starts_at timestamptz not null,
  duration_minutes integer not null default 60 check (duration_minutes between 15 and 480),
  status text not null default 'scheduled' check (status in ('scheduled', 'done', 'cancelled')),
  notes text check (notes is null or char_length(btrim(notes)) between 1 and 1000),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create unique index site_visits_one_scheduled on public.site_visits (lead_id) where status = 'scheduled';
create index site_visits_starts_idx on public.site_visits (starts_at) where status = 'scheduled';
create trigger site_visits_updated_at before update on public.site_visits
  for each row execute function public.set_updated_at();
create trigger site_visits_created_by before insert on public.site_visits
  for each row execute function public.stamp_created_by();

create table public.company_lead_settings (
  id boolean primary key default true check (id),
  wait_new integer not null default 1 check (wait_new between 1 and 60),
  wait_contacted integer not null default 3 check (wait_contacted between 1 and 60),
  wait_site_visit integer not null default 1 check (wait_site_visit between 1 and 60),
  wait_estimating integer not null default 5 check (wait_estimating between 1 and 60),
  wait_proposal_sent integer not null default 7 check (wait_proposal_sent between 1 and 60),
  homeowner_messages_enabled boolean not null default false,
  proposal_nudge_days integer not null default 7 check (proposal_nudge_days between 1 and 60),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create trigger company_lead_settings_updated_at before update on public.company_lead_settings
  for each row execute function public.set_updated_at();
insert into public.company_lead_settings default values;

-- Lead photos (spec §5): owner and office only, before and after Win.
alter table public.files
  add column lead_id uuid references public.leads (id) on delete restrict,
  add constraint files_lead_photos_office_only check (lead_id is null or audience = 'office');
create index files_lead_idx on public.files (lead_id) where lead_id is not null;
-- Owner and office set it when a lead photo upload starts (api.files.sign-upload); win_lead adds the job.
grant insert (lead_id) on public.files to authenticated;

alter table public.jobs
  add constraint jobs_lead_id_fkey foreign key (lead_id) references public.leads (id) on delete restrict;

-- ───────────────────────── 2 · Access ─────────────────────────
alter table public.leads enable row level security;
alter table public.leads force row level security;
alter table public.lead_activities enable row level security;
alter table public.lead_activities force row level security;
alter table public.site_visits enable row level security;
alter table public.site_visits force row level security;
alter table public.company_lead_settings enable row level security;
alter table public.company_lead_settings force row level security;

create policy leads_select on public.leads for select to authenticated using (public.is_org_staff());
create policy lead_activities_select on public.lead_activities for select to authenticated using (public.is_org_staff());
create policy site_visits_select on public.site_visits for select to authenticated using (public.is_org_staff());
create policy company_lead_settings_select on public.company_lead_settings for select to authenticated using (public.is_org_staff());
create policy company_lead_settings_update on public.company_lead_settings for update to authenticated
  using (public.is_org_staff()) with check (public.is_org_staff());

-- Reads for owner and office; every write to leads, activity and visits is a function below.
grant select on public.leads, public.lead_activities, public.site_visits, public.company_lead_settings to authenticated;
grant update (wait_new, wait_contacted, wait_site_visit, wait_estimating, wait_proposal_sent, homeowner_messages_enabled,
  proposal_nudge_days, updated_by) on public.company_lead_settings to authenticated;

-- ───────────────────────── 3 · Helpers ─────────────────────────
create function public.lead_stage_label(p_stage text) returns text
language sql immutable
set search_path = ''
as $$
  select case p_stage
    when 'new' then 'New' when 'contacted' then 'Contacted' when 'site_visit' then 'Site visit'
    when 'estimating' then 'Estimating' when 'proposal_sent' then 'Proposal sent' when 'won' then 'Won'
    when 'lost' then 'Lost' else p_stage end
$$;

create function public.lost_reason_label(p_reason text) returns text
language sql immutable
set search_path = ''
as $$
  select case p_reason
    when 'price' then 'Price' when 'went_elsewhere' then 'Went with someone else' when 'timing' then 'Timing'
    when 'not_a_fit' then 'Not a fit for us' when 'no_response' then 'No response' when 'other' then 'Other'
    else p_reason end
$$;

-- "Thu Dec 10, 2:00 PM" in the company's timezone.
create function public.company_local_label(p_at timestamptz) returns text
language sql stable
set search_path = ''
as $$
  select to_char(p_at at time zone coalesce((select timezone from public.company_settings limit 1), 'America/New_York'),
    'Dy Mon FMDD, FMHH12:MI AM')
$$;

create function public.require_org_staff() returns void
language plpgsql stable
set search_path = ''
as $$
begin
  if not public.is_org_staff() then
    raise exception 'Only owner or office can work with leads' using errcode = '42501';
  end if;
end;
$$;

create function public.require_lead_owner_candidate(p_owner uuid) returns void
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles where id = p_owner and role in ('owner', 'office') and status = 'active') then
    raise exception 'The lead owner must be an active owner or office person' using errcode = '22023';
  end if;
end;
$$;

create function public.log_lead(p_lead uuid, p_kind text, p_body text) returns void
language sql security definer
set search_path = ''
as $$
  insert into public.lead_activities (lead_id, kind, body) values (p_lead, p_kind, left(p_body, 2000));
$$;

-- Locks an open lead for a change; refuses a missing or closed one.
create function public.lock_open_lead(p_lead uuid) returns public.leads
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.leads;
begin
  select * into v from public.leads where id = p_lead for update;
  if not found then
    raise exception 'Lead not found' using errcode = 'P0002';
  end if;
  if v.stage in ('won', 'lost') then
    raise exception 'This lead is closed' using errcode = '22023';
  end if;
  return v;
end;
$$;

create function public.lead_display_name(p_lead uuid) returns text
language sql stable security definer
set search_path = ''
as $$
  select c.display_name from public.leads l join public.customers c on c.id = l.customer_id where l.id = p_lead
$$;

-- ───────────────────────── 4 · Lead functions ─────────────────────────
-- Optional arguments have defaults, so callers name only what they have (PostgREST calls by name).
create function public.create_lead(
  p_description text, p_source text, p_owner uuid, p_next_step text, p_next_step_due timestamptz,
  p_customer uuid default null, p_customer_name text default null, p_phone text default null, p_email text default null,
  p_property uuid default null, p_address jsonb default '{}'::jsonb, p_referred_by uuid default null, p_source_note text default null
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_customer uuid := p_customer;
  v_property uuid;
  v_existing public.properties;
  v_lead uuid;
  v_name text;
begin
  perform public.require_org_staff();
  perform public.require_lead_owner_candidate(p_owner);
  if v_customer is not null then
    select id into v_customer from public.customers where id = p_customer for share;
    if v_customer is null then
      raise exception 'Customer not found' using errcode = 'P0002';
    end if;
  else
    insert into public.customers (display_name, phone, email)
      values (btrim(p_customer_name), nullif(btrim(p_phone), ''), nullif(lower(btrim(p_email)), ''))
      returning id into v_customer;
  end if;

  if p_property is not null then
    select * into v_existing from public.properties where id = p_property for update;
    if not found then
      raise exception 'Property not found' using errcode = 'P0002';
    end if;
    if v_existing.customer_id is null then
      update public.properties set customer_id = v_customer where id = p_property;
      v_property := p_property;
    elsif v_existing.customer_id = v_customer then
      v_property := p_property;
    else
      -- A sold house (spec §7.2): this customer gets their own property with the same address and pin.
      insert into public.properties (customer_id, address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source)
        values (v_customer, v_existing.address_line1, v_existing.address_line2, v_existing.city, v_existing.region,
          v_existing.postal_code, v_existing.site_lat, v_existing.site_lng, v_existing.site_pin_source)
        returning id into v_property;
    end if;
  else
    if nullif(btrim(p_address ->> 'address_line1'), '') is null then
      raise exception 'Add the job address' using errcode = '22023';
    end if;
    insert into public.properties (customer_id, address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source)
      values (
        v_customer,
        nullif(btrim(p_address ->> 'address_line1'), ''),
        nullif(btrim(p_address ->> 'address_line2'), ''),
        nullif(btrim(p_address ->> 'city'), ''),
        nullif(btrim(p_address ->> 'region'), ''),
        nullif(btrim(p_address ->> 'postal_code'), ''),
        (p_address ->> 'site_lat')::numeric,
        (p_address ->> 'site_lng')::numeric,
        nullif(p_address ->> 'site_pin_source', '')
      )
      returning id into v_property;
  end if;

  insert into public.leads (customer_id, property_id, description, source, referred_by_customer_id, source_note, owner_id, next_step, next_step_due)
    values (v_customer, v_property, btrim(p_description), p_source, p_referred_by, nullif(btrim(p_source_note), ''), p_owner,
      nullif(btrim(p_next_step), ''), p_next_step_due)
    returning id into v_lead;
  perform public.log_lead(v_lead, 'system', 'Lead added');
  select display_name into v_name from public.customers where id = v_customer;
  perform public.notify_org_staff('lead_created', public.notification_title('New lead: ', v_name), '/office/leads/' || v_lead, 'lead', v_lead);
  if p_owner is distinct from auth.uid() then
    -- notify_org_staff already told the owner a lead arrived; this says it is theirs.
    perform public.notify(p_owner, 'lead_assigned', public.notification_title('Lead given to you: ', v_name), null,
      '/office/leads/' || v_lead, 'lead', v_lead);
  end if;
  return v_lead;
end;
$$;

create function public.set_lead_stage(p_lead uuid, p_stage text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.leads;
begin
  perform public.require_org_staff();
  if p_stage is null or p_stage not in ('new', 'contacted', 'site_visit', 'estimating', 'proposal_sent') then
    raise exception 'Use Win or Lose to close a lead' using errcode = '22023';
  end if;
  v := public.lock_open_lead(p_lead);
  if v.stage = p_stage then
    return;
  end if;
  update public.leads set stage = p_stage, stage_entered_at = now(), stall_reminded_at = null where id = p_lead;
  perform public.log_lead(p_lead, 'stage', 'Moved to ' || public.lead_stage_label(p_stage));
end;
$$;

create function public.set_lead_next_step(p_lead uuid, p_step text, p_due timestamptz) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.require_org_staff();
  perform public.lock_open_lead(p_lead);
  update public.leads set next_step = nullif(btrim(p_step), ''), next_step_due = p_due, overdue_reminded_at = null where id = p_lead;
  perform public.log_lead(p_lead, 'system', 'Next step: ' || btrim(p_step) || ' · ' || public.company_local_label(p_due));
end;
$$;

create function public.set_lead_owner(p_lead uuid, p_owner uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.leads;
  v_name text;
begin
  perform public.require_org_staff();
  perform public.require_lead_owner_candidate(p_owner);
  v := public.lock_open_lead(p_lead);
  if v.owner_id = p_owner then
    return;
  end if;
  update public.leads set owner_id = p_owner where id = p_lead;
  select display_name into v_name from public.profiles where id = p_owner;
  perform public.log_lead(p_lead, 'system', 'Given to ' || v_name);
  if p_owner is distinct from auth.uid() then
    perform public.notify(p_owner, 'lead_assigned', public.notification_title('Lead given to you: ', public.lead_display_name(p_lead)),
      null, '/office/leads/' || p_lead, 'lead', p_lead);
  end if;
end;
$$;

create function public.add_lead_note(p_lead uuid, p_kind text, p_body text) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.require_org_staff();
  if p_kind is null or p_kind not in ('note', 'call') then
    raise exception 'Add a note or a call' using errcode = '22023';
  end if;
  perform 1 from public.leads where id = p_lead for share;
  if not found then
    raise exception 'Lead not found' using errcode = 'P0002';
  end if;
  insert into public.lead_activities (lead_id, kind, body) values (p_lead, p_kind, btrim(p_body)) returning id into v_id;
  return v_id;
end;
$$;

create function public.book_site_visit(p_lead uuid, p_starts_at timestamptz, p_duration integer default 60, p_notes text default null) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.leads;
  v_id uuid;
begin
  perform public.require_org_staff();
  v := public.lock_open_lead(p_lead);
  insert into public.site_visits (lead_id, starts_at, duration_minutes, notes)
    values (p_lead, p_starts_at, coalesce(p_duration, 60), nullif(btrim(p_notes), ''))
    returning id into v_id;
  perform public.log_lead(p_lead, 'visit', 'Site visit booked for ' || public.company_local_label(p_starts_at));
  if v.stage in ('new', 'contacted') then
    update public.leads set stage = 'site_visit', stage_entered_at = now(), stall_reminded_at = null where id = p_lead;
    perform public.log_lead(p_lead, 'stage', 'Moved to Site visit');
  end if;
  return v_id;
end;
$$;

create function public.update_site_visit(p_visit uuid, p_status text, p_starts_at timestamptz default null, p_notes text default null) returns void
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
  update public.site_visits
    set starts_at = coalesce(p_starts_at, starts_at), status = p_status, notes = nullif(btrim(p_notes), '')
    where id = p_visit;
  if p_status = 'scheduled' and p_starts_at is distinct from v.starts_at then
    perform public.log_lead(v.lead_id, 'visit', 'Site visit moved to ' || public.company_local_label(p_starts_at));
  elsif p_status = 'done' and v.status <> 'done' then
    perform public.log_lead(v.lead_id, 'visit', 'Site visit done');
  elsif p_status = 'cancelled' and v.status <> 'cancelled' then
    perform public.log_lead(v.lead_id, 'visit', 'Site visit cancelled');
  end if;
end;
$$;

create function public.lose_lead(p_lead uuid, p_reason text, p_note text default null) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.require_org_staff();
  perform public.lock_open_lead(p_lead);
  update public.leads
    set stage = 'lost', stage_entered_at = now(), lost_reason = p_reason, lost_note = nullif(btrim(p_note), ''),
      lost_at = now(), next_step = null, next_step_due = null
    where id = p_lead;
  update public.site_visits set status = 'cancelled' where lead_id = p_lead and status = 'scheduled';
  perform public.log_lead(p_lead, 'stage', 'Lost: ' || public.lost_reason_label(p_reason)
    || coalesce(' · ' || nullif(btrim(p_note), ''), ''));
end;
$$;

create function public.reopen_lead(p_lead uuid, p_next_step text, p_next_step_due timestamptz) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_stage text;
begin
  perform public.require_org_staff();
  select stage into v_stage from public.leads where id = p_lead for update;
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
end;
$$;

-- When someone stops being an active owner or office person, their open leads go to whoever made the change
-- (spec §6), in the same transaction. A change with no signed-in person leaves them as they are.
create function public.hand_over_leads(p_from uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_lead uuid;
  v_actor uuid := auth.uid();
  v_name text;
begin
  if v_actor is null or v_actor = p_from then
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

-- set_user_role and set_user_status as in 0010, plus the hand-over.
create or replace function public.set_user_role(p_user uuid, p_role public.app_role) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_current public.app_role;
begin
  -- Taken before any check, so a concurrent owner change has committed (or not started) by the time we look.
  perform public.lock_active_owners();
  if public.app_role() is distinct from 'owner' then
    raise exception 'Only the owner can change roles' using errcode = '42501';
  end if;
  if p_role not in ('owner', 'office', 'crew_lead', 'crew') then
    raise exception 'Roles can only be changed among staff roles' using errcode = '22023';
  end if;
  select role into v_current from public.profiles where id = p_user for update;
  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  if v_current not in ('owner', 'office', 'crew_lead', 'crew') then
    raise exception 'Sub and homeowner roles cannot be changed' using errcode = '22023';
  end if;
  if v_current = 'owner' and p_role <> 'owner' and not exists (
    select 1 from public.profiles where role = 'owner' and status = 'active' and id <> p_user
  ) then
    raise exception 'The company must keep at least one active owner' using errcode = '22023';
  end if;
  update public.profiles set role = p_role where id = p_user;
  if p_role in ('owner', 'office') then
    -- Owner and office see every job; they are never job members.
    update public.job_members set removed_at = now(), removed_by = auth.uid()
      where user_id = p_user and removed_at is null;
  else
    update public.job_members set job_role = p_role::text::public.job_role
      where user_id = p_user and removed_at is null and job_role is distinct from p_role::text::public.job_role;
    perform public.hand_over_leads(p_user);
  end if;
end;
$$;

create or replace function public.set_user_status(p_user uuid, p_status public.user_status) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_actor public.app_role;
  v_target public.app_role;
begin
  perform public.lock_active_owners();
  v_actor := public.app_role();
  if v_actor is null or v_actor not in ('owner', 'office') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select role into v_target from public.profiles where id = p_user for update;
  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  if v_actor = 'office' and v_target in ('owner', 'office') then
    raise exception 'Office cannot change owner or office accounts' using errcode = '42501';
  end if;
  if v_target = 'owner' and p_status = 'disabled' and not exists (
    select 1 from public.profiles where role = 'owner' and status = 'active' and id <> p_user
  ) then
    raise exception 'The company must keep at least one active owner' using errcode = '22023';
  end if;
  update public.profiles set status = p_status where id = p_user;
  if p_status = 'disabled' then
    perform public.hand_over_leads(p_user);
  end if;
end;
$$;

-- ───────────────────────── 5 · Function access ─────────────────────────
revoke execute on function public.require_org_staff(), public.require_lead_owner_candidate(uuid), public.log_lead(uuid, text, text),
  public.lock_open_lead(uuid), public.lead_display_name(uuid), public.hand_over_leads(uuid),
  public.lead_stage_label(text), public.lost_reason_label(text), public.company_local_label(timestamptz)
  from public, anon, authenticated;
revoke execute on function
  public.create_lead(text, text, uuid, text, timestamptz, uuid, text, text, text, uuid, jsonb, uuid, text),
  public.set_lead_stage(uuid, text), public.set_lead_next_step(uuid, text, timestamptz), public.set_lead_owner(uuid, uuid),
  public.add_lead_note(uuid, text, text), public.book_site_visit(uuid, timestamptz, integer, text),
  public.update_site_visit(uuid, text, timestamptz, text), public.lose_lead(uuid, text, text),
  public.reopen_lead(uuid, text, timestamptz)
  from public, anon;
grant execute on function
  public.create_lead(text, text, uuid, text, timestamptz, uuid, text, text, text, uuid, jsonb, uuid, text),
  public.set_lead_stage(uuid, text), public.set_lead_next_step(uuid, text, timestamptz), public.set_lead_owner(uuid, uuid),
  public.add_lead_note(uuid, text, text), public.book_site_visit(uuid, timestamptz, integer, text),
  public.update_site_visit(uuid, text, timestamptz, text), public.lose_lead(uuid, text, text),
  public.reopen_lead(uuid, text, timestamptz)
  to authenticated;

-- ───────────────────────── 6 · Audit ─────────────────────────
update public.audit_field_policy set columns = columns || array['lead_id'] where table_name = 'files';
insert into public.audit_field_policy (table_name, columns)
select c.table_name, array_agg(c.column_name::text order by c.ordinal_position)
from information_schema.columns c
where c.table_schema = 'public' and c.table_name in ('leads', 'lead_activities', 'site_visits', 'company_lead_settings')
group by c.table_name;
create trigger audit_capture after insert or update or delete on public.leads
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.lead_activities
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.site_visits
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.company_lead_settings
  for each row execute function audit.capture();
