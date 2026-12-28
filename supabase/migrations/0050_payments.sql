-- 0050 · The payment ledger (Chris, 28 Dec 2026; Phase 5A Task 4; spec
-- docs/superpowers/specs/2026-12-27-phase-5a-payments-design.md §5–§8).
--
-- payments holds one row per online attempt or recorded check, cash or other receipt. An online payment moves forward
-- only, and only the server key moves it, from what Stripe says (record_payment_state); one invoice has at most one
-- live online payment. Received money is never edited or deleted: a return, a dispute or a take-back is its own entry
-- in payment_reversals, a refund its own in refunds (written from 0051). invoice_totals is the one definition of every
-- balance, and invoice_state of what an invoice is called. Homeowners read through invoice_for_homeowner and
-- my_payments, which leave out fees, Stripe's ids, reasons and emails; owner and office through payments_card and
-- money_list. Lock order: job, contract, invoice, payment.

alter table public.outbound_operations drop constraint outbound_operations_template_check;
alter table public.outbound_operations
  add constraint outbound_operations_template_check
  check (template in ('invitation', 'notification', 'visit_confirmation', 'visit_reminder', 'proposal_nudge', 'proposal',
    'contract_signing', 'contract_executed', 'invoice', 'payment_received', 'payment_failed'));

-- ───────────────────────── 1 · Tables ─────────────────────────
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete restrict,
  method text not null constraint payments_method check (method in ('bank', 'card', 'check', 'cash', 'other')),
  amount_cents bigint not null constraint payments_amount check (amount_cents > 0),
  status text not null constraint payments_status check (status in ('started', 'processing', 'succeeded', 'failed', 'expired')),
  -- Bank details typed by hand: Stripe has emailed the homeowner a link to confirm the account.
  bank_check_needed boolean not null default false,
  stripe_session_id text constraint payments_session_unique unique,
  stripe_session_url text,
  session_expires_at timestamptz,
  stripe_payment_intent_id text constraint payments_intent_unique unique,
  stripe_charge_id text,
  fee_cents bigint,
  paid_by uuid references auth.users (id) on delete set null,
  recorded_by uuid references auth.users (id) on delete set null,
  received_on date,
  reference text constraint payments_reference check (reference is null or char_length(reference) between 1 and 100),
  file_id uuid references public.files (id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  succeeded_at timestamptz,
  checked_at timestamptz,
  constraint payments_received check ((status = 'succeeded') = (received_on is not null) and (status = 'succeeded') = (succeeded_at is not null)),
  constraint payments_offline check (method in ('bank', 'card') or (status = 'succeeded' and paid_by is null and stripe_session_id is null
    and stripe_payment_intent_id is null and stripe_charge_id is null and fee_cents is null and not bank_check_needed)),
  constraint payments_online check (method not in ('bank', 'card') or (reference is null and file_id is null and recorded_by is null)),
  constraint payments_check_reference check (method <> 'check' or reference is not null),
  constraint payments_session check ((stripe_session_id is null) = (stripe_session_url is null) and (stripe_session_id is null) = (session_expires_at is null))
);
-- One live online payment per invoice.
create unique index payments_one_live_per_invoice on public.payments (invoice_id) where status in ('started', 'processing');
create index payments_invoice_idx on public.payments (invoice_id);
create index payments_paid_by_idx on public.payments (paid_by, created_at) where paid_by is not null;
create index payments_file_idx on public.payments (file_id) where file_id is not null;

create table public.payment_reversals (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id) on delete cascade,
  kind text not null constraint payment_reversals_kind check (kind in ('returned', 'disputed', 'dispute_won', 'taken_back')),
  amount_cents bigint not null constraint payment_reversals_amount check (amount_cents > 0),
  reason text constraint payment_reversals_reason check (reason is null or char_length(reason) between 1 and 500),
  stripe_id text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  -- One entry of each kind per Stripe id, and one take-back (which has none).
  constraint payment_reversals_once unique nulls not distinct (payment_id, kind, stripe_id),
  constraint payment_reversals_taken_back check ((kind = 'taken_back') = (stripe_id is null) and (kind <> 'taken_back' or reason is not null))
);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id) on delete cascade,
  amount_cents bigint not null constraint refunds_amount check (amount_cents > 0),
  reason text not null constraint refunds_reason check (char_length(reason) between 1 and 500),
  status text not null constraint refunds_status check (status in ('pending', 'succeeded', 'failed')),
  stripe_refund_id text constraint refunds_stripe_unique unique,
  reference text constraint refunds_reference check (reference is null or char_length(reference) between 1 and 100),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create index refunds_payment_idx on public.refunds (payment_id);

-- Stripe's messages, by id: that one arrived and whether it was finished, never what it held.
create table public.stripe_events (
  id text primary key constraint stripe_events_id check (char_length(id) between 1 and 255),
  type text not null constraint stripe_events_type check (char_length(type) between 1 and 100),
  received_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  error text constraint stripe_events_error check (error is null or char_length(error) <= 500)
);

create function public.refuse_payment_change() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_open text[] := array['status', 'bank_check_needed', 'stripe_session_id', 'stripe_session_url', 'session_expires_at',
    'stripe_payment_intent_id', 'stripe_charge_id', 'fee_cents', 'received_on', 'succeeded_at', 'checked_at', 'paid_by', 'recorded_by'];
begin
  -- A deleted login only ever goes to null.
  if (new.paid_by is distinct from old.paid_by and new.paid_by is not null)
     or (new.recorded_by is distinct from old.recorded_by and new.recorded_by is not null) then
    raise exception 'Who paid or recorded a payment can''t be changed' using errcode = '42501';
  end if;
  if to_jsonb(new) - v_open is distinct from to_jsonb(old) - v_open then
    raise exception 'A payment''s invoice, method, amount and reference can''t be changed' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'started' and new.status in ('processing', 'succeeded', 'failed', 'expired'))
       or (old.status = 'processing' and new.status in ('succeeded', 'failed'))
       or (old.status in ('failed', 'expired') and new.status = 'succeeded')) then
    raise exception 'A payment can''t go back' using errcode = '42501';
  end if;
  if old.status = 'succeeded' and (new.received_on, new.succeeded_at) is distinct from (old.received_on, old.succeeded_at) then
    raise exception 'A received payment can''t be changed' using errcode = '42501';
  end if;
  if (old.stripe_session_id is not null and new.stripe_session_id is distinct from old.stripe_session_id)
     or (old.status = 'succeeded' and ((old.stripe_payment_intent_id is not null and new.stripe_payment_intent_id is distinct from old.stripe_payment_intent_id)
       or (old.stripe_charge_id is not null and new.stripe_charge_id is distinct from old.stripe_charge_id)
       or (old.fee_cents is not null and new.fee_cents is distinct from old.fee_cents))) then
    raise exception 'What Stripe already said about a payment can''t be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.refuse_payment_change() from public, anon, authenticated;
create trigger refuse_payment_change before update on public.payments
  for each row execute function public.refuse_payment_change();

create function public.refuse_reversal_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.created_by is null and to_jsonb(new) - 'created_by' is not distinct from to_jsonb(old) - 'created_by' then
    return new;
  end if;
  raise exception 'A return, dispute or take-back can''t be changed' using errcode = '42501';
end;
$$;
revoke execute on function public.refuse_reversal_change() from public, anon, authenticated;
create trigger refuse_reversal_change before update on public.payment_reversals
  for each row execute function public.refuse_reversal_change();

create function public.refuse_refund_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if to_jsonb(new) - array['status', 'stripe_refund_id', 'created_by'] is distinct from to_jsonb(old) - array['status', 'stripe_refund_id', 'created_by']
     or (new.created_by is distinct from old.created_by and new.created_by is not null)
     or (old.stripe_refund_id is not null and new.stripe_refund_id is distinct from old.stripe_refund_id)
     -- Stripe can still fail a refund it had called done.
     or (new.status is distinct from old.status and (old.status = 'failed' or new.status = 'pending')) then
    raise exception 'A refund''s payment, amount and reason can''t be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.refuse_refund_change() from public, anon, authenticated;
create trigger refuse_refund_change before update on public.refunds
  for each row execute function public.refuse_refund_change();

alter table public.payments enable row level security;
alter table public.payments force row level security;
alter table public.payment_reversals enable row level security;
alter table public.payment_reversals force row level security;
alter table public.refunds enable row level security;
alter table public.refunds force row level security;
alter table public.stripe_events enable row level security;
alter table public.stripe_events force row level security;
revoke all on public.payments, public.payment_reversals, public.refunds, public.stripe_events from anon, authenticated;
-- Everything but the page's address: whoever has it can open the homeowner's payment page.
grant select (id, invoice_id, method, amount_cents, status, bank_check_needed, stripe_session_id, session_expires_at, stripe_payment_intent_id,
  stripe_charge_id, fee_cents, paid_by, recorded_by, received_on, reference, file_id, created_at, succeeded_at, checked_at) on public.payments to authenticated;
grant select on public.payment_reversals, public.refunds to authenticated;
-- The server key keeps delete (test cleanup); money is written only by the functions here.
revoke insert, update, truncate on public.payments, public.payment_reversals, public.refunds, public.stripe_events from service_role;
create policy payments_select on public.payments for select to authenticated using ((select public.is_org_staff()));
create policy payment_reversals_select on public.payment_reversals for select to authenticated using ((select public.is_org_staff()));
create policy refunds_select on public.refunds for select to authenticated using ((select public.is_org_staff()));

insert into public.audit_field_policy (table_name, columns, key_columns) values
  ('payments', array['id', 'invoice_id', 'method', 'amount_cents', 'status', 'bank_check_needed', 'stripe_session_id', 'session_expires_at',
    'stripe_payment_intent_id', 'stripe_charge_id', 'fee_cents', 'paid_by', 'recorded_by', 'received_on', 'reference', 'file_id',
    'created_at', 'succeeded_at'], array['id']),
  ('payment_reversals', array['id', 'payment_id', 'kind', 'amount_cents', 'reason', 'stripe_id', 'created_by', 'created_at'], array['id']),
  ('refunds', array['id', 'payment_id', 'amount_cents', 'reason', 'status', 'stripe_refund_id', 'reference', 'created_by', 'created_at'], array['id']);
-- Not on checked_at alone: the cron asks Stripe about waiting payments every few minutes.
create trigger audit_capture after insert or delete or update of status, bank_check_needed, stripe_session_id, session_expires_at,
    stripe_payment_intent_id, stripe_charge_id, fee_cents, paid_by, recorded_by, received_on, succeeded_at on public.payments
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.payment_reversals
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.refunds
  for each row execute function audit.capture();

-- ───────────────────────── 2 · Balances ─────────────────────────
-- The one definition. A void invoice has nothing due, so any money kept on it is overpaid. A refund never makes an
-- amount due again; a dispute won puts the money back.
create function public.invoice_totals(p_invoice uuid)
returns table (received_cents bigint, reversed_cents bigint, refunded_cents bigint, processing_cents bigint, balance_cents bigint, overpaid_cents bigint)
language sql stable security definer
set search_path = ''
as $$
  select t.received, t.reversed, t.refunded, t.processing,
    greatest(0, t.due - (t.received - t.reversed)), greatest(0, t.received - t.reversed - t.refunded - t.due)
  from (
    select case when i.status = 'void' then 0 else i.amount_cents end as due,
      coalesce((select sum(p.amount_cents) from public.payments p where p.invoice_id = i.id and p.status = 'succeeded'), 0)::bigint as received,
      coalesce((select sum(p.amount_cents) from public.payments p where p.invoice_id = i.id and p.status = 'processing'), 0)::bigint as processing,
      coalesce((select sum(case when x.kind = 'dispute_won' then -x.amount_cents else x.amount_cents end)
                from public.payment_reversals x join public.payments p on p.id = x.payment_id where p.invoice_id = i.id), 0)::bigint as reversed,
      coalesce((select sum(f.amount_cents) from public.refunds f join public.payments p on p.id = f.payment_id
                where p.invoice_id = i.id and f.status <> 'failed'), 0)::bigint as refunded
    from public.invoices i where i.id = p_invoice
  ) t;
$$;
revoke execute on function public.invoice_totals(uuid) from public, anon, authenticated;
grant execute on function public.invoice_totals(uuid) to service_role;

-- Money received and not reversed: while there is any, an invoice can't be voided.
create function public.invoice_kept_cents(p_invoice uuid) returns bigint
language sql stable security definer
set search_path = ''
as $$
  select t.received_cents - t.reversed_cents from public.invoice_totals(p_invoice) t;
$$;
revoke execute on function public.invoice_kept_cents(uuid) from public, anon, authenticated;

-- What an invoice is called, everywhere: what needs someone comes first.
create function public.invoice_state(p_invoice public.invoices, p_received bigint, p_reversed bigint, p_refunded bigint, p_processing bigint,
  p_balance bigint, p_overpaid bigint) returns text
language sql stable security definer
set search_path = ''
as $$
  select case
    when p_overpaid > 0 then 'overpaid'
    when p_invoice.status in ('void', 'review') then p_invoice.status
    when p_processing > 0 then 'processing'
    when p_balance = 0 then case when p_refunded > 0 then 'refunded' else 'paid' end
    when p_invoice.due_on < public.company_today() then 'overdue'
    when p_received - p_reversed > 0 then 'part_paid'
    else 'sent'
  end;
$$;
revoke execute on function public.invoice_state(public.invoices, bigint, bigint, bigint, bigint, bigint, bigint) from public, anon, authenticated;

-- An invoice with its money, for every reader; p_staff adds what homeowners never see.
create function public.invoice_money_json(p_invoice uuid, p_staff boolean) returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
      'id', i.id,
      'number', i.number,
      'name', i.name,
      'amount_cents', i.amount_cents,
      'state', public.invoice_state(i, t.received_cents, t.reversed_cents, t.refunded_cents, t.processing_cents, t.balance_cents, t.overpaid_cents),
      'due_on', i.due_on,
      'sent_on', (i.sent_at at time zone c.timezone)::date,
      'voided_on', (i.voided_at at time zone c.timezone)::date,
      'paid_cents', case when i.status = 'void' then 0 else i.amount_cents - t.balance_cents end,
      'processing_cents', t.processing_cents,
      'balance_cents', t.balance_cents,
      'overpaid_cents', t.overpaid_cents,
      'refunded_cents', t.refunded_cents)
    || case when not p_staff then '{}'::jsonb else jsonb_build_object(
      'void_reason', i.void_reason,
      'send_when_ready', i.send_when_ready,
      'email_held', i.email_held_at is not null) end
  from public.invoices i
  cross join lateral public.invoice_totals(i.id) t
  cross join public.company_settings c
  where i.id = p_invoice and c.id;
$$;
revoke execute on function public.invoice_money_json(uuid, boolean) from public, anon, authenticated;

-- An invoice's payments, oldest first. A page that ran out without a payment is nobody's business.
create function public.invoice_payments_json(p_invoice uuid, p_staff boolean) returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id,
      'method', p.method,
      'amount_cents', p.amount_cents,
      'status', p.status,
      'bank_check_needed', p.bank_check_needed,
      'started_on', (p.created_at at time zone c.timezone)::date,
      'received_on', p.received_on,
      'mine', p.paid_by is not null and p.paid_by = (select auth.uid()),
      'reversals', (select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'amount_cents', x.amount_cents, 'on', (x.created_at at time zone c.timezone)::date)
          || case when p_staff then jsonb_build_object('reason', x.reason, 'by', b.display_name) else '{}'::jsonb end order by x.created_at), '[]'::jsonb)
        from public.payment_reversals x left join public.profiles b on b.id = x.created_by where x.payment_id = p.id),
      'refunds', (select coalesce(jsonb_agg(jsonb_build_object('amount_cents', f.amount_cents, 'status', f.status, 'on', (f.created_at at time zone c.timezone)::date)
          || case when p_staff then jsonb_build_object('id', f.id, 'reason', f.reason, 'reference', f.reference, 'by', b.display_name) else '{}'::jsonb end order by f.created_at), '[]'::jsonb)
        from public.refunds f left join public.profiles b on b.id = f.created_by where f.payment_id = p.id and (p_staff or f.status <> 'failed')))
      || case when not p_staff then '{}'::jsonb else jsonb_build_object(
        'fee_cents', p.fee_cents,
        'reference', p.reference,
        'file_id', p.file_id,
        'paid_by', y.display_name,
        'recorded_by', r.display_name,
        'refundable_cents', case when p.status <> 'succeeded' then 0 else greatest(0, p.amount_cents
          - coalesce((select sum(case when x.kind = 'dispute_won' then -x.amount_cents else x.amount_cents end) from public.payment_reversals x where x.payment_id = p.id), 0)
          - coalesce((select sum(f.amount_cents) from public.refunds f where f.payment_id = p.id and f.status <> 'failed'), 0)) end) end
    order by p.created_at, p.id), '[]'::jsonb)
  from public.payments p
  cross join public.company_settings c
  left join public.profiles y on y.id = p.paid_by
  left join public.profiles r on r.id = p.recorded_by
  where p.invoice_id = p_invoice and c.id and p.status <> 'expired';
$$;
revoke execute on function public.invoice_payments_json(uuid, boolean) from public, anon, authenticated;

-- ───────────────────────── 3 · Helpers (internal) ─────────────────────────
-- Whether the caller is a homeowner who signed the contract this invoice bills, on the revision it bills.
create function public.is_invoice_signer(p_invoice uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select (select public.app_role()) = 'homeowner' and exists (
    select 1 from public.invoices i
    join public.signing_requests r on r.document_kind = 'contract' and r.document_id = i.revision_id
    where i.id = p_invoice and i.sent_at is not null and r.signer_role = 'homeowner' and r.status = 'signed' and r.user_id = auth.uid());
$$;
revoke execute on function public.is_invoice_signer(uuid) from public, anon, authenticated;

-- One email per homeowner who signed: a receipt, or a payment that didn't go through. Nothing is queued while homeowner
-- emails are off; the portal shows it. The payload holds ids and amounts, never a link, a fee or anything of Stripe's.
create function public.queue_payment_emails(p_payment uuid, p_template text) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not coalesce((select homeowner_messages_enabled from public.company_lead_settings), false) then
    return;
  end if;
  insert into public.outbound_operations (operation_key, channel, recipient, template, payload)
    select p_template || ':' || p.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint || ':' || r.user_id, 'email',
      r.signer_email, p_template, jsonb_build_object(
        'payment', p.id,
        'invoice', i.id,
        'number', i.number,
        'name', i.name,
        'method', p.method,
        'amountCents', p.amount_cents,
        'balanceCents', t.balance_cents,
        'receivedOn', p.received_on,
        'signerName', r.signer_name,
        'jobName', j.name,
        'companyName', coalesce(nullif(btrim(c.dba), ''), c.legal_name))
    from public.payments p
    join public.invoices i on i.id = p.invoice_id
    join public.jobs j on j.id = i.job_id
    cross join lateral public.invoice_totals(i.id) t
    join public.signing_requests r on r.document_kind = 'contract' and r.document_id = i.revision_id
      and r.signer_role = 'homeowner' and r.status = 'signed' and r.user_id is not null
    cross join public.company_settings c
    where p.id = p_payment and c.id;
end;
$$;
revoke execute on function public.queue_payment_emails(uuid, text) from public, anon, authenticated;

-- Every active owner but the one acting.
create function public.notify_invoice_owners(p_kind text, p_title text, p_invoice public.invoices) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_recipient uuid;
begin
  for v_recipient in
    select x.id from public.profiles x where x.status = 'active' and x.role = 'owner' and x.id is distinct from auth.uid()
  loop
    perform public.notify(v_recipient, p_kind, p_title, null, '/office/jobs/' || p_invoice.job_id, 'invoice', p_invoice.id);
  end loop;
end;
$$;
revoke execute on function public.notify_invoice_owners(text, text, public.invoices) from public, anon, authenticated;

-- Money arrived, online or recorded: tells the office and the homeowners, and the owners when it is more than was due.
create function public.payment_arrived(p_payment uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.invoices;
  v_what text;
begin
  select i.* into v from public.payments p join public.invoices i on i.id = p.invoice_id where p.id = p_payment;
  v_what := v.name || ' · ' || (select name from public.jobs where id = v.job_id);
  perform public.notify_invoice_staff('payment_received', public.notification_title('Payment received on invoice ' || v.number || ': ', v_what), v);
  if (select t.overpaid_cents from public.invoice_totals(v.id) t) > 0 then
    perform public.notify_invoice_owners('payment_overpaid', public.notification_title('Refund needed, invoice ' || v.number || ' is overpaid: ', v_what), v);
  end if;
  perform public.notify_in_app(r.user_id, 'payment_confirmed',
      public.notification_title('Payment received for invoice ' || v.number || ': ', v.name), '/portal/invoices/' || v.id, 'invoice', v.id)
    from (select distinct s.user_id from public.signing_requests s
          where s.document_kind = 'contract' and s.document_id = v.revision_id and s.signer_role = 'homeowner'
            and s.status = 'signed' and s.user_id is not null) r;
  perform public.queue_payment_emails(p_payment, 'payment_received');
end;
$$;
revoke execute on function public.payment_arrived(uuid) from public, anon, authenticated;

-- An invoice kept open through a cancelled contract only for money that then didn't stay: nothing is due on it.
create function public.void_if_contract_cancelled(p_invoice uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  update public.invoices i set status = 'void', voided_by = auth.uid(), voided_at = clock_timestamp(), void_reason = 'Contract cancelled'
    from public.contracts k
    where i.id = p_invoice and k.id = i.contract_id and k.status = 'cancelled' and i.status <> 'void'
      and public.invoice_kept_cents(i.id) = 0
      and not exists (select 1 from public.payments p where p.invoice_id = i.id and p.status in ('started', 'processing'));
end;
$$;
revoke execute on function public.void_if_contract_cancelled(uuid) from public, anon, authenticated;

-- ───────────────────────── 4 · Paying online ─────────────────────────
-- Pay: a homeowner who signed starts the full balance by bank or card. {ok, payment, amount_cents, session_url}: the
-- open page is given back while it fits (either homeowner, same method, same amount, not past its hour); session_url
-- is null until the server attaches Stripe's page. {ok: false, close: <payment>}: that page has to be closed first.
-- {ok: false, reason}: not_billable, paid, processing, cards_off, card_limit, not_online or too_many.
create function public.start_payment(p_invoice uuid, p_method text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.invoices;
  v_live public.payments;
  v_totals record;
  v_limit bigint;
begin
  if not public.is_invoice_signer(p_invoice) then
    raise exception 'You can''t pay this invoice.' using errcode = '42501';
  end if;
  if p_method is null or p_method not in ('bank', 'card') then
    raise exception 'Choose how to pay.' using errcode = '22023';
  end if;
  v := public.lock_invoice(p_invoice);
  if v.status <> 'open' or not exists (select 1 from public.contracts where id = v.contract_id and status = 'executed') then
    return jsonb_build_object('ok', false, 'reason', 'not_billable');
  end if;
  select * into v_totals from public.invoice_totals(v.id);
  if v_totals.processing_cents > 0 then
    return jsonb_build_object('ok', false, 'reason', 'processing');
  end if;
  if v_totals.balance_cents = 0 then
    return jsonb_build_object('ok', false, 'reason', 'paid');
  end if;
  -- Stripe's own limits.
  if v_totals.balance_cents not between 50 and 99999999 then
    return jsonb_build_object('ok', false, 'reason', 'not_online');
  end if;
  if p_method = 'card' then
    select card_limit_cents into v_limit from public.company_payment_settings where id;
    if v_limit is null then
      return jsonb_build_object('ok', false, 'reason', 'cards_off');
    end if;
    if v_totals.balance_cents > v_limit then
      return jsonb_build_object('ok', false, 'reason', 'card_limit');
    end if;
  end if;
  select * into v_live from public.payments where invoice_id = v.id and status = 'started';
  if found then
    if v_live.method = p_method and v_live.amount_cents = v_totals.balance_cents
       and coalesce(v_live.session_expires_at, v_live.created_at + interval '1 hour') > clock_timestamp() then
      return jsonb_build_object('ok', true, 'payment', v_live.id, 'amount_cents', v_live.amount_cents, 'session_url', v_live.stripe_session_url);
    end if;
    return jsonb_build_object('ok', false, 'close', v_live.id);
  end if;
  -- One person's starts take turns, so ten invoices at once can't pass the count together.
  perform pg_advisory_xact_lock(hashtextextended('start_payment:' || auth.uid(), 0));
  if (select count(*) from public.payments where paid_by = auth.uid() and created_at > clock_timestamp() - interval '10 minutes') >= 10 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  insert into public.payments (invoice_id, method, amount_cents, status, paid_by)
    values (v.id, p_method, v_totals.balance_cents, 'started', auth.uid())
    returning * into v_live;
  return jsonb_build_object('ok', true, 'payment', v_live.id, 'amount_cents', v_live.amount_cents, 'session_url', null);
end;
$$;
revoke execute on function public.start_payment(uuid, text) from public, anon;
grant execute on function public.start_payment(uuid, text) to authenticated;

-- Keeps the page Stripe opened for a payment (server key). The same page again changes nothing.
create function public.attach_checkout_session(p_payment uuid, p_session text, p_url text, p_expires_at timestamptz) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.payments;
begin
  select * into v from public.payments where id = p_payment for update;
  if not found then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  if v.stripe_session_id = p_session then
    return;
  end if;
  if v.status <> 'started' or v.stripe_session_id is not null or p_session is null or p_url is null or p_expires_at is null then
    raise exception 'This payment already has its page.' using errcode = '22023';
  end if;
  update public.payments set stripe_session_id = p_session, stripe_session_url = p_url, session_expires_at = p_expires_at where id = v.id;
end;
$$;
revoke execute on function public.attach_checkout_session(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.attach_checkout_session(uuid, text, text, timestamptz) to service_role;

-- Records what Stripe says about a payment now (server key). True when its status changed. Forward only, so an old
-- answer after a newer one changes nothing; a success always counts, even on a page thought closed. False for a
-- payment this installation doesn't have.
create function public.record_payment_state(p_payment uuid, p_status text, p_bank_check boolean, p_intent text default null, p_charge text default null, p_fee_cents bigint default null)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.payments;
  v_invoice public.invoices;
  v_moves boolean;
begin
  if p_status is null or p_status not in ('started', 'processing', 'succeeded', 'failed', 'expired') then
    raise exception 'Unknown payment status' using errcode = '22023';
  end if;
  select * into v from public.payments where id = p_payment;
  if not found then
    return false;
  end if;
  if v.method not in ('bank', 'card') then
    raise exception 'Stripe knows nothing about a recorded payment' using errcode = '22023';
  end if;
  v_invoice := public.lock_invoice(v.invoice_id);
  select * into v from public.payments where id = p_payment for update;
  v_moves := case v.status
    when 'started' then p_status <> 'started'
    when 'processing' then p_status in ('succeeded', 'failed')
    when 'succeeded' then false
    else p_status = 'succeeded'
  end;
  if not v_moves and p_status <> v.status then
    update public.payments set checked_at = clock_timestamp() where id = v.id;
    return false;
  end if;
  -- Once received, only what was missing is filled in (the fee can come later).
  if v_moves
     or (p_status in ('started', 'processing') and v.bank_check_needed is distinct from coalesce(p_bank_check, false))
     or (p_intent is not null and v.stripe_payment_intent_id is distinct from p_intent and (v.status <> 'succeeded' or v.stripe_payment_intent_id is null))
     or (p_charge is not null and v.stripe_charge_id is distinct from p_charge and (v.status <> 'succeeded' or v.stripe_charge_id is null))
     or (p_fee_cents is not null and v.fee_cents is distinct from p_fee_cents and (v.status <> 'succeeded' or v.fee_cents is null)) then
    update public.payments set
      status = p_status,
      bank_check_needed = p_status in ('started', 'processing') and coalesce(p_bank_check, false),
      stripe_payment_intent_id = case when v.status = 'succeeded' then coalesce(v.stripe_payment_intent_id, p_intent) else coalesce(p_intent, v.stripe_payment_intent_id) end,
      stripe_charge_id = case when v.status = 'succeeded' then coalesce(v.stripe_charge_id, p_charge) else coalesce(p_charge, v.stripe_charge_id) end,
      fee_cents = case when v.status = 'succeeded' then coalesce(v.fee_cents, p_fee_cents) else coalesce(p_fee_cents, v.fee_cents) end,
      received_on = case when p_status = 'succeeded' then coalesce(v.received_on, public.company_today()) end,
      succeeded_at = case when p_status = 'succeeded' then coalesce(v.succeeded_at, clock_timestamp()) end,
      checked_at = clock_timestamp()
      where id = v.id;
  else
    update public.payments set checked_at = clock_timestamp() where id = v.id;
  end if;
  if not v_moves then
    return false;
  end if;
  if p_status = 'succeeded' then
    perform public.payment_arrived(v.id);
  elsif p_status in ('failed', 'expired') then
    perform public.void_if_contract_cancelled(v_invoice.id);
    if p_status = 'failed' then
      perform public.notify_invoice_staff('payment_failed',
        public.notification_title('A payment didn''t go through, invoice ' || v_invoice.number || ': ',
          v_invoice.name || ' · ' || (select name from public.jobs where id = v_invoice.job_id)), v_invoice);
      perform public.queue_payment_emails(v.id, 'payment_failed');
    end if;
  end if;
  return true;
end;
$$;
revoke execute on function public.record_payment_state(uuid, text, boolean, text, text, bigint) from public, anon, authenticated;
grant execute on function public.record_payment_state(uuid, text, boolean, text, text, bigint) to service_role;

-- Stripe's messages (server key). True while there is work to do: the first time, and again after one that failed.
create function public.begin_stripe_event(p_id text, p_type text) returns boolean
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.stripe_events (id, type) values (p_id, p_type) on conflict (id) do nothing;
  return (select finished_at is null from public.stripe_events where id = p_id);
end;
$$;
revoke execute on function public.begin_stripe_event(text, text) from public, anon, authenticated;
grant execute on function public.begin_stripe_event(text, text) to service_role;

create function public.finish_stripe_event(p_id text, p_error text default null) returns void
language sql security definer
set search_path = ''
as $$
  update public.stripe_events set finished_at = case when p_error is null then clock_timestamp() end, error = left(p_error, 500)
    where id = p_id and finished_at is null;
$$;
revoke execute on function public.finish_stripe_event(text, text) from public, anon, authenticated;
grant execute on function public.finish_stripe_event(text, text) to service_role;

-- What the cron asks Stripe about (server key), longest unasked first: pages past their hour, transfers still clearing
-- and fees still missing (each every 6 hours, a fee for 7 days). Asking marks them asked, so one Stripe can't answer
-- never holds up the others.
create function public.payments_to_check(p_limit integer) returns setof uuid
language sql security definer
set search_path = ''
as $$
  update public.payments p set checked_at = clock_timestamp()
    from (
      select x.id from public.payments x
      where (x.status = 'started' and coalesce(x.session_expires_at, x.created_at + interval '1 hour') < clock_timestamp())
         or (x.status = 'processing' and coalesce(x.checked_at, x.created_at) < clock_timestamp() - interval '6 hours')
         or (x.status = 'succeeded' and x.method in ('bank', 'card') and x.fee_cents is null
             and x.succeeded_at > clock_timestamp() - interval '7 days' and coalesce(x.checked_at, x.created_at) < clock_timestamp() - interval '6 hours')
      order by coalesce(x.checked_at, x.created_at), x.id
      limit greatest(0, least(coalesce(p_limit, 0), 100))
      for update skip locked
    ) due
    where p.id = due.id
    returning p.id;
$$;
revoke execute on function public.payments_to_check(integer) from public, anon, authenticated;
grant execute on function public.payments_to_check(integer) to service_role;

-- ───────────────────────── 5 · Checks, cash and other ─────────────────────────
create function public.record_offline_payment(p_invoice uuid, p_method text, p_amount_cents bigint, p_received_on date,
  p_reference text default null, p_file uuid default null) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.invoices;
  v_reference text := nullif(public.trim_whitespace(p_reference), '');
  v_balance bigint;
  v_id uuid;
begin
  perform public.require_estimate_staff();
  v := public.lock_invoice(p_invoice);
  if v.status <> 'open' or not exists (select 1 from public.contracts where id = v.contract_id and status = 'executed') then
    raise exception 'Payments can be recorded on a sent invoice only.' using errcode = '22023';
  end if;
  if p_method is null or p_method not in ('check', 'cash', 'other') then
    raise exception 'Choose check, cash or other.' using errcode = '22023';
  end if;
  if exists (select 1 from public.payments where invoice_id = v.id and status = 'processing') then
    raise exception 'A payment for this invoice is on its way. Wait until it clears or fails.' using errcode = '22023';
  end if;
  if exists (select 1 from public.payments where invoice_id = v.id and status = 'started') then
    raise exception 'A homeowner has the payment page open for this invoice. Try again in a moment.' using errcode = '22023';
  end if;
  select t.balance_cents into v_balance from public.invoice_totals(v.id) t;
  if v_balance = 0 then
    raise exception 'This invoice is already paid.' using errcode = '22023';
  end if;
  if p_amount_cents is null or p_amount_cents < 1 then
    raise exception 'Enter the amount received.' using errcode = '22023';
  end if;
  if p_amount_cents > v_balance then
    raise exception 'That is more than this invoice''s balance.' using errcode = '22023';
  end if;
  if p_received_on is null or p_received_on > public.company_today() then
    raise exception 'Enter the day it was received, today or earlier.' using errcode = '22023';
  end if;
  if p_method = 'check' and v_reference is null then
    raise exception 'Enter the check number.' using errcode = '22023';
  end if;
  if v_reference is not null and char_length(v_reference) > 100 then
    raise exception 'Keep the reference to 100 characters.' using errcode = '22023';
  end if;
  if p_method = 'check' and exists (
    select 1 from public.payments p where p.invoice_id = v.id and p.method = 'check' and p.reference = v_reference
      and not exists (select 1 from public.payment_reversals x where x.payment_id = p.id)) then
    raise exception 'That check is already recorded on this invoice.' using errcode = '22023';
  end if;
  if p_file is not null and not exists (
    select 1 from public.files f where f.id = p_file and f.job_id = v.job_id and f.audience = 'office' and f.status = 'ready' and f.derivative_of is null) then
    raise exception 'The photo isn''t on this job. Add it again.' using errcode = '22023';
  end if;
  insert into public.payments (invoice_id, method, amount_cents, status, recorded_by, received_on, reference, file_id, succeeded_at)
    values (v.id, p_method, p_amount_cents, 'succeeded', auth.uid(), p_received_on, v_reference, p_file, clock_timestamp())
    returning id into v_id;
  perform public.payment_arrived(v_id);
  return v_id;
end;
$$;
revoke execute on function public.record_offline_payment(uuid, text, bigint, date, text, uuid) from public, anon;
grant execute on function public.record_offline_payment(uuid, text, bigint, date, text, uuid) to authenticated;

-- A check, cash or other payment recorded by mistake: the entry stays, and the amount is due again.
create function public.take_back_payment(p_payment uuid, p_reason text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.payments;
  v_invoice public.invoices;
  v_reason text := public.trim_whitespace(p_reason);
begin
  perform public.require_estimate_staff();
  select * into v from public.payments where id = p_payment;
  if not found then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  v_invoice := public.lock_invoice(v.invoice_id);
  if v.method in ('bank', 'card') then
    raise exception 'A payment made online can''t be taken back. An owner can refund it.' using errcode = '22023';
  end if;
  if exists (select 1 from public.payment_reversals where payment_id = v.id) then
    raise exception 'This payment was already taken back.' using errcode = '22023';
  end if;
  if exists (select 1 from public.refunds where payment_id = v.id and status <> 'failed') then
    raise exception 'Part of this payment was refunded, so it can''t be taken back.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_reason, '')) not between 1 and 500 then
    raise exception 'Say why it is taken back (up to 500 characters).' using errcode = '22023';
  end if;
  insert into public.payment_reversals (payment_id, kind, amount_cents, reason, created_by) values (v.id, 'taken_back', v.amount_cents, v_reason, auth.uid());
  perform public.void_if_contract_cancelled(v_invoice.id);
  perform public.notify_invoice_owners('payment_taken_back',
    public.notification_title('A recorded payment was taken back, invoice ' || v_invoice.number || ': ',
      v_invoice.name || ' · ' || (select name from public.jobs where id = v_invoice.job_id)), v_invoice);
end;
$$;
revoke execute on function public.take_back_payment(uuid, text) from public, anon;
grant execute on function public.take_back_payment(uuid, text) to authenticated;

-- ───────────────────────── 6 · What homeowners read ─────────────────────────
-- Paid so far on a contract's current revision. Internal.
create function public.contract_paid_cents(p_revision uuid) returns bigint
language sql stable security definer
set search_path = ''
as $$
  select coalesce(sum(i.amount_cents - t.balance_cents), 0)::bigint
  from public.invoices i cross join lateral public.invoice_totals(i.id) t
  where i.revision_id = p_revision and i.status <> 'void';
$$;
revoke execute on function public.contract_paid_cents(uuid) from public, anon, authenticated;

-- The invoice page, for a homeowner who signed. An invoice not sent yet reads like one that doesn't exist.
create function public.invoice_for_homeowner(p_invoice uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.is_invoice_signer(p_invoice) then
    raise exception 'You can''t see this invoice.' using errcode = '42501';
  end if;
  return (
    select public.invoice_money_json(i.id, false) || jsonb_build_object(
      'place', i.sort + 1,
      'of', (select count(*) from public.contract_payment_items o where o.revision_id = i.revision_id),
      'due_kind', n.due_kind,
      'stage', n.stage,
      'job_id', j.id,
      'job_name', j.name,
      'address', r.document -> 'address',
      'company', r.document -> 'parties' -> 'company' ->> 'legal_name',
      'pdf_file_id', i.pdf_file_id,
      'payable', i.status = 'open' and k.status = 'executed' and t.balance_cents > 0 and t.processing_cents = 0,
      'card', jsonb_build_object('offered', coalesce(t.balance_cents <= s.card_limit_cents, false), 'limit_cents', s.card_limit_cents),
      'contract', jsonb_build_object('total_cents', r.total_cents, 'paid_cents', public.contract_paid_cents(r.id), 'cancelled', k.status = 'cancelled'),
      'payments', public.invoice_payments_json(i.id, false))
    from public.invoices i
    join public.contracts k on k.id = i.contract_id
    join public.contract_revisions r on r.id = i.revision_id
    join public.contract_payment_items n on n.revision_id = i.revision_id and n.sort = i.sort
    join public.jobs j on j.id = i.job_id
    cross join lateral public.invoice_totals(i.id) t
    cross join public.company_payment_settings s
    where i.id = p_invoice and s.id);
end;
$$;
revoke execute on function public.invoice_for_homeowner(uuid) from public, anon;
grant execute on function public.invoice_for_homeowner(uuid) to authenticated;

-- The portal's payments: each executed (or since cancelled) contract the caller signed, with its whole schedule. A
-- payment whose invoice isn't sent yet has none here.
create function public.my_payments(p_job uuid default null) returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'job_id', j.id,
      'job_name', j.name,
      'contract_id', k.id,
      'cancelled', k.status = 'cancelled',
      'total_cents', r.total_cents,
      'paid_cents', public.contract_paid_cents(r.id),
      'payments', (
        select jsonb_agg(jsonb_build_object('place', n.sort + 1, 'name', n.name, 'amount_cents', n.amount_cents, 'due_kind', n.due_kind,
            'due_on', n.due_on, 'stage', n.stage,
            'invoice', (
              select public.invoice_money_json(i.id, false) || jsonb_build_object('payments', public.invoice_payments_json(i.id, false))
              from public.invoices i where i.revision_id = r.id and i.sort = n.sort and i.sent_at is not null
              order by i.number desc limit 1)) order by n.sort)
        from public.contract_payment_items n where n.revision_id = r.id)) order by k.executed_at desc), '[]'::jsonb)
  from public.contracts k
  join public.contract_revisions r on r.id = k.current_revision_id
  join public.jobs j on j.id = k.job_id
  where k.status in ('executed', 'cancelled') and (p_job is null or k.job_id = p_job)
    and (select public.app_role()) = 'homeowner'
    and exists (select 1 from public.signing_requests q
                where q.document_kind = 'contract' and q.document_id = r.id and q.signer_role = 'homeowner'
                  and q.status = 'signed' and q.user_id = auth.uid());
$$;
revoke execute on function public.my_payments(uuid) from public, anon;
grant execute on function public.my_payments(uuid) to authenticated;

-- ───────────────────────── 7 · What owner and office read ─────────────────────────
-- The job panel's Payments card; null until the job's contract is executed (a cancelled one keeps its card).
create function public.payments_card(p_job uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform public.require_estimate_staff();
  return (
    select jsonb_build_object(
      'contract_id', k.id,
      'cancelled', k.status = 'cancelled',
      'total_cents', r.total_cents,
      'paid_cents', x.paid,
      'processing_cents', x.processing,
      'still_to_pay_cents', case when k.status = 'cancelled' then x.balance else r.total_cents - x.paid end,
      'homeowners', (select coalesce(jsonb_agg(h.value ->> 'name' order by h.ord), '[]'::jsonb) from jsonb_array_elements(r.signers) with ordinality h (value, ord)),
      'send_automatically', s.send_automatically,
      'messages_on', coalesce((select homeowner_messages_enabled from public.company_lead_settings), false),
      'today', public.company_today(),
      'rows', (
        select jsonb_agg(jsonb_build_object('sort', n.sort, 'name', n.name, 'amount_cents', n.amount_cents, 'due_kind', n.due_kind,
            'due_on', n.due_on, 'stage', n.stage,
            'invoice', (
              select public.invoice_money_json(i.id, true) || jsonb_build_object('payments', public.invoice_payments_json(i.id, true))
              from public.invoices i where i.revision_id = r.id and i.sort = n.sort order by i.number desc limit 1)) order by n.sort)
        from public.contract_payment_items n where n.revision_id = r.id))
    from public.contracts k
    join public.contract_revisions r on r.id = k.current_revision_id
    cross join public.company_payment_settings s
    cross join lateral (
      select public.contract_paid_cents(r.id) as paid, coalesce(sum(t.processing_cents), 0)::bigint as processing, coalesce(sum(t.balance_cents), 0)::bigint as balance
      from public.invoices i cross join lateral public.invoice_totals(i.id) t where i.revision_id = r.id) x
    where k.job_id = p_job and k.status in ('executed', 'cancelled') and s.id);
end;
$$;
revoke execute on function public.payments_card(uuid) from public, anon;
grant execute on function public.payments_card(uuid) to authenticated;

-- The Money screen: every invoice across jobs, newest first.
create function public.money_list() returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform public.require_estimate_staff();
  return jsonb_build_object(
    'today', public.company_today(),
    'invoices', (
      select coalesce(jsonb_agg(public.invoice_money_json(i.id, true) || jsonb_build_object(
          'job_id', j.id,
          'job_name', j.name,
          'homeowners', (select coalesce(jsonb_agg(h.value ->> 'name' order by h.ord), '[]'::jsonb) from jsonb_array_elements(r.signers) with ordinality h (value, ord)),
          'last_received_on', (select max(p.received_on) from public.payments p where p.invoice_id = i.id and p.status = 'succeeded'))
        order by i.number desc), '[]'::jsonb)
      from public.invoices i
      join public.jobs j on j.id = i.job_id
      join public.contract_revisions r on r.id = i.revision_id));
end;
$$;
revoke execute on function public.money_list() from public, anon;
grant execute on function public.money_list() to authenticated;

-- ───────────────────────── 8 · 0049's functions, now that there is money ─────────────────────────
-- Refused while money is on the invoice or on its way.
create or replace function public.void_invoice(p_invoice uuid, p_reason text) returns void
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
  if exists (select 1 from public.payments where invoice_id = v.id and status = 'processing') then
    raise exception 'A payment for this invoice is on its way, so it can''t be voided.' using errcode = '22023';
  end if;
  if exists (select 1 from public.payments where invoice_id = v.id and status = 'started') then
    raise exception 'A homeowner has the payment page open for this invoice. Try again in a moment.' using errcode = '22023';
  end if;
  if public.invoice_kept_cents(v.id) > 0 then
    raise exception 'Money was received on this invoice, so it can''t be voided.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_reason, '')) not between 1 and 500 then
    raise exception 'Say why it is voided (up to 500 characters).' using errcode = '22023';
  end if;
  update public.invoices set status = 'void', voided_by = auth.uid(), voided_at = clock_timestamp(), void_reason = v_reason
    where id = v.id;
end;
$$;

-- Cancelling keeps an invoice that was paid, in part too, or whose payment is on its way.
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
    void_reason = 'Contract cancelled' where contract_id = v.id and status <> 'void' and public.invoice_kept_cents(id) = 0
      and not exists (select 1 from public.payments p where p.invoice_id = invoices.id and p.status = 'processing');
end;
$$;

-- Nothing is overdue once it is paid, or while a payment is on its way.
create or replace function public.raise_overdue_invoices() returns integer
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
        and exists (select 1 from public.invoice_totals(invoices.id) t where t.balance_cents > 0 and t.processing_cents = 0)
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

create or replace function public.send_invoice_email(p_invoice uuid) returns integer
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
  if (select t.balance_cents from public.invoice_totals(v.id) t) = 0 then
    raise exception 'This invoice is paid.' using errcode = '22023';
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

-- 0049's check, plus receipts and failed payments.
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
      'contract', 'contract_executed', 'invoice', 'payment_received', 'payment_failed') then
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
  -- An invoice email (0049): only while the invoice is open and something is still to pay (0050).
  if v_kind = 'invoice' then
    return exists (
      select 1 from public.invoices i join public.contracts k on k.id = i.contract_id
      where i.id = v_id and i.status = 'open' and k.status = 'executed'
        and exists (select 1 from public.invoice_totals(i.id) t where t.balance_cents > 0 and t.processing_cents = 0));
  end if;
  -- A receipt (0050): unless the payment was taken back or returned since.
  if v_kind = 'payment_received' then
    return exists (
      select 1 from public.payments p
      where p.id = v_id and p.status = 'succeeded' and not exists (select 1 from public.payment_reversals x where x.payment_id = p.id));
  end if;
  -- A failed payment (0050): only while the amount is still to pay and nothing newer is on its way.
  if v_kind = 'payment_failed' then
    return exists (
      select 1 from public.payments p join public.invoices i on i.id = p.invoice_id
      where p.id = v_id and p.status = 'failed' and i.status = 'open'
        and exists (select 1 from public.invoice_totals(i.id) t where t.balance_cents > 0 and t.processing_cents = 0));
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
