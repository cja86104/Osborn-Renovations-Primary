-- 0028 · Phase 2 final review fixes (10 Dec 2026). 0025–0027 were applied to Osborn Testing before the review, so
-- every fix lands here and those files stay as applied. Findings: ledger .superpowers/sdd/2026-12-10-phase-2-leads-crm.
--   #1  notification titles always fit 160 characters; the overdue title cuts the next step to 100.
--   #2  homeowner_message_still_due(): deliverDue withdraws a homeowner email whose reason has gone.
--   #3  a proposal nudge goes only in the day after its wait ends (no burst when messages are switched on).
--   #4  release_held_invite drops a held invite whose job was deleted, instead of failing.
--   #6  update_site_visit: no "moved" without a new time; a closed lead's visit can't be scheduled again.
--   #7  booking another visit clears the stall mark, so it can remind again.
--   #8  jobs are inserted column by column; lead_id and customer_id are set only by win_lead.
--   #9  save_job(): a job's name, status, address and pin are saved in one transaction.
--   #10 one derivative per original and size.

-- #8
revoke insert on public.jobs from authenticated;
grant insert (name, status, property_id) on public.jobs to authenticated;

-- #10
create unique index files_one_derivative_per_variant on public.files (derivative_of, variant) where derivative_of is not null;

-- #9
-- Saves a job's name, status, address and pin in one transaction (final review #9): the address and pin go on the
-- job's property (0024), which is created when the job has none and the site isn't empty. Returns the property id.
create function public.save_job(p_job uuid, p_name text, p_status text, p_site jsonb) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_property uuid;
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
  select property_id into v_property from public.jobs where id = p_job for update;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  update public.jobs set name = btrim(p_name), status = p_status where id = p_job;
  if v_property is not null then
    update public.properties
      set address_line1 = v_line1, address_line2 = v_line2, city = v_city, region = v_region, postal_code = v_postal,
        site_lat = v_lat, site_lng = v_lng, site_pin_source = v_source
      where id = v_property;
  elsif coalesce(v_line1, v_line2, v_city, v_region, v_postal) is not null or v_lat is not null then
    insert into public.properties (address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source)
      values (v_line1, v_line2, v_city, v_region, v_postal, v_lat, v_lng, v_source)
      returning id into v_property;
    update public.jobs set property_id = v_property where id = p_job;
  end if;
  return v_property;
end;
$$;
revoke execute on function public.save_job(uuid, text, text, jsonb) from public, anon;
grant execute on function public.save_job(uuid, text, text, jsonb) to authenticated;

-- #4
create or replace function public.release_held_invite(p_lead uuid, p_token text) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.leads;
  v_job uuid;
  v_name text;
  v_id uuid;
begin
  perform public.require_org_staff();
  if not (select homeowner_messages_enabled from public.company_lead_settings) then
    raise exception 'Turn on messages to homeowners first' using errcode = '22023';
  end if;
  select * into v from public.leads where id = p_lead for update;
  if not found then
    raise exception 'Lead not found' using errcode = 'P0002';
  end if;
  if v.invite_held_at is null then
    return null;
  end if;
  select id into v_job from public.jobs where lead_id = p_lead;
  if v_job is null then
    -- The job was deleted while the invite waited (delete_job allows an empty job): nothing to invite to (final review #4).
    update public.leads set invite_held_at = null where id = p_lead;
    perform public.log_lead(p_lead, 'system', 'Homeowner portal invite dropped: the job was deleted');
    return null;
  end if;
  select display_name into v_name from public.customers where id = v.customer_id;
  v_id := public.create_invitation_with_email(v.invite_email, v_name, 'homeowner', p_token, now() + interval '7 days', v_job);
  update public.leads set invite_held_at = null where id = p_lead;
  perform public.log_lead(p_lead, 'system', 'Homeowner portal invite sent to ' || v.invite_email);
  return v_id;
end;
$$;

-- #1
create or replace function public.notification_title(p_prefix text, p_name text) returns text
language sql immutable
set search_path = ''
as $$
  select case
    when char_length(p_prefix || p_name) <= 160 then p_prefix || p_name
    when char_length(p_prefix) >= 150 then left(p_prefix, 159) || '…'
    else p_prefix || left(p_name, 159 - char_length(p_prefix)) || '…'
  end
$$;

-- #7 and #6 (with 0027's visit confirmation)
create or replace function public.book_site_visit(p_lead uuid, p_starts_at timestamptz, p_duration integer default 60, p_notes text default null) returns uuid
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
  else
    -- A new visit is a new wait: it can stall and remind again (final review #7).
    update public.leads set stall_reminded_at = null where id = p_lead;
  end if;
  perform public.queue_visit_confirmation(v_id);
  return v_id;
end;
$$;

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
    set starts_at = coalesce(p_starts_at, starts_at), status = p_status, notes = nullif(btrim(p_notes), '')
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

-- #1 and #3
create or replace function public.raise_lead_reminders(p_now timestamptz default now()) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  s public.company_lead_settings;
  v_tz text := coalesce((select timezone from public.company_settings where id), 'America/New_York');
  r record;
  v_raised integer := 0;
begin
  select * into s from public.company_lead_settings;

  -- Stalls: one per stage (set_lead_stage clears the mark). Site visit waits from the latest visit not cancelled.
  for r in
    select l.id, l.owner_id, l.stage, c.display_name as name,
      case l.stage
        when 'new' then s.wait_new when 'contacted' then s.wait_contacted when 'site_visit' then s.wait_site_visit
        when 'estimating' then s.wait_estimating when 'proposal_sent' then s.wait_proposal_sent end as wait_days,
      case when l.stage = 'site_visit' then coalesce(
        (select max(v.starts_at) from public.site_visits v where v.lead_id = l.id and v.status <> 'cancelled'), l.stage_entered_at)
        else l.stage_entered_at end as since
    from public.leads l join public.customers c on c.id = l.customer_id
    where l.stage not in ('won', 'lost') and l.stall_reminded_at is null
    for update of l skip locked
  loop
    if p_now >= r.since + make_interval(days => r.wait_days) then
      perform public.notify(r.owner_id, 'lead_stalled',
        public.notification_title(public.lead_stage_label(r.stage) || ' for ' || r.wait_days || case when r.wait_days = 1 then ' day: ' else ' days: ' end, r.name),
        null, '/office/leads/' || r.id, 'lead', r.id);
      update public.leads set stall_reminded_at = p_now where id = r.id;
      v_raised := v_raised + 1;
    end if;
  end loop;

  -- Overdue next steps: one per next step (set_lead_next_step clears the mark).
  for r in
    select l.id, l.owner_id, l.next_step, c.display_name as name
    from public.leads l join public.customers c on c.id = l.customer_id
    where l.stage not in ('won', 'lost') and l.overdue_reminded_at is null and l.next_step_due <= p_now
    for update of l skip locked
  loop
    perform public.notify(r.owner_id, 'lead_overdue', public.notification_title('Overdue: ' || left(r.next_step, 100) || ' · ', r.name),
      null, '/office/leads/' || r.id, 'lead', r.id);
    update public.leads set overdue_reminded_at = p_now where id = r.id;
    v_raised := v_raised + 1;
  end loop;

  if s.homeowner_messages_enabled then
    -- Day-before reminders: visits still ahead whose day (company time) is tomorrow. A visit already past never
    -- gets one, so switching messages on does not send late reminders.
    for r in
      select v.id, v.lead_id, v.starts_at
      from public.site_visits v join public.leads l on l.id = v.lead_id
      where v.status = 'scheduled' and v.starts_at > p_now and l.stage <> 'lost'
        and (v.starts_at at time zone v_tz)::date = (p_now at time zone v_tz)::date + 1
    loop
      v_raised := v_raised + public.queue_homeowner_message(
        'visit_reminder:' || r.id || ':' || floor(extract(epoch from r.starts_at))::bigint, r.lead_id, 'visit_reminder',
        public.visit_message_details(r.id));
    end loop;

    -- One nudge per time a proposal is sent (the key carries when the lead entered Proposal sent), only in the day
    -- after its wait ends: switching messages on never nudges every old proposal at once (final review #3).
    for r in
      select l.id, l.stage_entered_at, l.description
      from public.leads l
      where l.stage = 'proposal_sent'
        and p_now >= l.stage_entered_at + make_interval(days => s.proposal_nudge_days)
        and p_now < l.stage_entered_at + make_interval(days => s.proposal_nudge_days + 1)
    loop
      v_raised := v_raised + public.queue_homeowner_message(
        'proposal_nudge:' || r.id || ':' || floor(extract(epoch from r.stage_entered_at))::bigint, r.id, 'proposal_nudge',
        jsonb_build_object('jobLine', r.description));
    end loop;
  end if;

  return v_raised;
end;
$$;

-- #2
-- Whether a queued homeowner email is still due at the moment of sending (final review #2): homeowner messages on;
-- for a visit, still scheduled at the same time, still ahead, the lead not lost, and a reminder only on the day before;
-- for a nudge, the lead still in Proposal sent since the same moment. deliverDue withdraws one that is not.
create function public.homeowner_message_still_due(p_key text) returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_parts text[] := string_to_array(p_key, ':');
  v_kind text := v_parts[1];
  v_id uuid;
  v_epoch bigint;
  v_tz text := coalesce((select timezone from public.company_settings where id), 'America/New_York');
begin
  if v_kind is null or v_kind not in ('visit_confirmation', 'visit_reminder', 'proposal_nudge') then
    return true;
  end if;
  if not coalesce((select homeowner_messages_enabled from public.company_lead_settings), false) then
    return false;
  end if;
  begin
    v_id := v_parts[2]::uuid;
    v_epoch := v_parts[3]::bigint;
  exception when others then
    return false;
  end;
  if v_kind = 'proposal_nudge' then
    return exists (
      select 1 from public.leads l
      where l.id = v_id and l.stage = 'proposal_sent' and floor(extract(epoch from l.stage_entered_at))::bigint = v_epoch);
  end if;
  return exists (
    select 1 from public.site_visits v join public.leads l on l.id = v.lead_id
    where v.id = v_id and v.status = 'scheduled' and l.stage <> 'lost'
      and floor(extract(epoch from v.starts_at))::bigint = v_epoch and v.starts_at > now()
      and (v_kind = 'visit_confirmation' or (v.starts_at at time zone v_tz)::date = (now() at time zone v_tz)::date + 1));
end;
$$;

revoke execute on function public.homeowner_message_still_due(text) from public, anon, authenticated;
grant execute on function public.homeowner_message_still_due(text) to service_role;
