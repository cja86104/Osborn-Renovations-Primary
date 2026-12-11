-- 0027 · Lead reminders and homeowner messages (10 Dec 2026). Spec: 2026-12-10-phase-2-leads-crm-design.md §6.
-- raise_lead_reminders() runs from the existing 5-minute outbound cron (api.cron.outbound), before delivery:
--   · a lead that sits in an open stage longer than its wait (Settings · Leads) reminds its owner once per stage;
--     Site visit counts from the visit itself;
--   · a next step past due reminds the owner once per next step.
-- Homeowner messages (visit confirmation, day-before reminder, unanswered-proposal nudge) are queued only while
-- homeowner_messages_enabled is on and the customer has an email. Each has an operation key, so it queues once.
-- Payloads hold names, times and the company's phone; never a link or a caller-chosen sender (CLAUDE.md).

alter table public.outbound_operations drop constraint outbound_operations_template_check;
alter table public.outbound_operations
  add constraint outbound_operations_template_check
  check (template in ('invitation', 'notification', 'visit_confirmation', 'visit_reminder', 'proposal_nudge'));

-- Queues one homeowner email unless homeowner messages are off, the customer has no email, or the key was used.
-- Returns 1 when queued, else 0.
create function public.queue_homeowner_message(p_key text, p_lead uuid, p_template text, p_extra jsonb) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_email text;
  v_name text;
  v_company text;
  v_phone text;
  v_timezone text;
  v_count integer;
begin
  if not coalesce((select homeowner_messages_enabled from public.company_lead_settings), false) then
    return 0;
  end if;
  select c.email, c.display_name into v_email, v_name
    from public.leads l join public.customers c on c.id = l.customer_id where l.id = p_lead;
  if v_email is null then
    return 0;
  end if;
  select coalesce(nullif(btrim(s.dba), ''), s.legal_name), s.phone, s.timezone into v_company, v_phone, v_timezone
    from public.company_settings s where s.id;
  if v_company is null then
    return 0;
  end if;
  insert into public.outbound_operations (operation_key, channel, recipient, template, payload)
    values (p_key, 'email', v_email, p_template,
      jsonb_build_object('companyName', v_company, 'companyPhone', v_phone, 'customerName', v_name, 'timezone', v_timezone) || p_extra)
    on conflict (operation_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create function public.visit_message_details(p_visit uuid) returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'startsAt', to_char(v.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'addressLine', concat_ws(', ', p.address_line1, p.city))
  from public.site_visits v
  join public.leads l on l.id = v.lead_id
  join public.properties p on p.id = l.property_id
  where v.id = p_visit
$$;

create function public.queue_visit_confirmation(p_visit uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.site_visits;
begin
  select * into v from public.site_visits where id = p_visit;
  if v.status <> 'scheduled' or v.starts_at <= now() then
    return;
  end if;
  perform public.queue_homeowner_message('visit_confirmation:' || v.id || ':' || floor(extract(epoch from v.starts_at))::bigint,
    v.lead_id, 'visit_confirmation', public.visit_message_details(v.id));
end;
$$;

-- book_site_visit and update_site_visit as in 0025, plus the confirmation.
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
  update public.site_visits
    set starts_at = coalesce(p_starts_at, starts_at), status = p_status, notes = nullif(btrim(p_notes), '')
    where id = p_visit;
  if p_status = 'scheduled' and p_starts_at is distinct from v.starts_at then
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

create function public.raise_lead_reminders(p_now timestamptz default now()) returns integer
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
    perform public.notify(r.owner_id, 'lead_overdue', public.notification_title('Overdue: ' || r.next_step || ' · ', r.name),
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

    -- One nudge per time a proposal is sent (the key carries when the lead entered Proposal sent).
    for r in
      select l.id, l.stage_entered_at, l.description
      from public.leads l
      where l.stage = 'proposal_sent' and p_now >= l.stage_entered_at + make_interval(days => s.proposal_nudge_days)
    loop
      v_raised := v_raised + public.queue_homeowner_message(
        'proposal_nudge:' || r.id || ':' || floor(extract(epoch from r.stage_entered_at))::bigint, r.id, 'proposal_nudge',
        jsonb_build_object('jobLine', r.description));
    end loop;
  end if;

  return v_raised;
end;
$$;

revoke execute on function public.queue_homeowner_message(text, uuid, text, jsonb), public.visit_message_details(uuid),
  public.queue_visit_confirmation(uuid), public.raise_lead_reminders(timestamptz)
  from public, anon, authenticated;
grant execute on function public.raise_lead_reminders(timestamptz) to service_role;
