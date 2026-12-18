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
