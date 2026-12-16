-- 0038 · Proposals (Phase 3B, Chris 15 Dec 2026). Spec docs/superpowers/specs/2026-12-15-phase-3b-proposals-design.md,
-- plan docs/superpowers/plans/2026-12-15-phase-3b-proposals.md.
--
-- Sections 1–4 (Task 2): the settings, the four proposal tables, and sending: prepare (a hidden frozen snapshot), finish
-- (live once the PDF is stored), discard, withdraw, revive, the proposal email and the lead panel's card. Section 5
-- (Task 3): the homeowner side. Section 6 (Task 4): Win, deleting a customer, and homeowner emails still due.
-- Owner and office only; every write goes through a security-definer function; homeowners never get a grant here.

-- ───────────────────────── 1 · Settings ─────────────────────────
alter table public.company_lead_settings
  add column proposal_price_view text not null default 'option_totals'
    constraint company_lead_settings_proposal_price_view check (proposal_price_view in ('option_totals', 'line_items')),
  add column proposal_expiry_days integer not null default 30
    constraint company_lead_settings_proposal_expiry_days check (proposal_expiry_days between 1 and 180);
grant update (proposal_price_view, proposal_expiry_days) on public.company_lead_settings to authenticated;
update public.audit_field_policy set columns = columns || array['proposal_price_view', 'proposal_expiry_days']
  where table_name = 'company_lead_settings';

alter table public.outbound_operations drop constraint outbound_operations_template_check;
alter table public.outbound_operations
  add constraint outbound_operations_template_check
  check (template in ('invitation', 'notification', 'visit_confirmation', 'visit_reminder', 'proposal_nudge', 'proposal'));

-- ───────────────────────── 2 · Tables ─────────────────────────
-- A proposal is a frozen snapshot of one saved version as sent: the price view, the typed payment schedule and
-- timing, the company terms and identifiers as they read that day, and the PDF made from it. 'preparing' rows are
-- the hidden first step of Send and are never shown; expired is computed (open or declined past expires_on).
create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  estimate_id uuid not null references public.estimates (id) on delete cascade,
  version_id uuid not null references public.estimate_versions (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  recipient_email text not null constraint proposals_recipient_email
    check (recipient_email = lower(btrim(recipient_email)) and position('@' in recipient_email) > 1 and char_length(recipient_email) <= 254),
  price_view text not null constraint proposals_price_view check (price_view in ('option_totals', 'line_items')),
  payment_schedule text constraint proposals_payment_schedule
    check (payment_schedule is null or char_length(payment_schedule) between 1 and 1000),
  timing text constraint proposals_timing check (timing is null or char_length(timing) between 1 and 300),
  warranty_terms text,
  payment_terms text,
  identifiers jsonb not null default '[]'::jsonb,
  expires_on date not null,
  -- The proposal's address (/proposal/<key>): 64 hex characters from two random UUIDs. Owner and office read it for
  -- Copy link; opening it still needs a sign-in link emailed to recipient_email.
  link_key text not null unique constraint proposals_link_key check (link_key ~ '^[0-9a-f]{64}$'),
  status text not null default 'preparing'
    constraint proposals_status check (status in ('preparing', 'open', 'accepted', 'declined', 'replaced', 'withdrawn')),
  status_changed_at timestamptz,
  replaced_by uuid references public.proposals (id) on delete set null,
  pdf_file_id uuid references public.files (id) on delete set null,
  sent_at timestamptz,
  sent_by uuid default auth.uid() references auth.users (id) on delete set null,
  first_opened_at timestamptz,
  revived_at timestamptz,
  email_held_at timestamptz,
  email_queued_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
create index proposals_lead_idx on public.proposals (lead_id, created_at);
create index proposals_estimate_idx on public.proposals (estimate_id);
-- One live proposal per estimate: a newer send replaces it.
create unique index proposals_one_live on public.proposals (estimate_id) where status in ('open', 'accepted', 'declined');

-- What the homeowner (or John, for one agreed in person) accepted. Never changed after it is written.
create table public.proposal_acceptances (
  proposal_id uuid primary key references public.proposals (id) on delete cascade,
  kind text not null constraint proposal_acceptances_kind check (kind in ('homeowner', 'in_person')),
  -- section id → option id, for the version's sections with a choice; section_prices: section id → price (cents).
  picks jsonb not null,
  section_prices jsonb not null default '{}'::jsonb,
  total_cents bigint not null constraint proposal_acceptances_total check (total_cents >= 0),
  accepted_by uuid references auth.users (id) on delete set null,
  email text,
  typed_name text constraint proposal_acceptances_typed_name check (typed_name is null or char_length(typed_name) between 1 and 120),
  ip text constraint proposal_acceptances_ip check (ip is null or char_length(ip) <= 100),
  user_agent text constraint proposal_acceptances_user_agent check (user_agent is null or char_length(user_agent) <= 500),
  accepted_at timestamptz not null default clock_timestamp()
);

create table public.proposal_events (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  kind text not null constraint proposal_events_kind check (kind in ('opened', 'declined', 'question', 'stale_attempt')),
  body text constraint proposal_events_body check (body is null or char_length(body) between 1 and 2000),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create index proposal_events_proposal_idx on public.proposal_events (proposal_id, created_at);

-- Who has opened a proposal's link and signed in as its recipient (Task 3 writes it).
create table public.proposal_recipients (
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (proposal_id, user_id)
);
create index proposal_recipients_user_idx on public.proposal_recipients (user_id);

alter table public.proposals enable row level security;
alter table public.proposals force row level security;
alter table public.proposal_acceptances enable row level security;
alter table public.proposal_acceptances force row level security;
alter table public.proposal_events enable row level security;
alter table public.proposal_events force row level security;
alter table public.proposal_recipients enable row level security;
alter table public.proposal_recipients force row level security;
revoke all on public.proposals, public.proposal_acceptances, public.proposal_events, public.proposal_recipients from anon, authenticated;
grant select on public.proposals, public.proposal_acceptances, public.proposal_events, public.proposal_recipients to authenticated;
create policy proposals_select on public.proposals for select to authenticated using ((select public.is_org_staff()));
create policy proposal_acceptances_select on public.proposal_acceptances for select to authenticated using ((select public.is_org_staff()));
create policy proposal_events_select on public.proposal_events for select to authenticated using ((select public.is_org_staff()));
create policy proposal_recipients_select on public.proposal_recipients for select to authenticated using ((select public.is_org_staff()));

-- ───────────────────────── 3 · What never changes ─────────────────────────
-- A sent proposal's content is frozen. Only its workflow columns move, each through the functions below; the PDF and
-- the sent time are set once, when a preparing proposal goes live. Deleting is for a preparing proposal (discard,
-- the sweep) and for delete_customer's erase (app.erasing_customer, as for versions).
create function public.refuse_proposal_change() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_moving constant text[] := array['status', 'status_changed_at', 'replaced_by', 'pdf_file_id', 'sent_at', 'sent_by',
    'first_opened_at', 'revived_at', 'expires_on', 'email_held_at', 'email_queued_at'];
begin
  if tg_op = 'DELETE' then
    if old.status = 'preparing' or coalesce(current_setting('app.erasing_customer', true), '') = 'on' then
      return old;
    end if;
    raise exception 'A sent proposal is kept.' using errcode = '22023';
  end if;
  if (to_jsonb(new) - v_moving) is distinct from (to_jsonb(old) - v_moving) then
    raise exception 'A sent proposal can''t be changed.' using errcode = '22023';
  end if;
  if old.status <> 'preparing' and (new.pdf_file_id is distinct from old.pdf_file_id and new.pdf_file_id is not null
       or new.sent_at is distinct from old.sent_at) then
    raise exception 'A sent proposal can''t be changed.' using errcode = '22023';
  end if;
  if new.sent_by is distinct from old.sent_by and new.sent_by is not null then
    raise exception 'A sent proposal can''t be changed.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger proposals_frozen before update or delete on public.proposals
  for each row execute function public.refuse_proposal_change();
revoke execute on function public.refuse_proposal_change() from public, anon, authenticated;

create function public.refuse_acceptance_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(current_setting('app.erasing_customer', true), '') = 'on' then
      return old;
    end if;
    raise exception 'An acceptance is kept.' using errcode = '22023';
  end if;
  -- The one change allowed: accepted_by going to null when that login is deleted.
  if new.accepted_by is null and (to_jsonb(new) - 'accepted_by') = (to_jsonb(old) - 'accepted_by') then
    return new;
  end if;
  raise exception 'An acceptance can''t be changed.' using errcode = '22023';
end;
$$;
create trigger proposal_acceptances_frozen before update or delete on public.proposal_acceptances
  for each row execute function public.refuse_acceptance_change();
revoke execute on function public.refuse_acceptance_change() from public, anon, authenticated;

-- Open or declined past its expiry day (company timezone); accepted, replaced and withdrawn never expire.
create function public.proposal_expired(p_status text, p_expires_on date) returns boolean
language sql stable
set search_path = ''
as $$
  select p_status in ('open', 'declined') and p_expires_on < public.company_today()
$$;
revoke execute on function public.proposal_expired(text, date) from public, anon;
grant execute on function public.proposal_expired(text, date) to authenticated;

-- ───────────────────────── 4 · Sending ─────────────────────────
-- Text from a form: CRLF to LF, trimmed of all whitespace on both sides, empty is null.
create function public.proposal_text(p text) returns text
language sql immutable
set search_path = ''
as $$
  select nullif(public.trim_whitespace(replace(coalesce(p, ''), E'\r\n', E'\n')), '')
$$;

create function public.prepare_proposal(
  p_version uuid, p_email text, p_price_view text default null, p_payment_schedule text default null,
  p_timing text default null, p_expires_on date default null
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_version public.estimate_versions;
  v_estimate public.estimates;
  v_lead public.leads;
  v_email text := lower(coalesce(public.trim_whitespace(p_email), ''));
  v_view text;
  v_schedule text := public.proposal_text(p_payment_schedule);
  v_timing text := public.proposal_text(p_timing);
  v_today date := public.company_today();
  v_expires date;
  v_role public.app_role;
  v_id uuid;
begin
  perform public.require_estimate_staff();
  select * into v_version from public.estimate_versions where id = p_version;
  if not found then
    raise exception 'Version not found' using errcode = 'P0002';
  end if;
  select * into v_estimate from public.estimates where id = v_version.estimate_id;
  -- Lead before estimate, the order win_lead and delete_customer take.
  select * into v_lead from public.leads where id = v_estimate.lead_id for update;
  perform 1 from public.estimates where id = v_estimate.id for update;
  if v_lead.stage in ('won', 'lost') then
    raise exception 'This lead is closed. Reopen it to send a proposal.' using errcode = '22023';
  end if;
  if v_version.number <> (select max(number) from public.estimate_versions where estimate_id = v_estimate.id) then
    raise exception 'Only the latest version can be sent.' using errcode = '22023';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 254 then
    raise exception 'Enter the homeowner''s email address.' using errcode = '22023';
  end if;
  select p.role into v_role from auth.users u join public.profiles p on p.id = u.id where lower(u.email) = v_email;
  if found and v_role <> 'homeowner' then
    raise exception 'This email belongs to a staff or trade partner account.' using errcode = '22023';
  end if;
  select coalesce(p_price_view, s.proposal_price_view), s.proposal_expiry_days into v_view, v_expires
    from (select proposal_price_view, v_today + proposal_expiry_days as proposal_expiry_days from public.company_lead_settings) s;
  if v_view is null or v_view not in ('option_totals', 'line_items') then
    raise exception 'Choose how prices are shown.' using errcode = '22023';
  end if;
  if char_length(v_schedule) > 1000 then
    raise exception 'Keep the payment schedule to 1,000 characters.' using errcode = '22023';
  end if;
  if char_length(v_timing) > 300 then
    raise exception 'Keep the start and length to 300 characters.' using errcode = '22023';
  end if;
  v_expires := coalesce(p_expires_on, v_expires);
  if v_expires < v_today then
    raise exception 'The expiry date can''t be in the past.' using errcode = '22023';
  end if;
  if v_expires > v_today + 365 then
    raise exception 'Choose an expiry date within a year.' using errcode = '22023';
  end if;

  insert into public.proposals (estimate_id, version_id, lead_id, customer_id, recipient_email, price_view,
      payment_schedule, timing, warranty_terms, payment_terms, identifiers, expires_on, link_key)
    select v_estimate.id, v_version.id, v_lead.id, v_lead.customer_id, v_email, v_view, v_schedule, v_timing,
      public.proposal_text(c.warranty_terms), public.proposal_text(c.payment_terms),
      coalesce((select jsonb_agg(jsonb_build_object('label', i.label, 'value', i.value) order by i.sort_order, i.label)
                from public.company_identifiers i where i.show_on_documents), '[]'::jsonb),
      v_expires,
      replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
    from public.company_settings c where c.id
    returning id into v_id;
  if v_id is null then
    raise exception 'Set up the company before sending proposals' using errcode = '22023';
  end if;
  return v_id;
end;
$$;

-- Queues the proposal email (internal). The payload carries the key, never a link: deliverDue builds
-- /proposal/<key> from PUBLIC_ORIGIN. Each queueing gets its own key, so Send email again sends again.
create function public.queue_proposal_email(p_proposal uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.outbound_operations (operation_key, channel, recipient, template, payload)
    select 'proposal:' || x.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint, 'email',
      x.recipient_email, 'proposal', jsonb_build_object(
        'key', x.link_key,
        'companyName', coalesce(nullif(btrim(c.dba), ''), c.legal_name),
        'customerName', cu.display_name,
        'title', v.title,
        'expiresOn', x.expires_on::text)
    from public.proposals x
    join public.estimate_versions v on v.id = x.version_id
    join public.customers cu on cu.id = x.customer_id
    cross join public.company_settings c
    where x.id = p_proposal and c.id;
  update public.proposals set email_held_at = null, email_queued_at = clock_timestamp() where id = p_proposal;
end;
$$;
revoke execute on function public.queue_proposal_email(uuid) from public, anon, authenticated;

create function public.finish_proposal(p_proposal uuid, p_pdf_file uuid) returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.proposals;
  v_lead public.leads;
  v_number integer;
begin
  perform public.require_estimate_staff();
  select * into v from public.proposals where id = p_proposal;
  if not found then
    raise exception 'Proposal not found' using errcode = 'P0002';
  end if;
  select * into v_lead from public.leads where id = v.lead_id for update;
  perform 1 from public.estimates where id = v.estimate_id for update;
  select * into v from public.proposals where id = p_proposal for update;
  if v.status <> 'preparing' then
    raise exception 'This proposal was already sent.' using errcode = '22023';
  end if;
  if v.sent_by is distinct from auth.uid() then
    raise exception 'Only the person sending this proposal can finish it.' using errcode = '42501';
  end if;
  if v_lead.stage in ('won', 'lost') then
    raise exception 'This lead is closed. Reopen it to send a proposal.' using errcode = '22023';
  end if;
  select number into v_number from public.estimate_versions where id = v.version_id;
  if v_number <> (select max(number) from public.estimate_versions where estimate_id = v.estimate_id) then
    raise exception 'Only the latest version can be sent.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.files f
    where f.id = p_pdf_file and f.status = 'ready' and f.mime_type = 'application/pdf' and f.audience = 'named_users'
      and f.document_kind = 'estimate' and f.derivative_of is null and f.job_id is null
      and not exists (select 1 from public.proposals o where o.pdf_file_id = f.id)
  ) then
    raise exception 'The proposal PDF is missing.' using errcode = '22023';
  end if;

  update public.proposals set status = 'replaced', replaced_by = v.id, status_changed_at = now()
    where estimate_id = v.estimate_id and id <> v.id and status in ('open', 'accepted', 'declined');
  update public.proposals set status = 'open', status_changed_at = now(), sent_at = clock_timestamp(), pdf_file_id = p_pdf_file
    where id = v.id;
  -- A homeowner who already opened the replaced proposal, sent to the same email, can open this one straight away.
  insert into public.proposal_recipients (proposal_id, user_id)
    select v.id, r.user_id from public.proposal_recipients r join public.proposals o on o.id = r.proposal_id
    where o.replaced_by = v.id and o.recipient_email = v.recipient_email
    on conflict do nothing;
  insert into public.file_grants (file_id, user_id)
    select p_pdf_file, r.user_id from public.proposal_recipients r
    where r.proposal_id = v.id
      and not exists (select 1 from public.file_grants g where g.file_id = p_pdf_file and g.user_id = r.user_id);
  update public.leads set stage = 'proposal_sent', stage_entered_at = now(), stall_reminded_at = null where id = v.lead_id;
  perform public.log_lead(v.lead_id, 'stage', 'Proposal sent · version ' || v_number);
  if coalesce((select homeowner_messages_enabled from public.company_lead_settings), false) then
    perform public.queue_proposal_email(v.id);
  else
    update public.proposals set email_held_at = now() where id = v.id;
  end if;
  return v.link_key;
end;
$$;

create function public.discard_proposal(p_proposal uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.proposals;
begin
  perform public.require_estimate_staff();
  select * into v from public.proposals where id = p_proposal for update;
  if not found then
    return;
  end if;
  if v.status <> 'preparing' or v.sent_by is distinct from auth.uid() then
    raise exception 'Only the person sending a proposal can discard it before it is sent.' using errcode = '42501';
  end if;
  delete from public.proposals where id = p_proposal;
end;
$$;

-- Locks a sent proposal for an owner/office action; refuses a missing or preparing one.
create function public.lock_sent_proposal(p_proposal uuid) returns public.proposals
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.proposals;
begin
  perform public.require_estimate_staff();
  select * into v from public.proposals where id = p_proposal for update;
  if not found or v.status = 'preparing' then
    raise exception 'Proposal not found' using errcode = 'P0002';
  end if;
  return v;
end;
$$;
revoke execute on function public.lock_sent_proposal(uuid) from public, anon, authenticated;

create function public.withdraw_proposal(p_proposal uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.proposals;
begin
  perform public.require_estimate_staff();
  v := public.lock_sent_proposal(p_proposal);
  if v.status <> 'open' then
    raise exception 'Only an open proposal can be withdrawn.' using errcode = '22023';
  end if;
  update public.proposals set status = 'withdrawn', status_changed_at = now() where id = p_proposal;
  perform public.log_lead(v.lead_id, 'system', 'Proposal withdrawn');
end;
$$;

create function public.revive_proposal(p_proposal uuid, p_expires_on date) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.proposals;
  v_today date := public.company_today();
begin
  perform public.require_estimate_staff();
  v := public.lock_sent_proposal(p_proposal);
  if not public.proposal_expired(v.status, v.expires_on) then
    raise exception 'Only an expired proposal can be revived.' using errcode = '22023';
  end if;
  if p_expires_on is null or p_expires_on < v_today then
    raise exception 'The new expiry date can''t be in the past.' using errcode = '22023';
  end if;
  if p_expires_on > v_today + 365 then
    raise exception 'Choose an expiry date within a year.' using errcode = '22023';
  end if;
  update public.proposals set expires_on = p_expires_on, revived_at = now() where id = p_proposal;
  perform public.log_lead(v.lead_id, 'system', 'Proposal revived until ' || to_char(p_expires_on, 'Mon FMDD, YYYY'));
end;
$$;

create function public.send_proposal_email(p_proposal uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.proposals;
begin
  perform public.require_estimate_staff();
  v := public.lock_sent_proposal(p_proposal);
  if v.status <> 'open' or public.proposal_expired(v.status, v.expires_on) then
    raise exception 'Only an open proposal can be emailed.' using errcode = '22023';
  end if;
  if not coalesce((select homeowner_messages_enabled from public.company_lead_settings), false) then
    raise exception 'Homeowner emails are off.' using errcode = '22023';
  end if;
  perform public.queue_proposal_email(p_proposal);
end;
$$;

-- The 5-minute cron (service role): removes preparing proposals older than an hour, and estimate PDFs uploaded more
-- than an hour ago that no proposal points to (a Send that stopped between upload and finish). Returns the PDFs'
-- storage paths for the server to remove.
create function public.sweep_preparing_proposals() returns text[]
language plpgsql security definer
set search_path = ''
as $$
declare
  v_paths text[];
begin
  delete from public.proposals where status = 'preparing' and created_at < now() - interval '1 hour';
  with orphans as (
    delete from public.files f
    where f.document_kind = 'estimate' and f.mime_type = 'application/pdf' and f.created_at < now() - interval '1 hour'
      and not exists (select 1 from public.proposals x where x.pdf_file_id = f.id)
    returning f.path
  )
  select coalesce(array_agg(path), '{}') into v_paths from orphans;
  return v_paths;
end;
$$;
revoke execute on function public.sweep_preparing_proposals() from public, anon, authenticated;
grant execute on function public.sweep_preparing_proposals() to service_role;

-- The lead panel's Proposal card: the latest sent proposal on the lead, or null.
create function public.proposal_card(p_lead uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v public.proposals;
begin
  perform public.require_estimate_staff();
  select * into v from public.proposals where lead_id = p_lead and status <> 'preparing' order by created_at desc limit 1;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'id', v.id,
    'status', v.status,
    'expired', public.proposal_expired(v.status, v.expires_on),
    'version_number', (select number from public.estimate_versions where id = v.version_id),
    'price_view', v.price_view,
    'recipient_email', v.recipient_email,
    'sent_at', v.sent_at,
    'first_opened_at', v.first_opened_at,
    'expires_on', v.expires_on,
    'revived_at', v.revived_at,
    'email_held', v.email_held_at is not null,
    'email_queued_at', v.email_queued_at,
    'link_key', v.link_key,
    'pdf_file_id', v.pdf_file_id,
    'acceptance', (select jsonb_build_object('kind', a.kind, 'picks', a.picks, 'total_cents', a.total_cents,
                     'typed_name', a.typed_name, 'accepted_at', a.accepted_at,
                     'accepted_by_name', (select p.display_name from public.profiles p where p.id = a.accepted_by))
                   from public.proposal_acceptances a where a.proposal_id = v.id),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'body', e.body, 'created_at', e.created_at)
                          order by e.created_at)
                        from public.proposal_events e where e.proposal_id = v.id), '[]'::jsonb));
end;
$$;

revoke execute on function public.prepare_proposal(uuid, text, text, text, text, date) from public, anon;
revoke execute on function public.finish_proposal(uuid, uuid) from public, anon;
revoke execute on function public.discard_proposal(uuid) from public, anon;
revoke execute on function public.withdraw_proposal(uuid) from public, anon;
revoke execute on function public.revive_proposal(uuid, date) from public, anon;
revoke execute on function public.send_proposal_email(uuid) from public, anon;
revoke execute on function public.proposal_card(uuid) from public, anon;
revoke execute on function public.proposal_text(text) from public, anon;
grant execute on function public.prepare_proposal(uuid, text, text, text, text, date) to authenticated;
grant execute on function public.finish_proposal(uuid, uuid) to authenticated;
grant execute on function public.discard_proposal(uuid) to authenticated;
grant execute on function public.withdraw_proposal(uuid) to authenticated;
grant execute on function public.revive_proposal(uuid, date) to authenticated;
grant execute on function public.send_proposal_email(uuid) to authenticated;
grant execute on function public.proposal_card(uuid) to authenticated;
grant execute on function public.proposal_text(text) to authenticated;

-- ───────────────────────── 5 · The homeowner side (Task 3) ─────────────────────────
-- Opening a proposal's link: the signed-in email must be the recipient's. A login with no profile yet (someone who
-- just signed in by email link) becomes a homeowner, as redeem_invitation does; any other kind of account is
-- refused. Redeeming records the recipient and grants the PDF; it never adds a job membership.
create function public.redeem_proposal_link(p_key text) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v public.proposals;
  v_email text;
  v_profile public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to open this proposal' using errcode = '42501';
  end if;
  select * into v from public.proposals where link_key = p_key and status <> 'preparing';
  if not found then
    raise exception 'This proposal link is no longer valid.' using errcode = '22023';
  end if;
  select lower(email) into v_email from auth.users where id = v_uid;
  if v_email is distinct from v.recipient_email then
    raise exception 'This proposal was sent to a different email address.' using errcode = '42501';
  end if;
  select * into v_profile from public.profiles where id = v_uid for update;
  if not found then
    insert into public.profiles (id, role, display_name, created_by)
      select v_uid, 'homeowner', c.display_name, v.sent_by from public.customers c where c.id = v.customer_id;
    insert into public.profile_contacts (profile_id, email) values (v_uid, v.recipient_email);
  elsif v_profile.status <> 'active' then
    raise exception 'This account is disabled' using errcode = '42501';
  elsif v_profile.role <> 'homeowner' then
    raise exception 'This email belongs to another kind of account.' using errcode = '22023';
  end if;
  insert into public.proposal_recipients (proposal_id, user_id) values (v.id, v_uid) on conflict do nothing;
  if v.pdf_file_id is not null then
    insert into public.file_grants (file_id, user_id)
      select v.pdf_file_id, v_uid
      where not exists (select 1 from public.file_grants g where g.file_id = v.pdf_file_id and g.user_id = v_uid);
  end if;
  return v.id;
end;
$$;

-- A proposal the signed-in homeowner (email-link session) has opened; refuses anyone else.
create function public.my_proposal(p_proposal uuid, p_lock boolean default false) returns public.proposals
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.proposals;
begin
  if (select public.app_role()) is distinct from 'homeowner' or not exists (
    select 1 from public.proposal_recipients r where r.proposal_id = p_proposal and r.user_id = auth.uid()
  ) then
    raise exception 'This proposal isn''t yours to open.' using errcode = '42501';
  end if;
  if p_lock then
    select * into v from public.proposals where id = p_proposal for update;
  else
    select * into v from public.proposals where id = p_proposal;
  end if;
  return v;
end;
$$;
revoke execute on function public.my_proposal(uuid, boolean) from public, anon, authenticated;

create function public.proposal_acceptance_json(p_proposal uuid) returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object('kind', a.kind, 'picks', a.picks, 'total_cents', a.total_cents,
    'typed_name', a.typed_name, 'accepted_at', a.accepted_at)
  from public.proposal_acceptances a where a.proposal_id = p_proposal
$$;
revoke execute on function public.proposal_acceptance_json(uuid) from public, anon, authenticated;

-- The proposal as the homeowner sees it: the frozen version shaped by the proposal's price view. Never a cost,
-- markup, margin or overhead field; lines only in the every-line view. The shape is RawProposal, read by
-- shapeProposalView (app/lib/proposals.ts).
create function public.proposal_for_homeowner(p_proposal uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  x public.proposals := public.my_proposal(p_proposal);
begin
  return (
    select jsonb_build_object(
      'id', x.id,
      'status', x.status,
      'expired', public.proposal_expired(x.status, x.expires_on),
      'title', v.title,
      'customer_name', cu.display_name,
      'address', nullif(concat_ws(', ', pr.address_line1, pr.city, pr.region), ''),
      'version_number', v.number,
      'price_view', x.price_view,
      'exclusions', v.exclusions,
      'notes', v.notes,
      'payment_schedule', x.payment_schedule,
      'timing', x.timing,
      'warranty_terms', x.warranty_terms,
      'payment_terms', x.payment_terms,
      'identifiers', x.identifiers,
      'sent_at', x.sent_at,
      'expires_on', x.expires_on::text,
      'recommended_total_cents', v.price_cents,
      'low_total_cents', v.low_price_cents,
      'high_total_cents', v.high_price_cents,
      'newer_proposal_id', (select x.replaced_by where exists (
          select 1 from public.proposal_recipients r where r.proposal_id = x.replaced_by and r.user_id = auth.uid())),
      'acceptance', public.proposal_acceptance_json(x.id),
      'sections', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', s.id,
          'name', s.name,
          'recommended_option_id', s.recommended_option_id,
          'options', (
            select jsonb_agg(jsonb_build_object(
              'id', o.id,
              'name', o.name,
              'price_cents', o.price_cents,
              'includes', (
                select coalesce(jsonb_agg(jsonb_build_object(
                  'description', l.description,
                  'allowance_cents', case when l.kind = 'allowance' then l.line_price_cents end) order by l.sort), '[]'::jsonb)
                from public.estimate_version_lines l where l.option_id = o.id),
              'lines', case when x.price_view = 'line_items' then (
                select coalesce(jsonb_agg(jsonb_build_object(
                  'description', l.description, 'qty_milli', l.qty_milli, 'unit', l.unit, 'kind', l.kind,
                  'price_cents', l.line_price_cents, 'special_order', l.special_order) order by l.sort), '[]'::jsonb)
                from public.estimate_version_lines l where l.option_id = o.id) end
            ) order by o.sort)
            from public.estimate_version_options o where o.section_id = s.id)
        ) order by s.sort)
        from public.estimate_version_sections s where s.version_id = v.id), '[]'::jsonb))
    from public.estimate_versions v
    join public.customers cu on cu.id = x.customer_id
    join public.leads l on l.id = x.lead_id
    left join public.properties pr on pr.id = l.property_id
    where v.id = x.version_id);
end;
$$;

create function public.my_proposals()
returns table (id uuid, title text, version_number integer, status text, expired boolean, expires_on date, sent_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select x.id, v.title, v.number, x.status, public.proposal_expired(x.status, x.expires_on), x.expires_on, x.sent_at
  from public.proposals x
  join public.proposal_recipients r on r.proposal_id = x.id and r.user_id = auth.uid()
  join public.estimate_versions v on v.id = x.version_id
  where (select public.app_role()) = 'homeowner' and x.status <> 'preparing'
  order by x.sent_at desc
$$;

create function public.proposal_customer_name(p public.proposals) returns text
language sql stable security definer
set search_path = ''
as $$
  select display_name from public.customers where id = p.customer_id
$$;
revoke execute on function public.proposal_customer_name(public.proposals) from public, anon, authenticated;

create function public.record_proposal_open(p_proposal uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.proposals := public.my_proposal(p_proposal, true);
begin
  if v.first_opened_at is not null then
    return;
  end if;
  update public.proposals set first_opened_at = now() where id = v.id;
  insert into public.proposal_events (proposal_id, kind) values (v.id, 'opened');
  perform public.notify_org_staff('proposal_opened',
    public.notification_title('Proposal opened: ', public.proposal_customer_name(v)), '/office/leads/' || v.lead_id, 'lead', v.lead_id);
end;
$$;

-- Why a homeowner action can't go ahead on this proposal, or null when it can. Accept and decline need an open
-- proposal that hasn't expired; a question can be asked on any proposal that wasn't replaced or withdrawn.
create function public.proposal_refusal(v public.proposals, p_action text) returns text
language sql stable
set search_path = ''
as $$
  select case
    when v.status in ('replaced', 'withdrawn') then v.status
    when p_action = 'ask' then null
    when v.status in ('accepted', 'declined') then v.status
    when public.proposal_expired(v.status, v.expires_on) then 'expired'
  end
$$;
revoke execute on function public.proposal_refusal(public.proposals, text) from public, anon, authenticated;

-- A homeowner acted on a proposal that is no longer open: noted once a company day, and owner and office are told.
create function public.record_stale_attempt(v public.proposals) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.proposal_events e
    where e.proposal_id = v.id and e.kind = 'stale_attempt'
      and (e.created_at at time zone (select timezone from public.company_settings where id))::date = public.company_today()
  ) then
    return;
  end if;
  insert into public.proposal_events (proposal_id, kind) values (v.id, 'stale_attempt');
  perform public.notify_org_staff('proposal_stale_attempt',
    public.notification_title('Homeowner tried to act on an old proposal: ', public.proposal_customer_name(v)),
    '/office/leads/' || v.lead_id, 'lead', v.lead_id);
end;
$$;
revoke execute on function public.record_stale_attempt(public.proposals) from public, anon, authenticated;

-- The picks checked against a version: every section with a choice picked with one of its own options, nothing
-- else. Returns {picks: section → option (choice sections), prices: section → price, total} from the frozen prices.
create function public.proposal_pick_total(p_version uuid, p_picks jsonb) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_section record;
  v_pick text;
  v_price bigint;
  v_total bigint := 0;
  v_picks jsonb := '{}'::jsonb;
  v_prices jsonb := '{}'::jsonb;
  v_choice_ids text[] := '{}';
begin
  if p_picks is null or jsonb_typeof(p_picks) <> 'object' then
    raise exception 'Pick an option in every section.' using errcode = '22023';
  end if;
  for v_section in
    select s.id, (select count(*) from public.estimate_version_options o where o.section_id = s.id) as n
    from public.estimate_version_sections s where s.version_id = p_version order by s.sort
  loop
    if v_section.n = 1 then
      select o.price_cents into v_price from public.estimate_version_options o where o.section_id = v_section.id;
    else
      v_choice_ids := v_choice_ids || v_section.id::text;
      v_pick := p_picks ->> v_section.id::text;
      if v_pick is null then
        raise exception 'Pick an option in every section.' using errcode = '22023';
      end if;
      select o.price_cents into v_price from public.estimate_version_options o
        where o.section_id = v_section.id and o.id::text = v_pick;
      if not found then
        raise exception 'That option isn''t part of this proposal.' using errcode = '22023';
      end if;
      v_picks := v_picks || jsonb_build_object(v_section.id::text, v_pick);
    end if;
    v_total := v_total + v_price;
    v_prices := v_prices || jsonb_build_object(v_section.id::text, v_price);
  end loop;
  if exists (select 1 from jsonb_object_keys(p_picks) k where k <> all (v_choice_ids)) then
    raise exception 'That option isn''t part of this proposal.' using errcode = '22023';
  end if;
  return jsonb_build_object('picks', v_picks, 'prices', v_prices, 'total', v_total);
end;
$$;
revoke execute on function public.proposal_pick_total(uuid, jsonb) from public, anon, authenticated;

-- Accepting: every section with a choice picked with one of its own options, the total the page showed equal to the
-- one recomputed here from the frozen option prices, and the homeowner's typed name. A repeat returns the first
-- acceptance. A proposal that is no longer open answers {ok: false, reason} (and is noted) instead of raising, so
-- the note and the notification are kept.
create function public.accept_proposal(
  p_proposal uuid, p_picks jsonb, p_total_cents bigint, p_typed_name text,
  p_ip text default null, p_user_agent text default null
) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.proposals := public.my_proposal(p_proposal, true);
  v_reason text;
  v_name text := public.proposal_text(p_typed_name);
  v_result jsonb;
  v_total bigint;
begin
  if v.status = 'accepted' then
    return jsonb_build_object('ok', true, 'acceptance', public.proposal_acceptance_json(v.id));
  end if;
  v_reason := public.proposal_refusal(v, 'accept');
  if v_reason is not null then
    perform public.record_stale_attempt(v);
    return jsonb_build_object('ok', false, 'reason', v_reason);
  end if;
  if v_name is null or char_length(v_name) > 120 then
    raise exception 'Type your full name to accept.' using errcode = '22023';
  end if;
  v_result := public.proposal_pick_total(v.version_id, p_picks);
  v_total := (v_result ->> 'total')::bigint;
  if p_total_cents is distinct from v_total then
    raise exception 'The total has changed. Reload the proposal.' using errcode = '22023';
  end if;

  insert into public.proposal_acceptances (proposal_id, kind, picks, section_prices, total_cents, accepted_by, email,
      typed_name, ip, user_agent)
    values (v.id, 'homeowner', v_result -> 'picks', v_result -> 'prices', v_total, auth.uid(), (select lower(email) from auth.users where id = auth.uid()),
      v_name, left(public.proposal_text(p_ip), 100), left(public.proposal_text(p_user_agent), 500));
  update public.proposals set status = 'accepted', status_changed_at = now() where id = v.id;
  perform public.log_lead(v.lead_id, 'system', 'Proposal accepted by ' || v_name);
  perform public.notify_org_staff('proposal_accepted',
    public.notification_title('Proposal accepted: ', public.proposal_customer_name(v)), '/office/leads/' || v.lead_id, 'lead', v.lead_id);
  return jsonb_build_object('ok', true, 'acceptance', public.proposal_acceptance_json(v.id));
end;
$$;

create function public.decline_proposal(p_proposal uuid, p_reason text default null) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.proposals := public.my_proposal(p_proposal, true);
  v_reason text := public.proposal_refusal(v, 'decline');
  v_text text := public.proposal_text(p_reason);
begin
  if char_length(v_text) > 1000 then
    raise exception 'Keep the reason to 1,000 characters.' using errcode = '22023';
  end if;
  if v_reason is not null then
    perform public.record_stale_attempt(v);
    return jsonb_build_object('ok', false, 'reason', v_reason);
  end if;
  insert into public.proposal_events (proposal_id, kind, body) values (v.id, 'declined', v_text);
  update public.proposals set status = 'declined', status_changed_at = now() where id = v.id;
  perform public.log_lead(v.lead_id, 'system', 'Proposal declined' || coalesce(': ' || left(v_text, 1900), ''));
  perform public.notify_org_staff('proposal_declined',
    public.notification_title('Proposal declined: ', public.proposal_customer_name(v)), '/office/leads/' || v.lead_id, 'lead', v.lead_id);
  return jsonb_build_object('ok', true);
end;
$$;

create function public.ask_proposal_question(p_proposal uuid, p_text text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.proposals := public.my_proposal(p_proposal, true);
  v_reason text := public.proposal_refusal(v, 'ask');
  v_text text := public.proposal_text(p_text);
begin
  if v_text is null or char_length(v_text) > 2000 then
    raise exception 'Write your question (up to 2,000 characters).' using errcode = '22023';
  end if;
  if v_reason is not null then
    perform public.record_stale_attempt(v);
    return jsonb_build_object('ok', false, 'reason', v_reason);
  end if;
  insert into public.proposal_events (proposal_id, kind, body) values (v.id, 'question', v_text);
  perform public.log_lead(v.lead_id, 'note', 'Question from the homeowner: ' || left(v_text, 1950));
  perform public.notify_org_staff('proposal_question',
    public.notification_title('Question from ' || public.proposal_customer_name(v) || ': ', v_text),
    '/office/leads/' || v.lead_id, 'lead', v.lead_id);
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.redeem_proposal_link(text) from public, anon;
revoke execute on function public.proposal_for_homeowner(uuid) from public, anon;
revoke execute on function public.my_proposals() from public, anon;
revoke execute on function public.record_proposal_open(uuid) from public, anon;
revoke execute on function public.accept_proposal(uuid, jsonb, bigint, text, text, text) from public, anon;
revoke execute on function public.decline_proposal(uuid, text) from public, anon;
revoke execute on function public.ask_proposal_question(uuid, text) from public, anon;
grant execute on function public.redeem_proposal_link(text) to authenticated;
grant execute on function public.proposal_for_homeowner(uuid) to authenticated;
grant execute on function public.my_proposals() to authenticated;
grant execute on function public.record_proposal_open(uuid) to authenticated;
grant execute on function public.accept_proposal(uuid, jsonb, bigint, text, text, text) to authenticated;
grant execute on function public.decline_proposal(uuid, text) to authenticated;
grant execute on function public.ask_proposal_question(uuid, text) to authenticated;

-- ───────────────────────── 6 · Win, delete, email (Task 4) ─────────────────────────
-- Win carries the proposal the homeowner accepted. When proposals were sent and none accepted, Win needs to be
-- told which one was agreed in person (p_in_person: {proposal, picks}); it records that acceptance as the caller's.
-- With no proposal ever sent, Win works as in 3A (unsaved draft changes become a version first). The homeowner who
-- opened the carried proposal joins the job at once, with no invitation; the proposals' PDFs move to the job.
drop function public.win_lead(uuid, text, text, text);
create function public.win_lead(
  p_lead uuid, p_job_name text, p_invite_email text default null, p_invite_token text default null,
  p_in_person jsonb default null
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.leads;
  v_job uuid;
  v_name text;
  v_email text := nullif(lower(btrim(p_invite_email)), '');
  v_cancelled integer;
  v_estimate uuid;
  v_accepted public.proposals;
  v_chosen public.proposals;
  v_sent boolean;
  v_pick jsonb;
  v_member uuid;
  v_joined boolean := false;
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
  select id into v_estimate from public.estimates where lead_id = p_lead for update;

  select * into v_accepted from public.proposals where lead_id = p_lead and status = 'accepted' for update;
  v_sent := exists (select 1 from public.proposals where lead_id = p_lead and status <> 'preparing');
  if v_accepted.id is null and v_sent then
    if p_in_person is null or jsonb_typeof(p_in_person) <> 'object' then
      raise exception 'Choose which proposal they agreed to.' using errcode = '22023';
    end if;
    select * into v_chosen from public.proposals
      where id::text = p_in_person ->> 'proposal' and lead_id = p_lead and status in ('open', 'declined', 'replaced')
      for update;
    if not found then
      raise exception 'Choose a proposal that was sent on this lead.' using errcode = '22023';
    end if;
    v_pick := public.proposal_pick_total(v_chosen.version_id, p_in_person -> 'picks');
  end if;

  insert into public.jobs (name, status, property_id, customer_id, lead_id, work_details)
    values (btrim(p_job_name), 'pre_construction', v.property_id, v.customer_id, p_lead, nullif(public.trim_whitespace(v.description), ''))
    returning id into v_job;
  if v_estimate is not null then
    if not v_sent and public.estimate_has_unsaved_changes(v_estimate) then
      perform public.estimate_freeze_version(v_estimate, 'Saved when the lead was won');
    end if;
    update public.estimates set job_id = v_job where id = v_estimate;
  end if;
  if v_chosen.id is not null then
    update public.proposals set status = 'withdrawn', status_changed_at = now()
      where estimate_id = v_chosen.estimate_id and id <> v_chosen.id and status in ('open', 'declined');
    update public.proposals set status = 'accepted', status_changed_at = now() where id = v_chosen.id;
    insert into public.proposal_acceptances (proposal_id, kind, picks, section_prices, total_cents, accepted_by)
      values (v_chosen.id, 'in_person', v_pick -> 'picks', v_pick -> 'prices', (v_pick ->> 'total')::bigint, auth.uid());
    perform public.log_lead(p_lead, 'system', 'Proposal version '
      || (select number from public.estimate_versions where id = v_chosen.version_id) || ' agreed in person');
    v_accepted := v_chosen;
  end if;
  update public.files set job_id = v_job where lead_id = p_lead;
  update public.files set job_id = v_job
    where id in (select pdf_file_id from public.proposals where lead_id = p_lead and pdf_file_id is not null);
  if v_accepted.id is not null then
    for v_member in
      select r.user_id from public.proposal_recipients r join public.profiles pr on pr.id = r.user_id
      where r.proposal_id = v_accepted.id and pr.role = 'homeowner' and pr.status = 'active'
    loop
      if not exists (select 1 from public.job_members m where m.job_id = v_job and m.user_id = v_member and m.removed_at is null) then
        insert into public.job_members (job_id, user_id, job_role, added_by)
          values (v_job, v_member, 'crew', auth.uid()); -- job_role replaced by the derive trigger
      end if;
      v_joined := true;
    end loop;
  end if;
  update public.leads
    set stage = 'won', stage_entered_at = now(), won_at = now(), next_step = null, next_step_due = null
    where id = p_lead;
  perform public.log_lead(p_lead, 'stage', 'Won · job ' || btrim(p_job_name) || ' created');
  update public.site_visits set status = 'cancelled' where lead_id = p_lead and status = 'scheduled';
  get diagnostics v_cancelled = row_count;
  if v_cancelled > 0 then
    perform public.log_lead(p_lead, 'visit', 'Site visit cancelled: the lead was won');
  end if;

  if v_email is not null and v_joined and v_email = v_accepted.recipient_email then
    perform public.log_lead(p_lead, 'system', 'Homeowner added to the job (they opened the proposal)');
  elsif v_email is not null then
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
revoke execute on function public.win_lead(uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.win_lead(uuid, text, text, text, jsonb) to authenticated;

-- Deleting a customer also erases their proposals (0038): as 0035, plus the proposal PDFs, events, acceptances,
-- recipients and proposal emails, and those rows' audit details.
create or replace function public.delete_customer(p_customer uuid, p_confirm_name text) returns text[]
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
  v_estimates uuid[];
  v_versions uuid[];
  v_proposals uuid[];
  v_events uuid[];
  v_pdfs uuid[];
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
  -- Their leads before their estimates, the order estimate_lock_for_change and win_lead take, so an estimate save
  -- running at the same time waits instead of deadlocking. A Win of one of their leads at the same moment can still
  -- deadlock (40P01, as since 0031): this holds the customer row first, and Win, holding the lead, inserts a job whose
  -- customer key waits on that row. Postgres stops one of the two; nothing half-done is kept, and the app asks to try
  -- again (winLead, branch review M-1).
  perform 1 from public.leads where id = any (v_leads) order by id for update;
  select coalesce(array_agg(id), '{}') into v_activities from public.lead_activities where lead_id = any (v_leads);
  select coalesce(array_agg(id), '{}') into v_visits from public.site_visits where lead_id = any (v_leads);
  select coalesce(array_agg(id), '{}'), coalesce(array_agg(path), '{}') into v_files, v_paths
    from public.files where lead_id = any (v_leads);
  select coalesce(array_agg(id), '{}') into v_estimates from public.estimates where lead_id = any (v_leads);
  select coalesce(array_agg(id), '{}') into v_versions from public.estimate_versions where estimate_id = any (v_estimates);
  -- Their proposals (0038): the PDFs, the events and the proposal emails go too (Chris, 15 Dec 2026: allowed while
  -- they have no job; the proposal is erased with them).
  select coalesce(array_agg(id), '{}'), coalesce(array_agg(pdf_file_id) filter (where pdf_file_id is not null), '{}')
    into v_proposals, v_pdfs from public.proposals where lead_id = any (v_leads);
  select coalesce(array_agg(id), '{}') into v_events from public.proposal_events where proposal_id = any (v_proposals);
  v_paths := v_paths || coalesce((select array_agg(path) from public.files where id = any (v_pdfs)), '{}');

  -- Other customers' leads that name them as the referrer (Chris: they become source Other).
  update public.leads
    set source = 'other', source_note = 'Referral (customer removed)', referred_by_customer_id = null
    where referred_by_customer_id = p_customer and customer_id <> p_customer;

  -- Notification emails about them go too: notify() keys each one 'notification:<notification id>' and copies the
  -- title, which names the customer, into the payload. One queued while the person's in-app channel was off has no
  -- notification row (a random key), so it is found by its link to their lead's pages. All statuses, as the
  -- homeowner emails above (0031).
  delete from public.outbound_operations
    where template = 'notification'
      and (operation_key in (select 'notification:' || n.id::text from public.notifications n
                              where n.entity_id = any (v_leads) or n.entity_id = any (v_estimates))
        or payload ->> 'linkPath' in (select '/office/leads/' || l::text from unnest(v_leads) as l)
        or payload ->> 'linkPath' like any (select '/office/leads/' || l::text || '/%' from unnest(v_leads) as l));
  delete from public.notifications where entity_id = any (v_leads) or entity_id = any (v_estimates);
  if v.email is not null then
    delete from public.outbound_operations
      where recipient = v.email and template in ('visit_confirmation', 'visit_reminder', 'proposal_nudge');
  end if;
  delete from public.outbound_operations
    where template = 'proposal' and split_part(operation_key, ':', 2) in (select unnest(v_proposals)::text);
  delete from public.files where id = any (v_files) and derivative_of is not null;
  delete from public.files where id = any (v_files);
  delete from public.site_visits where id = any (v_visits);
  delete from public.lead_activities where id = any (v_activities);
  -- Drafts and versions go with their estimate (on delete cascade).
  perform set_config('app.erasing_customer', 'on', true);
  delete from public.estimates where id = any (v_estimates);
  perform set_config('app.erasing_customer', 'off', true);
  -- Their proposals went with the estimates (on delete cascade, under the same flag); now their PDFs.
  delete from public.files where id = any (v_pdfs);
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
      or (table_name = 'files' and row_id = any (select unnest(v_files || v_pdfs)::text))
      or (table_name in ('proposals', 'proposal_acceptances', 'proposal_recipients')
          and split_part(row_id, ':', 1) = any (select unnest(v_proposals)::text))
      or (table_name = 'proposal_events' and row_id = any (select unnest(v_events)::text))
      or (table_name = 'estimates' and row_id = any (select unnest(v_estimates)::text))
      or (table_name = 'estimate_versions' and row_id = any (select unnest(v_versions)::text));
  return v_paths;
end;
$$;


-- Homeowner emails still due (0028), plus the proposal email and the nudge stopping once the homeowner answered.
create or replace function public.homeowner_message_still_due(p_key text) returns boolean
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
  if v_kind is null or v_kind not in ('visit_confirmation', 'visit_reminder', 'proposal_nudge', 'proposal') then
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
  -- The proposal email (0038): only while that proposal is open and not expired.
  if v_kind = 'proposal' then
    return exists (
      select 1 from public.proposals x
      where x.id = v_id and x.status = 'open' and not public.proposal_expired(x.status, x.expires_on));
  end if;
  -- No nudge once the homeowner has accepted or declined the proposal (0038).
  if v_kind = 'proposal_nudge' then
    return exists (
      select 1 from public.leads l
      where l.id = v_id and l.stage = 'proposal_sent' and floor(extract(epoch from l.stage_entered_at))::bigint = v_epoch)
      and not exists (select 1 from public.proposals x where x.lead_id = v_id and x.status in ('accepted', 'declined'));
  end if;
  return exists (
    select 1 from public.site_visits v join public.leads l on l.id = v.lead_id
    where v.id = v_id and v.status = 'scheduled' and l.stage <> 'lost'
      and floor(extract(epoch from v.starts_at))::bigint = v_epoch and v.starts_at > now()
      and (v_kind = 'visit_confirmation' or (v.starts_at at time zone v_tz)::date = (now() at time zone v_tz)::date + 1));
end;
$$;

-- ───────────────────────── 7 · Audit ─────────────────────────
-- link_key is left out of the captured columns (tests/isolated/audit-coverage.test.ts): it is the proposal's address.
insert into public.audit_field_policy (table_name, columns, key_columns) values
  ('proposals', array['id', 'estimate_id', 'version_id', 'lead_id', 'customer_id', 'recipient_email', 'price_view',
    'payment_schedule', 'timing', 'warranty_terms', 'payment_terms', 'identifiers', 'expires_on', 'status',
    'status_changed_at', 'replaced_by', 'pdf_file_id', 'sent_at', 'sent_by', 'first_opened_at', 'revived_at',
    'email_held_at', 'email_queued_at', 'created_at'], array['id']),
  ('proposal_acceptances', array['proposal_id', 'kind', 'picks', 'section_prices', 'total_cents', 'accepted_by', 'email',
    'typed_name', 'ip', 'user_agent', 'accepted_at'], array['proposal_id']),
  ('proposal_events', array['id', 'proposal_id', 'kind', 'body', 'created_by', 'created_at'], array['id']),
  ('proposal_recipients', array['proposal_id', 'user_id', 'created_at'], array['proposal_id', 'user_id']);
create trigger audit_capture after insert or update or delete on public.proposals
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.proposal_acceptances
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.proposal_events
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.proposal_recipients
  for each row execute function audit.capture();
