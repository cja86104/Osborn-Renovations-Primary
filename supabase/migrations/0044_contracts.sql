-- 0044 · Contracts and e-sign (Phase 4, Chris 17 Dec 2026). Spec docs/superpowers/specs/2026-12-17-phase-4-contracts-design.md,
-- plan docs/superpowers/plans/2026-12-17-phase-4-contracts.md Tasks 5–6. Follows 0042 (customers on jobs) and 0043 (the
-- contract template).
--
-- Part 1 (Task 5): the shared signing engine. A signed document (a contract now; change orders, selections and lien
-- waivers in later phases) gets one request per homeowner signer (order 1, any order among them) and one for an owner
-- (order 2). Homeowners reach theirs by an emailed link and an email sign-in; an owner countersigns once every
-- homeowner has. Each signature records who, how (typed or drawn), the initials, when, from where, and the SHA-256
-- of the exact document the signer was shown. Owner and office read the tables; every write goes through a
-- security-definer function; a signature never changes.

-- ───────────────────────── 1 · The signing engine ─────────────────────────
create table public.signing_requests (
  id uuid primary key default gen_random_uuid(),
  document_kind text not null
    constraint signing_requests_kind check (document_kind in ('contract', 'change_order', 'selection', 'lien_waiver')),
  document_id uuid not null,
  document_sha256 text not null constraint signing_requests_sha256 check (document_sha256 ~ '^[0-9a-f]{64}$'),
  -- The document's PDF, granted to a homeowner signer when they redeem their link.
  document_file_id uuid references public.files (id) on delete set null,
  signer_order smallint not null constraint signing_requests_order check (signer_order in (1, 2)),
  signer_role text not null constraint signing_requests_role check (signer_role in ('homeowner', 'owner')),
  -- A homeowner signer is named on the document; the owner request is for whichever active owner countersigns.
  signer_name text constraint signing_requests_name check (signer_name is null or char_length(signer_name) between 1 and 120),
  signer_email text constraint signing_requests_email
    check (signer_email is null or (signer_email = lower(btrim(signer_email)) and position('@' in signer_email) > 1 and char_length(signer_email) <= 254)),
  -- The homeowner's address (/sign/<key>): 64 hex characters; opening it still needs an email sign-in as the signer.
  link_key text unique constraint signing_requests_link_key check (link_key is null or link_key ~ '^[0-9a-f]{64}$'),
  user_id uuid references public.profiles (id) on delete set null,
  initials_required text[] not null default '{}',
  status text not null default 'pending' constraint signing_requests_status check (status in ('pending', 'signed', 'voided')),
  opened_at timestamptz,
  voided_at timestamptz,
  void_reason text constraint signing_requests_void_reason check (void_reason is null or char_length(void_reason) between 1 and 500),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  constraint signing_requests_signer check (
    (signer_role = 'homeowner' and signer_order = 1 and signer_name is not null and signer_email is not null and link_key is not null)
    or (signer_role = 'owner' and signer_order = 2 and signer_email is null and link_key is null)
  )
);
create index signing_requests_document_idx on public.signing_requests (document_kind, document_id);
create index signing_requests_user_idx on public.signing_requests (user_id) where user_id is not null;

create table public.signatures (
  request_id uuid primary key references public.signing_requests (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  typed_name text not null constraint signatures_typed_name check (char_length(typed_name) between 1 and 120),
  method text not null constraint signatures_method check (method in ('typed', 'drawn')),
  -- A drawn signature as SVG path data (no image file), drawn as it was in the executed PDF.
  drawing text constraint signatures_drawing
    check (drawing is null or (char_length(drawing) between 1 and 20000 and drawing ~ '^[MmLlCcQqZz0-9 .,-]+$')),
  -- section key → {"initials": "DM", "at": timestamp}, for each section the request needed initialled.
  initials jsonb not null default '{}'::jsonb constraint signatures_initials check (jsonb_typeof(initials) = 'object'),
  agreed_at timestamptz not null,
  ip text constraint signatures_ip check (ip is null or char_length(ip) <= 100),
  user_agent text constraint signatures_user_agent check (user_agent is null or char_length(user_agent) <= 500),
  document_sha256 text not null constraint signatures_sha256 check (document_sha256 ~ '^[0-9a-f]{64}$'),
  signed_at timestamptz not null default clock_timestamp(),
  constraint signatures_drawn_has_drawing check ((method = 'drawn') = (drawing is not null))
);

-- Each copy of an executed document sent to someone, and its tries; a resend tries again with the same file.
create table public.document_deliveries (
  id uuid primary key default gen_random_uuid(),
  document_kind text not null
    constraint document_deliveries_kind check (document_kind in ('contract', 'change_order', 'selection', 'lien_waiver')),
  document_id uuid not null,
  file_id uuid references public.files (id) on delete set null,
  file_sha256 text not null constraint document_deliveries_sha256 check (file_sha256 ~ '^[0-9a-f]{64}$'),
  recipient_email text not null constraint document_deliveries_email
    check (recipient_email = lower(btrim(recipient_email)) and position('@' in recipient_email) > 1 and char_length(recipient_email) <= 254),
  channel text not null constraint document_deliveries_channel check (channel in ('email', 'portal')),
  status text not null default 'queued' constraint document_deliveries_status check (status in ('queued', 'sent', 'failed')),
  attempts integer not null default 0 constraint document_deliveries_attempts check (attempts >= 0),
  last_error text constraint document_deliveries_last_error check (last_error is null or char_length(last_error) <= 500),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index document_deliveries_document_idx on public.document_deliveries (document_kind, document_id);

-- A request's signer, document and fingerprint never change; its status only moves forward from pending, and the
-- signer is bound once. A signature never changes (its user_id may go to null when that login is deleted).
create function public.refuse_signing_request_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (to_jsonb(new) - array['status', 'user_id', 'opened_at', 'voided_at', 'void_reason'])
     is distinct from (to_jsonb(old) - array['status', 'user_id', 'opened_at', 'voided_at', 'void_reason']) then
    raise exception 'A signing request''s document and signer can''t be changed' using errcode = '42501';
  end if;
  if old.status <> 'pending' and new.status is distinct from old.status then
    raise exception 'A signed or voided request can''t change' using errcode = '42501';
  end if;
  if old.user_id is not null and new.user_id is not null and new.user_id <> old.user_id then
    raise exception 'A signing request belongs to one person' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.refuse_signing_request_change() from public, anon, authenticated;
create trigger refuse_signing_request_change before update on public.signing_requests
  for each row execute function public.refuse_signing_request_change();

create function public.refuse_signature_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.user_id is not null and new.user_id is null and to_jsonb(new) - 'user_id' = to_jsonb(old) - 'user_id' then
    return new;
  end if;
  raise exception 'A signature can''t be changed' using errcode = '42501';
end;
$$;
revoke execute on function public.refuse_signature_change() from public, anon, authenticated;
create trigger refuse_signature_change before update on public.signatures
  for each row execute function public.refuse_signature_change();

alter table public.signing_requests enable row level security;
alter table public.signing_requests force row level security;
alter table public.signatures enable row level security;
alter table public.signatures force row level security;
alter table public.document_deliveries enable row level security;
alter table public.document_deliveries force row level security;
revoke all on public.signing_requests, public.signatures, public.document_deliveries from anon, authenticated;
grant select on public.signing_requests, public.signatures, public.document_deliveries to authenticated;
create policy signing_requests_select on public.signing_requests for select to authenticated using ((select public.is_org_staff()));
create policy signatures_select on public.signatures for select to authenticated using ((select public.is_org_staff()));
create policy document_deliveries_select on public.document_deliveries for select to authenticated using ((select public.is_org_staff()));

-- Audit: everything but the link (an address that lets someone ask for a sign-in link) and the drawing (its size;
-- the executed PDF keeps it).
insert into public.audit_field_policy (table_name, columns, key_columns) values
  ('signing_requests', array['id', 'document_kind', 'document_id', 'document_sha256', 'document_file_id', 'signer_order',
    'signer_role', 'signer_name', 'signer_email', 'user_id', 'initials_required', 'status', 'opened_at', 'voided_at',
    'void_reason', 'created_by', 'created_at'], array['id']),
  ('signatures', array['request_id', 'user_id', 'typed_name', 'method', 'initials', 'agreed_at', 'ip', 'user_agent',
    'document_sha256', 'signed_at'], array['request_id']),
  ('document_deliveries', array['id', 'document_kind', 'document_id', 'file_id', 'file_sha256', 'recipient_email', 'channel',
    'status', 'attempts', 'last_error', 'created_at', 'updated_at'], array['id']);
create trigger audit_capture after insert or update or delete on public.signing_requests
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.signatures
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.document_deliveries
  for each row execute function audit.capture();

-- What happens to a document when one of its requests is opened or signed, or its last request is signed: each kind
-- answers for itself (contracts: Task 6). Internal.
create function public.signing_document_event(p_kind text, p_document uuid, p_event text, p_request uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  return;
end;
$$;
revoke execute on function public.signing_document_event(text, uuid, text, uuid) from public, anon, authenticated;

-- Opens a document's requests: one per homeowner signer ([{"name", "email"}], 1–4, distinct emails), then one for an
-- owner. Returns them with their link keys. Internal: the document's own functions call it after their checks.
create function public.open_signing_requests(
  p_kind text, p_document uuid, p_sha256 text, p_file uuid, p_signers jsonb, p_initials text[]
) returns setof public.signing_requests
language plpgsql security definer
set search_path = ''
as $$
declare
  v jsonb;
  v_email text;
  v_name text;
  v_emails text[] := '{}';
begin
  if jsonb_typeof(p_signers) <> 'array' or jsonb_array_length(p_signers) not between 1 and 4 then
    raise exception 'Name one to four homeowners who sign' using errcode = '22023';
  end if;
  for v in select value from jsonb_array_elements(p_signers) loop
    v_name := public.trim_whitespace(v ->> 'name');
    v_email := lower(btrim(v ->> 'email'));
    if char_length(coalesce(v_name, '')) not between 1 and 120 or v_email is null or position('@' in v_email) < 2 then
      raise exception 'Each homeowner who signs needs a name and an email' using errcode = '22023';
    end if;
    if v_email = any (v_emails) then
      raise exception 'Each homeowner who signs needs their own email' using errcode = '22023';
    end if;
    v_emails := v_emails || v_email;
    return query insert into public.signing_requests
      (document_kind, document_id, document_sha256, document_file_id, signer_order, signer_role, signer_name, signer_email, link_key, initials_required)
      values (p_kind, p_document, p_sha256, p_file, 1, 'homeowner', v_name, v_email,
        replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), coalesce(p_initials, '{}'))
      returning *;
  end loop;
  return query insert into public.signing_requests
    (document_kind, document_id, document_sha256, document_file_id, signer_order, signer_role, initials_required)
    values (p_kind, p_document, p_sha256, p_file, 2, 'owner', '{}')
    returning *;
end;
$$;
revoke execute on function public.open_signing_requests(text, uuid, text, uuid, jsonb, text[]) from public, anon, authenticated;

-- Voids every pending request of a document (revised, withdrawn or cancelled). Internal.
create function public.void_signing_requests(p_kind text, p_document uuid, p_reason text) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.signing_requests set status = 'voided', voided_at = clock_timestamp(), void_reason = left(p_reason, 500)
    where document_kind = p_kind and document_id = p_document and status = 'pending';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.void_signing_requests(text, uuid, text) from public, anon, authenticated;

-- A homeowner opens their link: the signed-in email must be the signer's. Makes the homeowner profile if needed,
-- binds the request and grants the document's PDF. A voided request answers its status and grants nothing.
create function public.redeem_signing_link(p_key text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v public.signing_requests;
  v_email text;
  v_profile public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to open this document' using errcode = '42501';
  end if;
  select * into v from public.signing_requests where link_key = p_key for update;
  if not found then
    raise exception 'This link is no longer valid.' using errcode = '22023';
  end if;
  select lower(email) into v_email from auth.users where id = v_uid;
  if v_email is distinct from v.signer_email then
    raise exception 'This link is for someone else.' using errcode = '42501';
  end if;
  if v.status <> 'voided' then
    select * into v_profile from public.profiles where id = v_uid for update;
    if not found then
      insert into public.profiles (id, role, display_name, created_by) values (v_uid, 'homeowner', v.signer_name, v.created_by);
      insert into public.profile_contacts (profile_id, email) values (v_uid, v.signer_email);
    elsif v_profile.status <> 'active' then
      raise exception 'This account is disabled' using errcode = '42501';
    elsif v_profile.role <> 'homeowner' then
      raise exception 'This email belongs to another kind of account.' using errcode = '22023';
    end if;
    if v.user_id is null then
      update public.signing_requests set user_id = v_uid where id = v.id;
    end if;
    if v.document_file_id is not null then
      insert into public.file_grants (file_id, user_id)
        select v.document_file_id, v_uid
        where not exists (select 1 from public.file_grants g where g.file_id = v.document_file_id and g.user_id = v_uid);
    end if;
  end if;
  return jsonb_build_object('kind', v.document_kind, 'document', v.document_id, 'request', v.id, 'status', v.status);
end;
$$;
revoke execute on function public.redeem_signing_link(text) from public, anon;
grant execute on function public.redeem_signing_link(text) to authenticated;

-- The signer opened their document: recorded the first time (true), and the document's kind is told.
create function public.record_signing_open(p_request uuid) returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.signing_requests;
begin
  select * into v from public.signing_requests where id = p_request for update;
  if not found or v.user_id is distinct from auth.uid() then
    raise exception 'This document isn''t yours to open' using errcode = '42501';
  end if;
  if v.opened_at is not null or v.status <> 'pending' then
    return false;
  end if;
  update public.signing_requests set opened_at = clock_timestamp() where id = p_request;
  perform public.signing_document_event(v.document_kind, v.document_id, 'opened', v.id);
  return true;
end;
$$;
revoke execute on function public.record_signing_open(uuid) from public, anon;
grant execute on function public.record_signing_open(uuid) to authenticated;

-- Signs a request. Answers {ok, reason, last}: ok false with reason 'voided' (revised, withdrawn or cancelled),
-- 'not_your_turn' (an owner before every homeowner) or 'changed' (the fingerprint shown isn't the document's); a
-- repeat returns as the first did. last is true when no request of the document is left to sign. A homeowner signs
-- only their own redeemed request; only an active owner signs the owner's.
create function public.sign_document(
  p_request uuid, p_sha256 text, p_typed_name text, p_method text, p_drawing text default null,
  p_initials jsonb default '{}'::jsonb, p_ip text default null, p_user_agent text default null
) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.signing_requests;
  v_name text := public.trim_whitespace(p_typed_name);
  v_initials jsonb := '{}'::jsonb;
  v_key text;
  v_value text;
  v_last boolean;
begin
  select * into v from public.signing_requests where id = p_request for update;
  if not found then
    raise exception 'This document isn''t yours to sign' using errcode = '42501';
  end if;
  if v.signer_role = 'homeowner' then
    if v.user_id is distinct from auth.uid() then
      raise exception 'This document isn''t yours to sign' using errcode = '42501';
    end if;
  elsif (select public.app_role()) is distinct from 'owner' then
    raise exception 'Only an owner countersigns' using errcode = '42501';
  end if;

  if v.status = 'signed' then
    return jsonb_build_object('ok', true, 'reason', null, 'last', not exists (
      select 1 from public.signing_requests r where r.document_kind = v.document_kind and r.document_id = v.document_id and r.status = 'pending'));
  end if;
  if v.status = 'voided' then
    return jsonb_build_object('ok', false, 'reason', 'voided', 'last', false);
  end if;
  if v.signer_order = 2 and exists (
    select 1 from public.signing_requests r
    where r.document_kind = v.document_kind and r.document_id = v.document_id and r.signer_order = 1 and r.status <> 'signed'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'not_your_turn', 'last', false);
  end if;
  if p_sha256 is distinct from v.document_sha256 then
    return jsonb_build_object('ok', false, 'reason', 'changed', 'last', false);
  end if;

  if char_length(coalesce(v_name, '')) not between 1 and 120 then
    raise exception 'Type your full name' using errcode = '22023';
  end if;
  if p_method not in ('typed', 'drawn') or (p_method = 'drawn') <> (p_drawing is not null) then
    raise exception 'Sign by typing your name or by drawing' using errcode = '22023';
  end if;
  if p_drawing is not null and (char_length(p_drawing) not between 1 and 20000 or p_drawing !~ '^[MmLlCcQqZz0-9 .,-]+$') then
    raise exception 'Draw your signature again' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_initials, '{}'::jsonb)) <> 'object' then
    raise exception 'Initial every marked section' using errcode = '22023';
  end if;
  foreach v_key in array v.initials_required loop
    v_value := upper(btrim(p_initials ->> v_key));
    if v_value is null or v_value !~ '^[A-Z]{1,4}$' then
      raise exception 'Initial every marked section' using errcode = '22023';
    end if;
    v_initials := v_initials || jsonb_build_object(v_key, jsonb_build_object('initials', v_value, 'at', clock_timestamp()));
  end loop;

  insert into public.signatures (request_id, user_id, typed_name, method, drawing, initials, agreed_at, ip, user_agent, document_sha256)
    values (v.id, auth.uid(), v_name, p_method, p_drawing, v_initials, clock_timestamp(),
      left(nullif(btrim(p_ip), ''), 100), left(nullif(btrim(p_user_agent), ''), 500), v.document_sha256);
  update public.signing_requests set status = 'signed', user_id = coalesce(user_id, auth.uid()) where id = v.id;

  v_last := not exists (
    select 1 from public.signing_requests r where r.document_kind = v.document_kind and r.document_id = v.document_id and r.status = 'pending');
  perform public.signing_document_event(v.document_kind, v.document_id, 'signed', v.id);
  if v_last then
    perform public.signing_document_event(v.document_kind, v.document_id, 'completed', v.id);
  end if;
  return jsonb_build_object('ok', true, 'reason', null, 'last', v_last);
end;
$$;
revoke execute on function public.sign_document(uuid, text, text, text, text, jsonb, text, text) from public, anon;
grant execute on function public.sign_document(uuid, text, text, text, text, jsonb, text, text) to authenticated;

-- ═════════════════════════ Part 2 (Task 6): contracts ═════════════════════════
-- One contract per job won from a lead. Owner or office keep a draft (schedule, dates, signers, insurance, trade
-- partners), then Send freezes a revision: the scope and price the proposal's way, the payment schedule, the parties
-- and the template's sections, with its PDF's SHA-256, and opens the signing requests. Revise sends revision N+1 and
-- voids every request still open on the older one; Withdraw voids them; after execution only an owner can Cancel.
-- Owner and office read the tables; every write goes through a function here; revisions and their payment rows never
-- change (only the sent and executed PDFs are recorded on them, each once).

alter table public.outbound_operations drop constraint outbound_operations_template_check;
alter table public.outbound_operations
  add constraint outbound_operations_template_check
  check (template in ('invitation', 'notification', 'visit_confirmation', 'visit_reminder', 'proposal_nudge', 'proposal',
    'contract_signing', 'contract_executed'));

-- ───────────────────────── 2 · Tables ─────────────────────────
create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null unique references public.jobs (id) on delete restrict,
  status text not null default 'draft'
    constraint contracts_status check (status in ('draft', 'sent', 'signed', 'executed', 'withdrawn', 'cancelled')),
  current_revision_id uuid,
  -- The form's values, checked whole on Send: {source, schedule, start_on, finish_on, signers, include_insurance,
  -- trade_partner_ids}. source is null (the accepted proposal) or {version, picks, by, at} (agreed in person).
  draft jsonb not null default '{}'::jsonb constraint contracts_draft check (jsonb_typeof(draft) = 'object'),
  draft_saved_by uuid references auth.users (id) on delete set null,
  draft_saved_at timestamptz,
  email_held_at timestamptz,
  email_queued_at timestamptz,
  withdrawn_reason text constraint contracts_withdrawn_reason check (withdrawn_reason is null or char_length(withdrawn_reason) between 1 and 500),
  withdrawn_by uuid references auth.users (id) on delete set null,
  withdrawn_at timestamptz,
  executed_at timestamptz,
  cancel_agreed_by text constraint contracts_cancel_agreed_by check (cancel_agreed_by is null or char_length(cancel_agreed_by) between 1 and 200),
  cancel_reason text constraint contracts_cancel_reason check (cancel_reason is null or char_length(cancel_reason) between 1 and 500),
  cancel_settlement text constraint contracts_cancel_settlement check (cancel_settlement is null or char_length(cancel_settlement) between 1 and 2000),
  cancelled_by uuid references auth.users (id) on delete set null,
  cancelled_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);

create table public.contract_revisions (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.contracts (id) on delete cascade,
  number integer not null constraint contract_revisions_number check (number >= 1),
  -- preparing: frozen, its PDF being made; sent: requests open (or voided by a later revision or Withdraw).
  status text not null default 'preparing' constraint contract_revisions_status check (status in ('preparing', 'sent')),
  source_kind text not null constraint contract_revisions_source_kind check (source_kind in ('proposal', 'in_person')),
  proposal_id uuid references public.proposals (id) on delete restrict,
  version_id uuid not null references public.estimate_versions (id) on delete restrict,
  in_person_by uuid references auth.users (id) on delete set null,
  in_person_at timestamptz,
  picks jsonb not null constraint contract_revisions_picks check (jsonb_typeof(picks) = 'object'),
  section_prices jsonb not null constraint contract_revisions_section_prices check (jsonb_typeof(section_prices) = 'object'),
  total_cents bigint not null constraint contract_revisions_total check (total_cents >= 0),
  price_view text not null constraint contract_revisions_price_view check (price_view in ('option_totals', 'line_items')),
  start_on date,
  finish_on date,
  include_insurance boolean not null,
  -- [{"name", "email"}], the homeowners who sign, in the order named.
  signers jsonb not null constraint contract_revisions_signers check (jsonb_typeof(signers) = 'array'),
  template_version_id uuid not null references public.contract_template_versions (id) on delete restrict,
  -- What the signer is shown, frozen (contract_for_signer adds the revision number, sent time and fingerprint).
  document jsonb not null constraint contract_revisions_document check (jsonb_typeof(document) = 'object'),
  sent_by uuid default auth.uid() references auth.users (id) on delete set null,
  sent_at timestamptz,
  sent_pdf_file_id uuid references public.files (id) on delete restrict,
  sent_sha256 text constraint contract_revisions_sent_sha256 check (sent_sha256 is null or sent_sha256 ~ '^[0-9a-f]{64}$'),
  executed_pdf_file_id uuid references public.files (id) on delete restrict,
  executed_sha256 text constraint contract_revisions_executed_sha256 check (executed_sha256 is null or executed_sha256 ~ '^[0-9a-f]{64}$'),
  executed_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  constraint contract_revisions_number_unique unique (contract_id, number),
  constraint contract_revisions_source check (
    (source_kind = 'proposal' and proposal_id is not null and in_person_at is null)
    or (source_kind = 'in_person' and proposal_id is null and in_person_at is not null)),
  constraint contract_revisions_sent check ((status = 'sent') = (sent_pdf_file_id is not null and sent_sha256 is not null and sent_at is not null)),
  constraint contract_revisions_executed check ((executed_pdf_file_id is null) = (executed_sha256 is null) and (executed_sha256 is null) = (executed_at is null)),
  constraint contract_revisions_dates check (start_on is null or finish_on is null or finish_on >= start_on)
);
create index contract_revisions_contract_idx on public.contract_revisions (contract_id);
alter table public.contracts add constraint contracts_current_revision_fk
  foreign key (current_revision_id) references public.contract_revisions (id) on delete set null;

create table public.contract_payment_items (
  revision_id uuid not null references public.contract_revisions (id) on delete cascade,
  sort smallint not null constraint contract_payment_items_sort check (sort between 0 and 19),
  name text not null constraint contract_payment_items_name check (char_length(name) between 1 and 120),
  amount_cents bigint not null constraint contract_payment_items_amount check (amount_cents > 0),
  due_kind text not null constraint contract_payment_items_due_kind check (due_kind in ('on_signing', 'on_date', 'at_stage')),
  due_on date,
  stage text constraint contract_payment_items_stage check (stage is null or char_length(stage) between 1 and 120),
  primary key (revision_id, sort),
  constraint contract_payment_items_due check (
    (due_kind = 'on_signing' and due_on is null and stage is null)
    or (due_kind = 'on_date' and due_on is not null and stage is null)
    or (due_kind = 'at_stage' and due_on is null and stage is not null))
);

-- A revision is frozen. Allowed: preparing → sent with its PDF, fingerprint and time (once); the executed PDF,
-- fingerprint and time (once); a person's login being deleted (their id goes to null). Deletes are left to the
-- functions (a preparing revision is discarded) and the secret key (test cleanup).
create function public.refuse_contract_revision_change() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_moved text[] := '{}';
  v_key text;
begin
  for v_key in select k from jsonb_object_keys(v_new) k loop
    if v_new -> v_key is distinct from v_old -> v_key then
      v_moved := v_moved || v_key;
    end if;
  end loop;
  if cardinality(v_moved) = 0 then
    return new;
  end if;
  if v_moved <@ array['sent_by', 'in_person_by'] and (new.sent_by is null or not ('sent_by' = any (v_moved)))
     and (new.in_person_by is null or not ('in_person_by' = any (v_moved))) then
    return new;
  end if;
  if v_moved <@ array['status', 'sent_pdf_file_id', 'sent_sha256', 'sent_at']
     and old.status = 'preparing' and new.status = 'sent' then
    return new;
  end if;
  if v_moved <@ array['executed_pdf_file_id', 'executed_sha256', 'executed_at']
     and old.executed_pdf_file_id is null and old.status = 'sent' then
    return new;
  end if;
  raise exception 'A sent contract revision can''t be changed' using errcode = '42501';
end;
$$;
revoke execute on function public.refuse_contract_revision_change() from public, anon, authenticated;
create trigger refuse_contract_revision_change before update on public.contract_revisions
  for each row execute function public.refuse_contract_revision_change();

create function public.refuse_contract_payment_item_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'A contract''s payment schedule can''t be changed after Send' using errcode = '42501';
end;
$$;
revoke execute on function public.refuse_contract_payment_item_change() from public, anon, authenticated;
create trigger refuse_contract_payment_item_change before update on public.contract_payment_items
  for each row execute function public.refuse_contract_payment_item_change();

alter table public.contracts enable row level security;
alter table public.contracts force row level security;
alter table public.contract_revisions enable row level security;
alter table public.contract_revisions force row level security;
alter table public.contract_payment_items enable row level security;
alter table public.contract_payment_items force row level security;
revoke all on public.contracts, public.contract_revisions, public.contract_payment_items from anon, authenticated;
grant select on public.contracts, public.contract_revisions, public.contract_payment_items to authenticated;
-- The server key keeps delete (test cleanup); revisions and their rows are written only by the functions here.
revoke insert, update, truncate on public.contract_revisions, public.contract_payment_items from service_role;
create policy contracts_select on public.contracts for select to authenticated using ((select public.is_org_staff()));
create policy contract_revisions_select on public.contract_revisions for select to authenticated using ((select public.is_org_staff()));
create policy contract_payment_items_select on public.contract_payment_items for select to authenticated using ((select public.is_org_staff()));

insert into public.audit_field_policy (table_name, columns, key_columns) values
  ('contracts', array['id', 'job_id', 'status', 'current_revision_id', 'draft', 'draft_saved_by', 'draft_saved_at',
    'email_held_at', 'email_queued_at', 'withdrawn_reason', 'withdrawn_by', 'withdrawn_at', 'executed_at',
    'cancel_agreed_by', 'cancel_reason', 'cancel_settlement', 'cancelled_by', 'cancelled_at', 'created_by', 'created_at'], array['id']),
  ('contract_revisions', array['id', 'contract_id', 'number', 'status', 'source_kind', 'proposal_id', 'version_id',
    'in_person_by', 'in_person_at', 'picks', 'section_prices', 'total_cents', 'price_view', 'start_on', 'finish_on',
    'include_insurance', 'signers', 'template_version_id', 'document', 'sent_by', 'sent_at', 'sent_pdf_file_id',
    'sent_sha256', 'executed_pdf_file_id', 'executed_sha256', 'executed_at', 'created_at'], array['id']),
  ('contract_payment_items', array['revision_id', 'sort', 'name', 'amount_cents', 'due_kind', 'due_on', 'stage'],
    array['revision_id', 'sort']);
create trigger audit_capture after insert or update or delete on public.contracts
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.contract_revisions
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.contract_payment_items
  for each row execute function audit.capture();

-- ───────────────────────── 3 · Helpers (internal) ─────────────────────────
-- Raises a notification for every active owner (and office, when asked) but the person acting. Unlike
-- notify_org_staff it also runs with no one signed in: the executed contract is stored by the server key.
create function public.notify_contract_staff(
  p_kind text, p_title text, p_job uuid, p_contract uuid, p_with_office boolean
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_recipient uuid;
begin
  for v_recipient in
    select p.id from public.profiles p
    where p.status = 'active' and (p.role = 'owner' or (p_with_office and p.role = 'office'))
      and p.id is distinct from auth.uid()
  loop
    perform public.notify(v_recipient, p_kind, p_title, null, '/office/jobs/' || p_job, 'contract', p_contract);
  end loop;
end;
$$;
revoke execute on function public.notify_contract_staff(text, text, uuid, uuid, boolean) from public, anon, authenticated;

-- Locks a contract after its job, so every contract function takes the two locks in the same order.
create function public.lock_contract(p_contract uuid) returns public.contracts
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.contracts;
begin
  select * into v from public.contracts where id = p_contract;
  if not found then
    raise exception 'Contract not found' using errcode = 'P0002';
  end if;
  perform 1 from public.jobs where id = v.job_id for update;
  select * into v from public.contracts where id = p_contract for update;
  return v;
end;
$$;
revoke execute on function public.lock_contract(uuid) from public, anon, authenticated;

-- Queues one contract_signing email per homeowner request still pending on the current revision. The payload holds
-- the link key, never a link: deliverDue builds the address from PUBLIC_ORIGIN.
create function public.queue_contract_signing_emails(p_contract uuid) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.outbound_operations (operation_key, channel, recipient, template, payload)
    select 'contract:' || r.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint, 'email',
      r.signer_email, 'contract_signing', jsonb_build_object(
        'key', r.link_key,
        'companyName', coalesce(nullif(btrim(c.dba), ''), c.legal_name),
        'signerName', r.signer_name,
        'title', v.document ->> 'title',
        'revision', v.number)
    from public.contracts k
    join public.contract_revisions v on v.id = k.current_revision_id
    join public.signing_requests r on r.document_kind = 'contract' and r.document_id = v.id
    cross join public.company_settings c
    where k.id = p_contract and c.id and r.signer_role = 'homeowner' and r.status = 'pending';
  get diagnostics v_count = row_count;
  update public.contracts set email_held_at = null, email_queued_at = clock_timestamp() where id = p_contract;
  return v_count;
end;
$$;
revoke execute on function public.queue_contract_signing_emails(uuid) from public, anon, authenticated;

-- Queues the executed copy by email for each delivery not yet sent. The payload names the delivery (the file and its
-- fingerprint are read from it at send time) and the portal path.
create function public.queue_contract_executed_emails(p_contract uuid) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.outbound_operations (operation_key, channel, recipient, template, payload)
    select 'contract_executed:' || d.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint, 'email',
      d.recipient_email, 'contract_executed', jsonb_build_object(
        'delivery', d.id,
        'companyName', coalesce(nullif(btrim(c.dba), ''), c.legal_name),
        'title', v.document ->> 'title',
        'path', '/portal/contracts')
    from public.contracts k
    join public.contract_revisions v on v.id = k.current_revision_id
    join public.document_deliveries d on d.document_kind = 'contract' and d.document_id = v.id
    cross join public.company_settings c
    where k.id = p_contract and c.id and d.channel = 'email' and d.status <> 'sent';
  get diagnostics v_count = row_count;
  update public.contracts set email_held_at = null, email_queued_at = clock_timestamp() where id = p_contract;
  return v_count;
end;
$$;
revoke execute on function public.queue_contract_executed_emails(uuid) from public, anon, authenticated;

-- ───────────────────────── 4 · Draft and Send ─────────────────────────
-- Saves the form (owner or office). Makes the contract on the first save; refused for a job not won from a lead and
-- for a contract that is signed, executed or cancelled. Only the shape is checked here; Send checks everything. An
-- in-person source is stamped with who saved it and when (kept while it stays the same).
create function public.save_contract_draft(p_job uuid, p_draft jsonb) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_job public.jobs;
  v public.contracts;
  v_source jsonb;
  v_draft jsonb;
begin
  perform public.require_estimate_staff();
  select * into v_job from public.jobs where id = p_job for update;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_job.lead_id is null then
    raise exception 'Contracts are made for jobs won from a lead.' using errcode = '22023';
  end if;
  if p_draft is null or jsonb_typeof(p_draft) <> 'object'
     or jsonb_typeof(coalesce(p_draft -> 'source', 'null'::jsonb)) not in ('null', 'object')
     or jsonb_typeof(coalesce(p_draft -> 'schedule', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_draft -> 'signers', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_draft -> 'trade_partner_ids', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_draft -> 'include_insurance', 'false'::jsonb)) <> 'boolean'
     or jsonb_array_length(coalesce(p_draft -> 'schedule', '[]'::jsonb)) > 20
     or jsonb_array_length(coalesce(p_draft -> 'signers', '[]'::jsonb)) > 4
     or pg_column_size(p_draft) > 200000 then
    raise exception 'The contract form isn''t complete.' using errcode = '22023';
  end if;
  select * into v from public.contracts where job_id = p_job for update;
  if found and v.status in ('signed', 'executed', 'cancelled') then
    raise exception 'This contract can''t be changed now.' using errcode = '22023';
  end if;

  v_source := nullif(p_draft -> 'source', 'null'::jsonb);
  if v_source is not null then
    v_source := jsonb_build_object('version', v_source -> 'version', 'picks', coalesce(v_source -> 'picks', '{}'::jsonb));
    if v.id is not null and v.draft -> 'source' ? 'by'
       and (v.draft -> 'source') - 'by' - 'at' = v_source then
      v_source := v.draft -> 'source';
    else
      v_source := v_source || jsonb_build_object('by', auth.uid(), 'at', clock_timestamp());
    end if;
  end if;
  v_draft := jsonb_build_object(
    'source', coalesce(v_source, 'null'::jsonb),
    'schedule', coalesce(p_draft -> 'schedule', '[]'::jsonb),
    'start_on', coalesce(p_draft -> 'start_on', 'null'::jsonb),
    'finish_on', coalesce(p_draft -> 'finish_on', 'null'::jsonb),
    'signers', coalesce(p_draft -> 'signers', '[]'::jsonb),
    'include_insurance', coalesce(p_draft -> 'include_insurance', 'false'::jsonb),
    'trade_partner_ids', coalesce(p_draft -> 'trade_partner_ids', '[]'::jsonb));

  if v.id is null then
    insert into public.contracts (job_id, draft, draft_saved_by, draft_saved_at)
      values (p_job, v_draft, auth.uid(), clock_timestamp())
      returning * into v;
  else
    update public.contracts set draft = v_draft, draft_saved_by = auth.uid(), draft_saved_at = clock_timestamp()
      where id = v.id;
  end if;
  return v.id;
end;
$$;
revoke execute on function public.save_contract_draft(uuid, jsonb) from public, anon;
grant execute on function public.save_contract_draft(uuid, jsonb) to authenticated;

-- Reads a draft date: null, or a real date written YYYY-MM-DD.
create function public.contract_draft_date(p jsonb, p_label text) returns date
language plpgsql immutable
set search_path = ''
as $$
begin
  if p is null or jsonb_typeof(p) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p) <> 'string' or (p #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception '% isn''t a date.', p_label using errcode = '22023';
  end if;
  begin
    return (p #>> '{}')::date;
  exception when others then
    raise exception '% isn''t a date.', p_label using errcode = '22023';
  end;
end;
$$;
revoke execute on function public.contract_draft_date(jsonb, text) from public, anon, authenticated;

-- Checks the draft whole and freezes the next revision (preparing). The caller then makes the PDF and calls
-- finish_contract_send, or discard_contract_revision if that fails. Returns the revision.
create function public.prepare_contract(p_contract uuid) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.contracts;
  v_job public.jobs;
  v_lead public.leads;
  v_settings public.company_settings;
  v_proposal public.proposals;
  v_acceptance public.proposal_acceptances;
  v_version public.estimate_versions;
  v_template public.contract_template_versions;
  v_source jsonb;
  v_pick jsonb;
  v_kind text;
  v_price_view text;
  v_warranty text;
  v_payment_terms text;
  v_identifiers jsonb;
  v_in_person_by uuid;
  v_in_person_at timestamptz;
  v_total bigint;
  v_row jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_sum bigint := 0;
  v_name text;
  v_amount bigint;
  v_due_kind text;
  v_due_on date;
  v_stage text;
  v_start date;
  v_finish date;
  v_signer jsonb;
  v_signers jsonb := '[]'::jsonb;
  v_email text;
  v_emails text[] := '{}';
  v_include_insurance boolean;
  v_partner_ids uuid[] := '{}';
  v_partners jsonb;
  v_sections jsonb;
  v_number integer;
  v_revision uuid;
  v_text text;
begin
  perform public.require_estimate_staff();
  v := public.lock_contract(p_contract);
  if v.status in ('signed', 'executed', 'cancelled') then
    raise exception 'This contract can''t be changed now.' using errcode = '22023';
  end if;
  select * into v_job from public.jobs where id = v.job_id;
  select * into v_lead from public.leads where id = v_job.lead_id;
  select * into v_settings from public.company_settings where id;

  -- A revision left preparing by a Send that never finished is dropped (it has no requests and no PDF).
  update public.contracts set current_revision_id = null
    where id = v.id and current_revision_id in (select id from public.contract_revisions where contract_id = v.id and status = 'preparing');
  delete from public.contract_revisions where contract_id = v.id and status = 'preparing';

  -- The price: the accepted proposal, else a saved version with an option per choice section agreed in person.
  select * into v_proposal from public.proposals where lead_id = v_lead.id and status = 'accepted';
  v_source := nullif(v.draft -> 'source', 'null'::jsonb);
  if v_proposal.id is not null then
    if v_source is not null then
      raise exception 'This job''s price comes from its accepted proposal.' using errcode = '22023';
    end if;
    select * into v_acceptance from public.proposal_acceptances where proposal_id = v_proposal.id;
    select * into v_version from public.estimate_versions where id = v_proposal.version_id;
    v_kind := 'proposal';
    v_pick := jsonb_build_object('picks', v_acceptance.picks, 'prices', v_acceptance.section_prices, 'total', v_acceptance.total_cents);
    v_price_view := v_proposal.price_view;
    v_warranty := v_proposal.warranty_terms;
    v_payment_terms := v_proposal.payment_terms;
    v_identifiers := v_proposal.identifiers;
  else
    if v_source is null then
      raise exception 'Pick the estimate version and options agreed.' using errcode = '22023';
    end if;
    select ev.* into v_version from public.estimate_versions ev join public.estimates e on e.id = ev.estimate_id
      where ev.id::text = v_source ->> 'version' and e.lead_id = v_lead.id;
    if not found then
      raise exception 'That estimate version isn''t this job''s.' using errcode = '22023';
    end if;
    v_pick := public.proposal_pick_total(v_version.id, v_source -> 'picks');
    v_kind := 'in_person';
    v_price_view := 'option_totals';
    v_in_person_by := (v_source ->> 'by')::uuid;
    v_in_person_at := (v_source ->> 'at')::timestamptz;
    v_warranty := public.proposal_text(v_settings.warranty_terms);
    v_payment_terms := public.proposal_text(v_settings.payment_terms);
    v_identifiers := coalesce((select jsonb_agg(jsonb_build_object('label', i.label, 'value', i.value) order by i.sort_order, i.label)
      from public.company_identifiers i where i.show_on_documents), '[]'::jsonb);
  end if;
  v_total := (v_pick ->> 'total')::bigint;

  -- The payment schedule: 1–20 rows that add up to the total to the cent.
  if jsonb_array_length(coalesce(v.draft -> 'schedule', '[]'::jsonb)) not between 1 and 20 then
    raise exception 'Add the payment schedule (1 to 20 payments).' using errcode = '22023';
  end if;
  for v_row in select value from jsonb_array_elements(v.draft -> 'schedule') loop
    if jsonb_typeof(v_row) <> 'object' then
      raise exception 'Each payment needs a name, an amount and when it is due.' using errcode = '22023';
    end if;
    v_name := public.trim_whitespace(v_row ->> 'name');
    if char_length(coalesce(v_name, '')) not between 1 and 120 then
      raise exception 'Each payment needs a name (up to 120 characters).' using errcode = '22023';
    end if;
    if jsonb_typeof(v_row -> 'amount_cents') <> 'number' or (v_row ->> 'amount_cents') !~ '^\d{1,15}$'
       or (v_row ->> 'amount_cents')::bigint < 1 then
      raise exception 'Each payment needs an amount above $0.00.' using errcode = '22023';
    end if;
    v_amount := (v_row ->> 'amount_cents')::bigint;
    v_due_kind := v_row ->> 'due_kind';
    v_due_on := null;
    v_stage := null;
    if v_due_kind = 'on_date' then
      v_due_on := public.contract_draft_date(v_row -> 'due_on', 'A payment''s due date');
      if v_due_on is null then
        raise exception 'Give the date "%" is due.', v_name using errcode = '22023';
      end if;
    elsif v_due_kind = 'at_stage' then
      v_stage := public.trim_whitespace(v_row ->> 'stage');
      if char_length(coalesce(v_stage, '')) not between 1 and 120 then
        raise exception 'Describe the stage when "%" is due (up to 120 characters).', v_name using errcode = '22023';
      end if;
    elsif v_due_kind is distinct from 'on_signing' then
      raise exception 'Say when "%" is due.', v_name using errcode = '22023';
    end if;
    v_sum := v_sum + v_amount;
    v_rows := v_rows || jsonb_build_object('name', v_name, 'amount_cents', v_amount, 'due_kind', v_due_kind,
      'due_on', v_due_on::text, 'stage', v_stage);
  end loop;
  if v_sum <> v_total then
    raise exception '% to schedule.',
      case when v_sum < v_total then to_char((v_total - v_sum) / 100.0, 'FM$999,999,999,990.00') || ' left'
           else to_char((v_sum - v_total) / 100.0, 'FM$999,999,999,990.00') || ' over the total' end
      using errcode = '22023';
  end if;

  v_start := public.contract_draft_date(v.draft -> 'start_on', 'The start date');
  v_finish := public.contract_draft_date(v.draft -> 'finish_on', 'The finish date');
  if v_start is not null and v_finish is not null and v_finish < v_start then
    raise exception 'The finish date is before the start.' using errcode = '22023';
  end if;

  -- The homeowners who sign: 1–4, each with a name and their own email, none a staff or trade partner login.
  if jsonb_array_length(coalesce(v.draft -> 'signers', '[]'::jsonb)) not between 1 and 4 then
    raise exception 'Name one to four homeowners who sign.' using errcode = '22023';
  end if;
  for v_signer in select value from jsonb_array_elements(v.draft -> 'signers') loop
    v_name := public.trim_whitespace(v_signer ->> 'name');
    v_email := lower(btrim(v_signer ->> 'email'));
    if char_length(coalesce(v_name, '')) not between 1 and 120 or v_email is null
       or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
      raise exception 'Each homeowner who signs needs a name and an email.' using errcode = '22023';
    end if;
    if v_email = any (v_emails) then
      raise exception 'Each homeowner who signs needs their own email.' using errcode = '22023';
    end if;
    if exists (select 1 from auth.users u join public.profiles p on p.id = u.id
               where lower(u.email) = v_email and p.role <> 'homeowner') then
      raise exception 'That email belongs to a staff or trade partner login.' using errcode = '22023';
    end if;
    v_emails := v_emails || v_email;
    v_signers := v_signers || jsonb_build_object('name', v_name, 'email', v_email);
  end loop;

  v_include_insurance := coalesce((v.draft ->> 'include_insurance')::boolean, false);
  if v_include_insurance and (public.proposal_text(v_settings.insurer_name) is null
      or public.proposal_text(v_settings.insurer_policy_number) is null) then
    raise exception 'Add the insurer and policy number in Settings first.' using errcode = '22023';
  end if;

  -- Trade partners named: companies with someone on this job now, not removed.
  for v_text in select value from jsonb_array_elements_text(coalesce(v.draft -> 'trade_partner_ids', '[]'::jsonb)) loop
    if v_text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not exists (
         select 1 from public.job_members m join public.sub_companies s on s.id = m.sub_company_id
         where m.job_id = v_job.id and m.removed_at is null and s.id = v_text::uuid and s.status <> 'removed') then
      raise exception 'Pick trade partners from those on this job.' using errcode = '22023';
    end if;
    if not v_text::uuid = any (v_partner_ids) then
      v_partner_ids := v_partner_ids || v_text::uuid;
    end if;
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'trade', coalesce(s.trade, '')) order by s.name), '[]'::jsonb)
    into v_partners from public.sub_companies s where s.id = any (v_partner_ids);

  select * into v_template from public.contract_template_versions order by number desc limit 1;
  if not found then
    raise exception 'Save the contract template in Settings · Terms first.' using errcode = '22023';
  end if;

  -- The scope: each section with only the option agreed, the proposal's way (prices only, never cost).
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id,
      'name', s.name,
      'recommended_option_id', o.id,
      'options', jsonb_build_array(jsonb_build_object(
        'id', o.id,
        'name', o.name,
        'price_cents', o.price_cents,
        'includes', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'description', l.description,
            'allowance_cents', case when l.kind = 'allowance' then l.line_price_cents end) order by l.sort), '[]'::jsonb)
          from public.estimate_version_lines l where l.option_id = o.id),
        'lines', case when v_price_view = 'line_items' then (
          select coalesce(jsonb_agg(jsonb_build_object(
            'description', l.description, 'qty_milli', l.qty_milli, 'unit', l.unit, 'kind', l.kind,
            'price_cents', l.line_price_cents, 'special_order', l.special_order) order by l.sort), '[]'::jsonb)
          from public.estimate_version_lines l where l.option_id = o.id) end))
    ) order by s.sort), '[]'::jsonb)
    into v_sections
    from public.estimate_version_sections s
    join lateral (
      select o2.* from public.estimate_version_options o2
      where o2.section_id = s.id
        and (o2.id::text = (v_pick -> 'picks') ->> s.id::text
             or (select count(*) from public.estimate_version_options c where c.section_id = s.id) = 1)
      order by o2.sort limit 1
    ) o on true
    where s.version_id = v_version.id;

  select coalesce(max(number), 0) + 1 into v_number from public.contract_revisions where contract_id = v.id;
  insert into public.contract_revisions (contract_id, number, source_kind, proposal_id, version_id, in_person_by,
      in_person_at, picks, section_prices, total_cents, price_view, start_on, finish_on, include_insurance, signers,
      template_version_id, document)
    values (v.id, v_number, v_kind, case when v_kind = 'proposal' then v_proposal.id end, v_version.id, v_in_person_by,
      v_in_person_at, v_pick -> 'picks', v_pick -> 'prices', v_total, v_price_view, v_start, v_finish,
      v_include_insurance, v_signers, v_template.id,
      jsonb_build_object(
        'title', v_version.title,
        'address', (select nullif(concat_ws(', ', pr.address_line1, pr.city, pr.region), '')
                    from public.properties pr where pr.id = v_job.property_id),
        'price_view', v_price_view,
        'parties', jsonb_build_object(
          'company', jsonb_build_object(
            'legal_name', v_settings.legal_name,
            'address', nullif(concat_ws(', ', v_settings.address_line1, v_settings.address_line2, v_settings.city,
              v_settings.region, v_settings.postal_code), ''),
            'identifiers', v_identifiers,
            'insurer', case when v_include_insurance then jsonb_build_object(
              'name', public.proposal_text(v_settings.insurer_name),
              'policy', public.proposal_text(v_settings.insurer_policy_number)) end),
          'homeowners', v_signers),
        'sections', v_sections,
        'exclusions', v_version.exclusions,
        'total_cents', v_total,
        'schedule', v_rows,
        'start_on', v_start::text,
        'finish_on', v_finish::text,
        'trade_partners', v_partners,
        'terms', v_template.sections,
        'warranty_terms', v_warranty,
        'payment_terms', v_payment_terms))
    returning id into v_revision;
  insert into public.contract_payment_items (revision_id, sort, name, amount_cents, due_kind, due_on, stage)
    select v_revision, (r.ord - 1)::smallint, r.value ->> 'name', (r.value ->> 'amount_cents')::bigint, r.value ->> 'due_kind',
      (r.value ->> 'due_on')::date, r.value ->> 'stage'
    from jsonb_array_elements(v_rows) with ordinality r (value, ord);
  return v_revision;
end;
$$;
revoke execute on function public.prepare_contract(uuid) from public, anon;
grant execute on function public.prepare_contract(uuid) to authenticated;

-- Send's last step, once the PDF is stored: records it, voids every request still open on older revisions, opens one
-- request per homeowner and one for an owner, and queues the emails (or holds them while homeowner messages are off).
-- A homeowner who already redeemed a link on this contract is bound to their new request at once. Returns
-- {revision, requests: [{id, role, name, email, link_key}]}.
create function public.finish_contract_send(p_revision uuid, p_pdf_file uuid, p_sha256 text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_rev public.contract_revisions;
  v public.contracts;
  v_requests jsonb;
begin
  perform public.require_estimate_staff();
  select * into v_rev from public.contract_revisions where id = p_revision;
  if not found then
    raise exception 'Contract revision not found' using errcode = 'P0002';
  end if;
  v := public.lock_contract(v_rev.contract_id);
  select * into v_rev from public.contract_revisions where id = p_revision for update;
  if v_rev.status <> 'preparing' then
    raise exception 'This contract was already sent.' using errcode = '22023';
  end if;
  if v_rev.sent_by is distinct from auth.uid() then
    raise exception 'Only the person sending this contract can finish it.' using errcode = '42501';
  end if;
  if v.status in ('signed', 'executed', 'cancelled') then
    raise exception 'This contract can''t be changed now.' using errcode = '22023';
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' or not exists (
    select 1 from public.files f
    where f.id = p_pdf_file and f.status = 'ready' and f.mime_type = 'application/pdf' and f.audience = 'named_users'
      and f.document_kind = 'contract' and f.derivative_of is null and f.job_id is null
      and not exists (select 1 from public.contract_revisions o where o.sent_pdf_file_id = f.id or o.executed_pdf_file_id = f.id)
  ) then
    raise exception 'The contract PDF is missing.' using errcode = '22023';
  end if;

  perform public.void_signing_requests('contract', o.id, 'This contract was replaced')
    from public.contract_revisions o where o.contract_id = v.id and o.id <> v_rev.id;
  update public.contract_revisions set status = 'sent', sent_pdf_file_id = p_pdf_file, sent_sha256 = p_sha256,
    sent_at = clock_timestamp() where id = v_rev.id;

  perform public.open_signing_requests('contract', v_rev.id, p_sha256, p_pdf_file, v_rev.signers,
    coalesce((select array_agg(t ->> 'key') from jsonb_array_elements(v_rev.document -> 'terms') t
              where (t ->> 'initial')::boolean), '{}'));
  update public.signing_requests r set user_id = o.user_id
    from (
      select distinct on (x.signer_email) x.signer_email, x.user_id from public.signing_requests x
      join public.contract_revisions xr on xr.id = x.document_id
      where x.document_kind = 'contract' and xr.contract_id = v.id and x.user_id is not null and x.signer_role = 'homeowner'
      order by x.signer_email, x.created_at desc
    ) o
    where r.document_kind = 'contract' and r.document_id = v_rev.id and r.signer_role = 'homeowner'
      and r.signer_email = o.signer_email
      and exists (select 1 from public.profiles p where p.id = o.user_id and p.role = 'homeowner' and p.status = 'active');
  insert into public.file_grants (file_id, user_id)
    select p_pdf_file, r.user_id from public.signing_requests r
    where r.document_kind = 'contract' and r.document_id = v_rev.id and r.user_id is not null
      and not exists (select 1 from public.file_grants g where g.file_id = p_pdf_file and g.user_id = r.user_id);

  update public.contracts set status = 'sent', current_revision_id = v_rev.id, withdrawn_reason = null,
    withdrawn_by = null, withdrawn_at = null where id = v.id;
  if coalesce((select homeowner_messages_enabled from public.company_lead_settings), false) then
    perform public.queue_contract_signing_emails(v.id);
  else
    update public.contracts set email_held_at = clock_timestamp() where id = v.id;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'role', r.signer_role, 'name', r.signer_name,
      'email', r.signer_email, 'link_key', r.link_key) order by r.signer_order, r.created_at), '[]'::jsonb)
    into v_requests
    from public.signing_requests r where r.document_kind = 'contract' and r.document_id = v_rev.id;
  return jsonb_build_object('revision', v_rev.id, 'requests', v_requests);
end;
$$;
revoke execute on function public.finish_contract_send(uuid, uuid, text) from public, anon;
grant execute on function public.finish_contract_send(uuid, uuid, text) to authenticated;

-- Drops a revision whose PDF couldn't be made (only the person sending it, only while preparing). Returns nothing;
-- the caller removes the PDF it may have stored.
create function public.discard_contract_revision(p_revision uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_rev public.contract_revisions;
begin
  perform public.require_estimate_staff();
  select * into v_rev from public.contract_revisions where id = p_revision;
  if not found then
    return;
  end if;
  perform public.lock_contract(v_rev.contract_id);
  select * into v_rev from public.contract_revisions where id = p_revision for update;
  if not found then
    return;
  end if;
  if v_rev.status <> 'preparing' or v_rev.sent_by is distinct from auth.uid() then
    raise exception 'Only the person sending a contract can discard it before it is sent.' using errcode = '42501';
  end if;
  delete from public.contract_revisions where id = p_revision;
end;
$$;
revoke execute on function public.discard_contract_revision(uuid) from public, anon;
grant execute on function public.discard_contract_revision(uuid) to authenticated;

-- Card's Send email: the signing emails while the contract waits for homeowners, or the executed copies once
-- executed. Refused while homeowner messages are off.
create function public.send_contract_emails(p_contract uuid) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.contracts;
begin
  perform public.require_estimate_staff();
  v := public.lock_contract(p_contract);
  if not coalesce((select homeowner_messages_enabled from public.company_lead_settings), false) then
    raise exception 'Homeowner emails are off.' using errcode = '22023';
  end if;
  if v.status = 'sent' then
    return public.queue_contract_signing_emails(v.id);
  elsif v.status in ('executed', 'cancelled') then
    return public.queue_contract_executed_emails(v.id);
  end if;
  raise exception 'There is nothing to email for this contract now.' using errcode = '22023';
end;
$$;
revoke execute on function public.send_contract_emails(uuid) from public, anon;
grant execute on function public.send_contract_emails(uuid) to authenticated;

-- ───────────────────────── 5 · Withdraw and Cancel ─────────────────────────
create function public.withdraw_contract(p_contract uuid, p_reason text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.contracts;
  v_reason text := public.trim_whitespace(p_reason);
begin
  perform public.require_estimate_staff();
  v := public.lock_contract(p_contract);
  if v.status <> 'sent' then
    raise exception 'Only a contract waiting for signatures can be withdrawn.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_reason, '')) not between 1 and 500 then
    raise exception 'Say why it is withdrawn (up to 500 characters).' using errcode = '22023';
  end if;
  perform public.void_signing_requests('contract', v.current_revision_id, 'This contract was withdrawn');
  update public.contracts set status = 'withdrawn', withdrawn_reason = v_reason, withdrawn_by = auth.uid(),
    withdrawn_at = clock_timestamp(), email_held_at = null where id = v.id;
end;
$$;
revoke execute on function public.withdraw_contract(uuid, text) from public, anon;
grant execute on function public.withdraw_contract(uuid, text) to authenticated;

-- After execution only (owner): records who agreed to cancel, why and any settlement. The executed contract and its
-- PDF stay; billing closes (contract_billing_open answers false).
create function public.cancel_contract(p_contract uuid, p_agreed_by text, p_reason text, p_settlement text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.contracts;
  v_agreed text := public.trim_whitespace(p_agreed_by);
  v_reason text := public.trim_whitespace(p_reason);
  v_settlement text := nullif(public.trim_whitespace(p_settlement), '');
begin
  if (select public.app_role()) is distinct from 'owner' then
    raise exception 'Only an owner can cancel a contract.' using errcode = '42501';
  end if;
  v := public.lock_contract(p_contract);
  if v.status <> 'executed' then
    raise exception 'Only an executed contract can be cancelled. Withdraw one that isn''t signed yet.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_agreed, '')) not between 1 and 200 then
    raise exception 'Say who agreed to cancel (up to 200 characters).' using errcode = '22023';
  end if;
  if char_length(coalesce(v_reason, '')) not between 1 and 500 then
    raise exception 'Say why it is cancelled (up to 500 characters).' using errcode = '22023';
  end if;
  if v_settlement is not null and char_length(v_settlement) > 2000 then
    raise exception 'Keep the settlement to 2,000 characters.' using errcode = '22023';
  end if;
  update public.contracts set status = 'cancelled', cancel_agreed_by = v_agreed, cancel_reason = v_reason,
    cancel_settlement = v_settlement, cancelled_by = auth.uid(), cancelled_at = clock_timestamp() where id = v.id;
end;
$$;
revoke execute on function public.cancel_contract(uuid, text, text, text) from public, anon;
grant execute on function public.cancel_contract(uuid, text, text, text) to authenticated;

-- ───────────────────────── 6 · Signing and execution ─────────────────────────
-- The contract side of the signing engine: a homeowner opening or signing tells owner and office; the last homeowner
-- signature tells owners it is ready to countersign; the last signature of all makes the contract signed (the server
-- then stores the executed PDF with finish_contract_execution).
create or replace function public.signing_document_event(p_kind text, p_document uuid, p_event text, p_request uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_request public.signing_requests;
  v public.contracts;
  v_job public.jobs;
begin
  if p_kind <> 'contract' then
    return;
  end if;
  select k.* into v from public.contracts k join public.contract_revisions r on r.contract_id = k.id
    where r.id = p_document;
  if not found or v.current_revision_id is distinct from p_document then
    return;
  end if;
  select * into v_request from public.signing_requests where id = p_request;
  select * into v_job from public.jobs where id = v.job_id;
  if p_event = 'opened' and v_request.signer_role = 'homeowner' then
    perform public.notify_contract_staff('contract_opened',
      public.notification_title(v_request.signer_name || ' opened the contract: ', v_job.name), v_job.id, v.id, true);
  elsif p_event = 'signed' and v_request.signer_role = 'homeowner' then
    perform public.notify_contract_staff('contract_signed',
      public.notification_title(v_request.signer_name || ' signed the contract: ', v_job.name), v_job.id, v.id, true);
    if not exists (select 1 from public.signing_requests r where r.document_kind = 'contract' and r.document_id = p_document
                   and r.signer_order = 1 and r.status <> 'signed') then
      perform public.notify_contract_staff('contract_ready_to_countersign',
        public.notification_title('Ready to countersign: ', v_job.name), v_job.id, v.id, false);
    end if;
  elsif p_event = 'completed' and v.status = 'sent' then
    update public.contracts set status = 'signed' where id = v.id;
  end if;
end;
$$;
revoke execute on function public.signing_document_event(text, uuid, text, uuid) from public, anon, authenticated;

-- Stores the executed PDF (server key only), once: a second call answers false and changes nothing. Grants it to each
-- homeowner who signed, records one delivery per homeowner, and queues the copies (or holds them while homeowner
-- messages are off).
create function public.finish_contract_execution(p_revision uuid, p_pdf_file uuid, p_sha256 text) returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v_rev public.contract_revisions;
  v public.contracts;
  v_job public.jobs;
begin
  select * into v_rev from public.contract_revisions where id = p_revision;
  if not found then
    raise exception 'Contract revision not found' using errcode = 'P0002';
  end if;
  v := public.lock_contract(v_rev.contract_id);
  select * into v_rev from public.contract_revisions where id = p_revision for update;
  if v_rev.executed_pdf_file_id is not null then
    return false;
  end if;
  if v.status <> 'signed' or v.current_revision_id is distinct from v_rev.id then
    raise exception 'This contract isn''t waiting to be executed.' using errcode = '22023';
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' or not exists (
    select 1 from public.files f
    where f.id = p_pdf_file and f.status = 'ready' and f.mime_type = 'application/pdf' and f.audience = 'named_users'
      and f.document_kind = 'contract' and f.derivative_of is null and f.job_id is null
      and not exists (select 1 from public.contract_revisions o where o.sent_pdf_file_id = f.id or o.executed_pdf_file_id = f.id)
  ) then
    raise exception 'The executed contract PDF is missing.' using errcode = '22023';
  end if;

  update public.contract_revisions set executed_pdf_file_id = p_pdf_file, executed_sha256 = p_sha256,
    executed_at = clock_timestamp() where id = v_rev.id;
  update public.contracts set status = 'executed', executed_at = clock_timestamp() where id = v.id;
  insert into public.file_grants (file_id, user_id)
    select p_pdf_file, r.user_id from public.signing_requests r
    where r.document_kind = 'contract' and r.document_id = v_rev.id and r.signer_role = 'homeowner' and r.user_id is not null
      and not exists (select 1 from public.file_grants g where g.file_id = p_pdf_file and g.user_id = r.user_id);
  insert into public.document_deliveries (document_kind, document_id, file_id, file_sha256, recipient_email, channel)
    select 'contract', v_rev.id, p_pdf_file, p_sha256, r.signer_email, 'email'
    from public.signing_requests r
    where r.document_kind = 'contract' and r.document_id = v_rev.id and r.signer_role = 'homeowner'
    order by r.created_at;
  if coalesce((select homeowner_messages_enabled from public.company_lead_settings), false) then
    perform public.queue_contract_executed_emails(v.id);
  else
    update public.contracts set email_held_at = clock_timestamp() where id = v.id;
  end if;
  select * into v_job from public.jobs where id = v.job_id;
  perform public.notify_contract_staff('contract_executed',
    public.notification_title('Contract executed: ', v_job.name), v_job.id, v.id, true);
  return true;
end;
$$;
revoke execute on function public.finish_contract_execution(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.finish_contract_execution(uuid, uuid, text) to service_role;

-- Revisions whose signatures are all in and whose executed PDF isn't stored yet (the 5-minute cron retries them).
create function public.contracts_awaiting_execution() returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select r.id from public.contracts k join public.contract_revisions r on r.id = k.current_revision_id
  where k.status = 'signed' and r.executed_pdf_file_id is null
  order by r.sent_at;
$$;
revoke execute on function public.contracts_awaiting_execution() from public, anon, authenticated;
grant execute on function public.contracts_awaiting_execution() to service_role;

-- Phase 5 asks this before any billing: true only for an executed contract that isn't cancelled.
create function public.contract_billing_open(p_job uuid) returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform public.require_estimate_staff();
  return exists (select 1 from public.contracts where job_id = p_job and status = 'executed');
end;
$$;
revoke execute on function public.contract_billing_open(uuid) from public, anon;
grant execute on function public.contract_billing_open(uuid) to authenticated;

-- ───────────────────────── 7 · Reading ─────────────────────────
-- The job panel's Contract card (owner and office): whether the job can have one, the form's prefill, and the
-- contract with its current revision and each signer's state.
create function public.contract_card(p_job uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_job public.jobs;
  v public.contracts;
  v_rev public.contract_revisions;
  v_settings public.company_settings;
begin
  perform public.require_estimate_staff();
  select * into v_job from public.jobs where id = p_job;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_job.lead_id is null then
    return jsonb_build_object('eligible', false);
  end if;
  select * into v_settings from public.company_settings where id;
  select * into v from public.contracts where job_id = p_job;
  if v.id is not null and v.current_revision_id is not null then
    select * into v_rev from public.contract_revisions where id = v.current_revision_id;
  end if;
  return jsonb_build_object(
    'eligible', true,
    'customer', (select jsonb_build_object('name', cu.display_name, 'email', cu.email)
                 from public.leads l join public.customers cu on cu.id = l.customer_id where l.id = v_job.lead_id),
    'proposal', (select jsonb_build_object('id', x.id, 'version_id', x.version_id, 'version_number', ev.number,
                   'title', ev.title, 'total_cents', a.total_cents, 'price_view', x.price_view, 'picks', a.picks,
                   'acceptance_kind', a.kind, 'payment_schedule', x.payment_schedule, 'timing', x.timing)
                 from public.proposals x join public.proposal_acceptances a on a.proposal_id = x.id
                 join public.estimate_versions ev on ev.id = x.version_id
                 where x.lead_id = v_job.lead_id and x.status = 'accepted'),
    'versions', (select coalesce(jsonb_agg(jsonb_build_object('id', ev.id, 'number', ev.number, 'title', ev.title,
                   'total_cents', ev.price_cents) order by ev.number desc), '[]'::jsonb)
                 from public.estimate_versions ev join public.estimates e on e.id = ev.estimate_id
                 where e.lead_id = v_job.lead_id),
    'trade_partners', (select coalesce(jsonb_agg(distinct jsonb_build_object('id', s.id, 'name', s.name, 'trade', s.trade)), '[]'::jsonb)
                       from public.job_members m join public.sub_companies s on s.id = m.sub_company_id
                       where m.job_id = p_job and m.removed_at is null and s.status <> 'removed'),
    'insurance_set', public.proposal_text(v_settings.insurer_name) is not null
                     and public.proposal_text(v_settings.insurer_policy_number) is not null,
    'deposit_rules', public.proposal_text(v_settings.deposit_rules),
    'template_saved', exists (select 1 from public.contract_template_versions),
    'messages_on', coalesce((select homeowner_messages_enabled from public.company_lead_settings), false),
    'contract', case when v.id is null then null else jsonb_build_object(
      'id', v.id,
      'status', v.status,
      'draft', v.draft,
      'draft_saved_at', v.draft_saved_at,
      'email_held_at', v.email_held_at,
      'email_queued_at', v.email_queued_at,
      'withdrawn_reason', v.withdrawn_reason,
      'withdrawn_at', v.withdrawn_at,
      'executed_at', v.executed_at,
      'cancel_agreed_by', v.cancel_agreed_by,
      'cancel_reason', v.cancel_reason,
      'cancel_settlement', v.cancel_settlement,
      'cancelled_at', v.cancelled_at,
      'revision', case when v_rev.id is null then null else jsonb_build_object(
        'id', v_rev.id, 'number', v_rev.number, 'sent_at', v_rev.sent_at, 'total_cents', v_rev.total_cents,
        'sent_pdf_file_id', v_rev.sent_pdf_file_id, 'sent_sha256', v_rev.sent_sha256,
        'executed_pdf_file_id', v_rev.executed_pdf_file_id, 'executed_sha256', v_rev.executed_sha256,
        'executed_at', v_rev.executed_at) end,
      'signers', (select coalesce(jsonb_agg(jsonb_build_object(
          'request_id', r.id, 'role', r.signer_role, 'name', coalesce(r.signer_name, sp.display_name), 'email', r.signer_email,
          'status', r.status, 'opened_at', r.opened_at, 'signed_at', s.signed_at, 'link_key', r.link_key)
          order by r.signer_order, r.created_at), '[]'::jsonb)
        from public.signing_requests r
        left join public.signatures s on s.request_id = r.id
        left join public.profiles sp on sp.id = s.user_id
        where r.document_kind = 'contract' and r.document_id = v_rev.id),
      'deliveries', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'email', d.recipient_email,
          'status', d.status, 'attempts', d.attempts, 'updated_at', d.updated_at) order by d.created_at), '[]'::jsonb)
        from public.document_deliveries d where d.document_kind = 'contract' and d.document_id = v_rev.id)
    ) end);
end;
$$;
revoke execute on function public.contract_card(uuid) from public, anon;
grant execute on function public.contract_card(uuid) to authenticated;

-- What a signer is shown (the JSON shapeContractView reads, plus their request and the other signers' states): the
-- homeowner whose redeemed request it is, or an owner for the owner's request. A request voided by a later revision
-- names the signer's request on the current one (newer_request).
create function public.contract_for_signer(p_request uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_request public.signing_requests;
  v_rev public.contract_revisions;
  v public.contracts;
begin
  select * into v_request from public.signing_requests where id = p_request and document_kind = 'contract';
  if not found
     or (v_request.signer_role = 'homeowner' and v_request.user_id is distinct from auth.uid())
     or (v_request.signer_role = 'owner' and (select public.app_role()) is distinct from 'owner') then
    raise exception 'This contract isn''t yours to read' using errcode = '42501';
  end if;
  select * into v_rev from public.contract_revisions where id = v_request.document_id;
  select * into v from public.contracts where id = v_rev.contract_id;
  return v_rev.document || jsonb_build_object(
    'contract_id', v.id,
    'contract_status', v.status,
    'revision', v_rev.number,
    'current', v.current_revision_id = v_rev.id,
    'sent_at', v_rev.sent_at,
    'sha256', v_rev.sent_sha256,
    'sent_pdf_file_id', v_rev.sent_pdf_file_id,
    'executed_pdf_file_id', case when v.current_revision_id = v_rev.id then v_rev.executed_pdf_file_id end,
    'request', jsonb_build_object('id', v_request.id, 'role', v_request.signer_role, 'name', v_request.signer_name,
      'status', v_request.status, 'void_reason', v_request.void_reason, 'initials_required', to_jsonb(v_request.initials_required),
      'signed_at', (select s.signed_at from public.signatures s where s.request_id = v_request.id)),
    'signers', (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(r.signer_name, 'Owner'), 'role', r.signer_role,
        'status', r.status, 'signed_at', s.signed_at) order by r.signer_order, r.created_at), '[]'::jsonb)
      from public.signing_requests r left join public.signatures s on s.request_id = r.id
      where r.document_kind = 'contract' and r.document_id = v_rev.id),
    'newer_request', (select r.id from public.signing_requests r
      where r.document_kind = 'contract' and r.document_id = v.current_revision_id and v.current_revision_id <> v_rev.id
        and r.status <> 'voided' and v_request.signer_role = 'homeowner' and r.user_id = auth.uid()
      limit 1));
end;
$$;
revoke execute on function public.contract_for_signer(uuid) from public, anon;
grant execute on function public.contract_for_signer(uuid) to authenticated;

-- The portal's Your contracts: each contract the signed-in homeowner signs (any state but withdrawn), by their
-- request on its current revision.
create function public.my_contracts()
returns table (request_id uuid, contract_id uuid, title text, status text, revision integer, sent_at timestamptz,
  request_status text, signed_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select r.id, k.id, v.document ->> 'title', k.status, v.number, v.sent_at, r.status, s.signed_at
  from public.signing_requests r
  join public.contract_revisions v on v.id = r.document_id
  join public.contracts k on k.id = v.contract_id and k.current_revision_id = v.id
  left join public.signatures s on s.request_id = r.id
  where r.document_kind = 'contract' and r.signer_role = 'homeowner' and r.user_id = auth.uid()
    and k.status <> 'withdrawn'
  order by v.sent_at desc;
$$;
revoke execute on function public.my_contracts() from public, anon;
grant execute on function public.my_contracts() to authenticated;

-- ───────────────────────── 8 · Queued homeowner email ─────────────────────────
-- 0038's check, plus the contract emails: a signing email only while its request waits on the current revision of a
-- contract still sent; an executed copy only while its delivery isn't sent.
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
  if v_kind is null or v_kind not in ('visit_confirmation', 'visit_reminder', 'proposal_nudge', 'proposal',
      'contract', 'contract_executed') then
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
  if v_kind = 'contract' then
    return exists (
      select 1 from public.signing_requests r
      join public.contracts k on k.current_revision_id = r.document_id
      where r.id = v_id and r.document_kind = 'contract' and r.status = 'pending' and k.status = 'sent');
  end if;
  if v_kind = 'contract_executed' then
    return exists (
      select 1 from public.document_deliveries d
      join public.contracts k on k.current_revision_id = d.document_id
      where d.id = v_id and d.document_kind = 'contract' and d.status <> 'sent' and k.status in ('executed', 'cancelled'));
  end if;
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
