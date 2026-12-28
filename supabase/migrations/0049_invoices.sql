-- 0049 · Payment settings and invoices (Chris, 28 Dec 2026; Phase 5A Task 1; spec
-- docs/superpowers/specs/2026-12-27-phase-5a-payments-design.md §5, §7, §8).
--
-- Each payment in an executed contract becomes one invoice: the signing payment when the contract is executed, a dated
-- one on its date, a stage one when owner or office taps Stage reached (bill_payment, which also bills any payment
-- early or again after a void). The 5-minute cron makes what is due (raise_due_invoices) and leaves alone any payment
-- that ever had an invoice, voided ones included. A new invoice waits for review, or is sent by the server when the
-- company sends automatically. Sending is prepare_invoice_send, the PDF, then finish_invoice_send, as contracts are
-- sent; an invoice is due the day it is sent. Payments arrive with 0050.
-- Owner and office read the tables; every write goes through a function here. An invoice's number, payment, name and
-- amount never change, nor its due date and PDF once sent.

alter table public.outbound_operations drop constraint outbound_operations_template_check;
alter table public.outbound_operations
  add constraint outbound_operations_template_check
  check (template in ('invitation', 'notification', 'visit_confirmation', 'visit_reminder', 'proposal_nudge', 'proposal',
    'contract_signing', 'contract_executed', 'invoice'));

-- ───────────────────────── 1 · Payment settings ─────────────────────────
create table public.company_payment_settings (
  id boolean primary key default true check (id),
  send_automatically boolean not null default false,
  -- The largest payment taken by card; null takes no cards. Stripe's own limit is $999,999.99.
  card_limit_cents bigint constraint company_payment_settings_card_limit check (card_limit_cents is null or card_limit_cents between 1 and 99999999),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create trigger company_payment_settings_updated_at before update on public.company_payment_settings
  for each row execute function public.set_updated_at();
insert into public.company_payment_settings default values;

create function public.save_payment_settings(p_send_automatically boolean, p_card_limit_cents bigint default null) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select public.app_role()) is distinct from 'owner' then
    raise exception 'Only an owner can change payment settings.' using errcode = '42501';
  end if;
  if p_send_automatically is null then
    raise exception 'Choose what happens when a payment comes due.' using errcode = '22023';
  end if;
  if p_card_limit_cents is not null and p_card_limit_cents not between 1 and 99999999 then
    raise exception 'Enter a card limit from $0.01 to $999,999.99, or leave it empty.' using errcode = '22023';
  end if;
  update public.company_payment_settings
    set send_automatically = p_send_automatically, card_limit_cents = p_card_limit_cents, updated_by = auth.uid()
    where id;
end;
$$;
revoke execute on function public.save_payment_settings(boolean, bigint) from public, anon;
grant execute on function public.save_payment_settings(boolean, bigint) to authenticated;

-- ───────────────────────── 2 · Invoices ─────────────────────────
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  number integer not null constraint invoices_number_unique unique constraint invoices_number check (number >= 1001),
  job_id uuid not null references public.jobs (id) on delete restrict,
  contract_id uuid not null references public.contracts (id) on delete restrict,
  revision_id uuid not null,
  sort smallint not null,
  name text not null constraint invoices_name check (char_length(name) between 1 and 120),
  amount_cents bigint not null constraint invoices_amount check (amount_cents > 0),
  status text not null default 'review' constraint invoices_status check (status in ('review', 'open', 'void')),
  -- Made while the company sends automatically: the server sends it, and the cron tries again if that fails.
  send_when_ready boolean not null,
  due_on date,
  pdf_file_id uuid constraint invoices_pdf_file_unique unique references public.files (id) on delete restrict,
  pdf_sha256 text constraint invoices_pdf_sha256 check (pdf_sha256 is null or pdf_sha256 ~ '^[0-9a-f]{64}$'),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  sent_by uuid references auth.users (id) on delete set null,
  sent_at timestamptz,
  email_held_at timestamptz,
  email_queued_at timestamptz,
  overdue_noticed_at timestamptz,
  voided_by uuid references auth.users (id) on delete set null,
  voided_at timestamptz,
  void_reason text constraint invoices_void_reason check (void_reason is null or char_length(void_reason) between 1 and 500),
  constraint invoices_payment_fk foreign key (revision_id, sort) references public.contract_payment_items (revision_id, sort) on delete restrict,
  constraint invoices_sent check ((sent_at is null) = (pdf_file_id is null) and (sent_at is null) = (pdf_sha256 is null) and (sent_at is null) = (due_on is null)),
  constraint invoices_open_is_sent check (status <> 'open' or sent_at is not null),
  constraint invoices_review_is_not_sent check (status <> 'review' or sent_at is null),
  constraint invoices_voided check ((status = 'void') = (voided_at is not null) and (voided_at is null) = (void_reason is null))
);
-- One live invoice per payment in the contract.
create unique index invoices_one_live_per_payment on public.invoices (revision_id, sort) where status <> 'void';
create index invoices_payment_idx on public.invoices (revision_id, sort);
create index invoices_job_idx on public.invoices (job_id);
create index invoices_contract_idx on public.invoices (contract_id);
create index invoices_not_void_idx on public.invoices (status, due_on) where status <> 'void';

create function public.refuse_invoice_change() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
begin
  -- A deleted login only ever goes to null.
  if (new.created_by is distinct from old.created_by and new.created_by is not null)
     or (old.sent_by is not null and new.sent_by is distinct from old.sent_by and new.sent_by is not null)
     or (old.voided_by is not null and new.voided_by is distinct from old.voided_by and new.voided_by is not null) then
    raise exception 'Who made, sent or voided an invoice can''t be changed' using errcode = '42501';
  end if;
  if v_new - array['status', 'due_on', 'pdf_file_id', 'pdf_sha256', 'created_by', 'sent_by', 'sent_at', 'email_held_at',
       'email_queued_at', 'overdue_noticed_at', 'voided_by', 'voided_at', 'void_reason']
     is distinct from v_old - array['status', 'due_on', 'pdf_file_id', 'pdf_sha256', 'created_by', 'sent_by', 'sent_at',
       'email_held_at', 'email_queued_at', 'overdue_noticed_at', 'voided_by', 'voided_at', 'void_reason'] then
    raise exception 'An invoice''s number, payment, name and amount can''t be changed' using errcode = '42501';
  end if;
  if new.status is distinct from old.status
     and not ((old.status = 'review' and new.status in ('open', 'void')) or (old.status = 'open' and new.status = 'void')) then
    raise exception 'An invoice can''t go back' using errcode = '42501';
  end if;
  if (new.due_on, new.pdf_file_id, new.pdf_sha256, new.sent_at) is distinct from (old.due_on, old.pdf_file_id, old.pdf_sha256, old.sent_at)
     and not (old.status = 'review' and new.status = 'open') then
    raise exception 'A sent invoice can''t be changed' using errcode = '42501';
  end if;
  if old.status = 'void' and (new.voided_at, new.void_reason) is distinct from (old.voided_at, old.void_reason) then
    raise exception 'A void invoice can''t be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.refuse_invoice_change() from public, anon, authenticated;
create trigger refuse_invoice_change before update on public.invoices
  for each row execute function public.refuse_invoice_change();

alter table public.company_payment_settings enable row level security;
alter table public.company_payment_settings force row level security;
alter table public.invoices enable row level security;
alter table public.invoices force row level security;
revoke all on public.company_payment_settings, public.invoices from anon, authenticated;
grant select on public.company_payment_settings, public.invoices to authenticated;
-- The server key keeps delete (test cleanup); invoices are written only by the functions here.
revoke insert, update, truncate on public.invoices from service_role;
create policy company_payment_settings_select on public.company_payment_settings for select to authenticated using ((select public.is_org_staff()));
create policy invoices_select on public.invoices for select to authenticated using ((select public.is_org_staff()));

insert into public.audit_field_policy (table_name, columns, key_columns) values
  ('company_payment_settings', array['id', 'send_automatically', 'card_limit_cents', 'updated_at', 'updated_by'], array['id']),
  ('invoices', array['id', 'number', 'job_id', 'contract_id', 'revision_id', 'sort', 'name', 'amount_cents', 'status',
    'send_when_ready', 'due_on', 'pdf_file_id', 'pdf_sha256', 'created_by', 'created_at', 'sent_by', 'sent_at',
    'email_held_at', 'email_queued_at', 'overdue_noticed_at', 'voided_by', 'voided_at', 'void_reason'], array['id']);
create trigger audit_capture after insert or update or delete on public.company_payment_settings
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.invoices
  for each row execute function audit.capture();

-- ───────────────────────── 3 · Helpers (internal) ─────────────────────────
-- Owner or office, or this installation's own server key (the cron, and sending right after a contract is executed).
-- PostgREST sets the role for each request; a security-definer function doesn't change it.
create function public.require_billing_actor() returns void
language plpgsql stable
set search_path = ''
as $$
begin
  if current_setting('role', true) is distinct from 'service_role' and not public.is_org_staff() then
    raise exception 'Only owner or office can work with invoices.' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function public.require_billing_actor() from public, anon, authenticated;

-- A notice in the app with no email of its own: homeowners get the invoice email instead.
create function public.notify_in_app(p_recipient uuid, p_kind text, p_title text, p_link text, p_entity_type text, p_entity uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if public.notification_channel_enabled(p_recipient, p_kind, 'in_app') then
    insert into public.notifications (recipient_id, kind, title, link_path, entity_type, entity_id)
      values (p_recipient, p_kind, p_title, p_link, p_entity_type, p_entity);
  end if;
end;
$$;
revoke execute on function public.notify_in_app(uuid, text, text, text, text, uuid) from public, anon, authenticated;

-- Every active owner and office person but the one acting; it also runs with no one signed in.
create function public.notify_invoice_staff(p_kind text, p_title text, p_invoice public.invoices) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_recipient uuid;
begin
  for v_recipient in
    select x.id from public.profiles x
    where x.status = 'active' and x.role in ('owner', 'office') and x.id is distinct from auth.uid()
  loop
    perform public.notify(v_recipient, p_kind, p_title, null, '/office/jobs/' || p_invoice.job_id, 'invoice', p_invoice.id);
  end loop;
end;
$$;
revoke execute on function public.notify_invoice_staff(text, text, public.invoices) from public, anon, authenticated;

-- Locks an invoice after its job and contract, the order every billing function takes them in.
create function public.lock_invoice(p_invoice uuid) returns public.invoices
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.invoices;
begin
  select * into v from public.invoices where id = p_invoice;
  if not found then
    raise exception 'Invoice not found' using errcode = 'P0002';
  end if;
  perform public.lock_contract(v.contract_id);
  select * into v from public.invoices where id = p_invoice for update;
  return v;
end;
$$;
revoke execute on function public.lock_invoice(uuid) from public, anon, authenticated;

-- One queued email per homeowner who signed. The payload holds the invoice's id, never a link.
create function public.queue_invoice_emails(p_invoice uuid) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.outbound_operations (operation_key, channel, recipient, template, payload)
    select 'invoice:' || i.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint || ':' || r.user_id, 'email',
      r.signer_email, 'invoice', jsonb_build_object(
        'invoice', i.id,
        'number', i.number,
        'name', i.name,
        'amountCents', i.amount_cents,
        'dueOn', i.due_on,
        'signerName', r.signer_name,
        'jobName', j.name,
        'companyName', coalesce(nullif(btrim(c.dba), ''), c.legal_name))
    from public.invoices i
    join public.jobs j on j.id = i.job_id
    join public.signing_requests r on r.document_kind = 'contract' and r.document_id = i.revision_id
      and r.signer_role = 'homeowner' and r.status = 'signed' and r.user_id is not null
    cross join public.company_settings c
    where i.id = p_invoice and c.id;
  get diagnostics v_count = row_count;
  update public.invoices set email_held_at = null, email_queued_at = clock_timestamp() where id = p_invoice;
  return v_count;
end;
$$;
revoke execute on function public.queue_invoice_emails(uuid) from public, anon, authenticated;

-- ───────────────────────── 4 · Making invoices ─────────────────────────
-- Makes the invoice for one payment of an executed contract, or answers the live one it already has. The clock never
-- bills a payment that ever had an invoice: it answers null for one that was voided.
create function public.create_invoice(p_contract uuid, p_sort smallint, p_by_clock boolean default false) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_contract public.contracts;
  v_item public.contract_payment_items;
  v public.invoices;
  v_job_name text;
begin
  -- The contract's lock makes two taps, or a tap and the clock, take turns.
  v_contract := public.lock_contract(p_contract);
  if v_contract.status <> 'executed' then
    raise exception 'Payments can be billed once the contract is signed by everyone, and not after it is cancelled.' using errcode = '22023';
  end if;
  select * into v_item from public.contract_payment_items where revision_id = v_contract.current_revision_id and sort = p_sort;
  if not found then
    raise exception 'That payment isn''t in the contract.' using errcode = 'P0002';
  end if;
  select * into v from public.invoices where revision_id = v_item.revision_id and sort = v_item.sort and status <> 'void';
  if found then
    return v.id;
  end if;
  if p_by_clock and exists (select 1 from public.invoices where revision_id = v_item.revision_id and sort = v_item.sort) then
    return null;
  end if;
  -- Numbers are given out one at a time, in order.
  perform pg_advisory_xact_lock(hashtextextended('invoice_number', 0));
  insert into public.invoices (number, job_id, contract_id, revision_id, sort, name, amount_cents, send_when_ready)
    select coalesce((select max(number) from public.invoices), 1000) + 1, v_contract.job_id, v_contract.id,
      v_item.revision_id, v_item.sort, v_item.name, v_item.amount_cents, s.send_automatically
    from public.company_payment_settings s where s.id
    returning * into v;
  if not v.send_when_ready then
    select name into v_job_name from public.jobs where id = v.job_id;
    perform public.notify_invoice_staff('invoice_to_review',
      public.notification_title('Invoice ' || v.number || ' to review: ', v.name || ' · ' || v_job_name), v);
  end if;
  return v.id;
end;
$$;
revoke execute on function public.create_invoice(uuid, smallint, boolean) from public, anon, authenticated;

-- Stage reached, Bill now, and billing a payment again after a void (owner or office).
create function public.bill_payment(p_contract uuid, p_sort smallint) returns uuid
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.require_estimate_staff();
  return public.create_invoice(p_contract, p_sort);
end;
$$;
revoke execute on function public.bill_payment(uuid, smallint) from public, anon;
grant execute on function public.bill_payment(uuid, smallint) to authenticated;

-- The clock (server key): signing payments of executed contracts, and dated ones whose date has come in the company's
-- timezone, that never had an invoice. With a contract, only that one's. Returns how many it made.
create function public.raise_due_invoices(p_contract uuid default null) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_row record;
  v_made integer := 0;
begin
  for v_row in
    select k.id, i.sort
    from public.contracts k
    join public.contract_payment_items i on i.revision_id = k.current_revision_id
    where k.status = 'executed' and (p_contract is null or k.id = p_contract)
      and (i.due_kind = 'on_signing' or (i.due_kind = 'on_date' and i.due_on <= public.company_today()))
      and not exists (select 1 from public.invoices v where v.revision_id = i.revision_id and v.sort = i.sort)
    order by k.executed_at, k.id, i.sort
  loop
    begin
      if public.create_invoice(v_row.id, v_row.sort, true) is not null then
        v_made := v_made + 1;
      end if;
    exception when invalid_parameter_value then
      -- Cancelled since the list was read: nothing to bill.
      null;
    end;
  end loop;
  return v_made;
end;
$$;
revoke execute on function public.raise_due_invoices(uuid) from public, anon, authenticated;
grant execute on function public.raise_due_invoices(uuid) to service_role;

-- ───────────────────────── 5 · Sending ─────────────────────────
-- Everything the PDF shows, for an invoice waiting to be sent. day is the company's day: the invoice is due on it.
create function public.prepare_invoice_send(p_invoice uuid) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.invoices;
  v_contract public.contracts;
begin
  perform public.require_billing_actor();
  v := public.lock_invoice(p_invoice);
  select * into v_contract from public.contracts where id = v.contract_id;
  if v.status <> 'review' then
    raise exception 'This invoice was already sent or voided.' using errcode = '22023';
  end if;
  if v_contract.status <> 'executed' then
    raise exception 'This contract can''t be billed.' using errcode = '22023';
  end if;
  return (
    select jsonb_build_object(
      'id', v.id,
      'number', v.number,
      'place', v.sort + 1,
      'of', (select count(*) from public.contract_payment_items o where o.revision_id = v.revision_id),
      'name', v.name,
      'due_kind', i.due_kind,
      'stage', i.stage,
      'job_name', j.name,
      'address', r.document -> 'address',
      'homeowners', (select coalesce(jsonb_agg(s.value ->> 'name' order by s.ord), '[]'::jsonb)
                     from jsonb_array_elements(r.signers) with ordinality s (value, ord)),
      'amount_cents', v.amount_cents,
      'contract_total_cents', r.total_cents,
      'revision', r.number,
      'signed_on', (v_contract.executed_at at time zone c.timezone)::date,
      'day', public.company_today())
    from public.contract_revisions r
    join public.contract_payment_items i on i.revision_id = r.id and i.sort = v.sort
    join public.jobs j on j.id = v.job_id
    cross join public.company_settings c
    where r.id = v.revision_id and c.id);
end;
$$;
revoke execute on function public.prepare_invoice_send(uuid) from public, anon;
grant execute on function public.prepare_invoice_send(uuid) to authenticated, service_role;

-- Opens the invoice with its PDF: shares it with each homeowner who signed, tells them in the app, and queues the
-- email (or holds it while homeowner messages are off). False when it was already sent. p_day is the day on the PDF:
-- today, or yesterday when midnight passed while it was drawn.
create function public.finish_invoice_send(p_invoice uuid, p_day date, p_pdf_file uuid, p_sha256 text) returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.invoices;
begin
  perform public.require_billing_actor();
  v := public.lock_invoice(p_invoice);
  if v.status = 'open' then
    return false;
  end if;
  if v.status <> 'review' or not exists (select 1 from public.contracts where id = v.contract_id and status = 'executed') then
    raise exception 'This invoice can''t be sent now.' using errcode = '22023';
  end if;
  if p_day is null or p_day not between public.company_today() - 1 and public.company_today() then
    raise exception 'The day on this invoice has passed. Send it again.' using errcode = '22023';
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' or not exists (
    select 1 from public.files f
    where f.id = p_pdf_file and f.status = 'ready' and f.mime_type = 'application/pdf' and f.audience = 'named_users'
      and f.document_kind = 'invoice' and f.derivative_of is null and f.job_id is null
      and not exists (select 1 from public.invoices o where o.pdf_file_id = f.id)
  ) then
    raise exception 'The invoice PDF is missing.' using errcode = '22023';
  end if;

  update public.invoices set status = 'open', due_on = p_day, pdf_file_id = p_pdf_file, pdf_sha256 = p_sha256,
    sent_by = auth.uid(), sent_at = clock_timestamp() where id = v.id
    returning * into v;
  insert into public.file_grants (file_id, user_id)
    select distinct p_pdf_file, r.user_id from public.signing_requests r
    where r.document_kind = 'contract' and r.document_id = v.revision_id and r.signer_role = 'homeowner'
      and r.status = 'signed' and r.user_id is not null;
  perform public.notify_in_app(r.user_id, 'invoice_sent',
      public.notification_title('Invoice ' || v.number || ': ', v.name), '/portal/invoices/' || v.id, 'invoice', v.id)
    from (select distinct s.user_id from public.signing_requests s
          where s.document_kind = 'contract' and s.document_id = v.revision_id and s.signer_role = 'homeowner'
            and s.status = 'signed' and s.user_id is not null) r;
  if coalesce((select homeowner_messages_enabled from public.company_lead_settings), false) then
    perform public.queue_invoice_emails(v.id);
  else
    update public.invoices set email_held_at = clock_timestamp() where id = v.id;
  end if;
  return true;
end;
$$;
revoke execute on function public.finish_invoice_send(uuid, date, uuid, text) from public, anon;
grant execute on function public.finish_invoice_send(uuid, date, uuid, text) to authenticated, service_role;

-- Send email (one held) and Resend: every homeowner who signed, unless one is still on its way.
create function public.send_invoice_email(p_invoice uuid) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.invoices;
begin
  perform public.require_estimate_staff();
  v := public.lock_invoice(p_invoice);
  if v.status <> 'open' then
    raise exception 'Only a sent invoice can be emailed.' using errcode = '22023';
  end if;
  if not coalesce((select homeowner_messages_enabled from public.company_lead_settings), false) then
    raise exception 'Homeowner emails are off.' using errcode = '22023';
  end if;
  if exists (select 1 from public.outbound_operations o
             where o.operation_key like 'invoice:' || p_invoice || ':%' and o.status in ('pending', 'sending')) then
    raise exception 'This invoice''s email is already on its way.' using errcode = '22023';
  end if;
  return public.queue_invoice_emails(v.id);
end;
$$;
revoke execute on function public.send_invoice_email(uuid) from public, anon;
grant execute on function public.send_invoice_email(uuid) to authenticated;

-- Automatic invoices not sent yet (the server sends them; the cron tries again).
create function public.invoices_awaiting_send() returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select i.id from public.invoices i join public.contracts k on k.id = i.contract_id
  where i.status = 'review' and i.send_when_ready and k.status = 'executed'
  order by i.number;
$$;
revoke execute on function public.invoices_awaiting_send() from public, anon, authenticated;
grant execute on function public.invoices_awaiting_send() to service_role;

-- ───────────────────────── 6 · Void, cancel, overdue ─────────────────────────
create function public.void_invoice(p_invoice uuid, p_reason text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.invoices;
  v_reason text := public.trim_whitespace(p_reason);
begin
  perform public.require_estimate_staff();
  v := public.lock_invoice(p_invoice);
  if v.status = 'void' then
    raise exception 'This invoice is already void.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_reason, '')) not between 1 and 500 then
    raise exception 'Say why it is voided (up to 500 characters).' using errcode = '22023';
  end if;
  update public.invoices set status = 'void', voided_by = auth.uid(), voided_at = clock_timestamp(), void_reason = v_reason
    where id = v.id;
end;
$$;
revoke execute on function public.void_invoice(uuid, text) from public, anon;
grant execute on function public.void_invoice(uuid, text) to authenticated;

-- Tells owner and office once about each open invoice whose due day has passed (server key).
create function public.raise_overdue_invoices() returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.invoices;
  v_count integer := 0;
begin
  for v in
    update public.invoices set overdue_noticed_at = clock_timestamp()
      where status = 'open' and due_on < public.company_today() and overdue_noticed_at is null
      returning *
  loop
    perform public.notify_invoice_staff('invoice_overdue',
      public.notification_title('Invoice ' || v.number || ' is overdue: ',
        v.name || ' · ' || (select name from public.jobs where id = v.job_id)), v);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke execute on function public.raise_overdue_invoices() from public, anon, authenticated;
grant execute on function public.raise_overdue_invoices() to service_role;

-- 0044's cancel, which now also voids the contract's invoices.
create or replace function public.cancel_contract(p_contract uuid, p_agreed_by text, p_reason text, p_settlement text default null)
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
  update public.invoices set status = 'void', voided_by = auth.uid(), voided_at = clock_timestamp(),
    void_reason = 'Contract cancelled' where contract_id = v.id and status <> 'void';
end;
$$;

-- 0044's check, plus the invoice email. It answers true for any kind it doesn't list, so a new homeowner email has to
-- be added here with the migration that first queues it.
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
      'contract', 'contract_executed', 'invoice') then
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
  -- An invoice email (0049): only while the invoice is open.
  if v_kind = 'invoice' then
    return exists (
      select 1 from public.invoices i join public.contracts k on k.id = i.contract_id
      where i.id = v_id and i.status = 'open' and k.status = 'executed');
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
