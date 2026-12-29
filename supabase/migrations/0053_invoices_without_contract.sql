-- 0053 · Invoices without a contract (Chris, 29 Dec 2026; Phase 5B Task 1; spec
-- docs/superpowers/specs/2026-12-29-phase-5b-quick-jobs-design.md §8, §10).
--
-- A quick job is a job with a row in quick_jobs: no estimate, no contract, one flat total. Its total is an invoice with
-- no contract, revision or place in a schedule, open from the start, due that day, with no PDF. The customer pays it
-- by card from its link (link_key), with no login: only the server key starts or reads a payment by that key. The
-- payment ledger is 0050's, unchanged. Functions that reached an invoice through its contract now also take one that
-- has none; for a contract's invoice they answer exactly as before. Making and changing quick jobs comes in 0054.

-- ───────────────────────── 1 · Tables ─────────────────────────
create table public.quick_jobs (
  job_id uuid primary key references public.jobs (id) on delete restrict,
  scheduled_at timestamptz not null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  called_off_at timestamptz,
  called_off_by uuid references auth.users (id) on delete set null,
  called_off_reason text constraint quick_jobs_reason check (called_off_reason is null or char_length(called_off_reason) between 1 and 500),
  -- Who called it off can go null with a deleted login; when and why stay together.
  constraint quick_jobs_called_off check ((called_off_at is null) = (called_off_reason is null) and (called_off_at is not null or called_off_by is null))
);
alter table public.quick_jobs enable row level security;
alter table public.quick_jobs force row level security;
revoke all on public.quick_jobs from anon, authenticated;
grant select on public.quick_jobs to authenticated;
-- The server key keeps delete (test cleanup).
revoke insert, update, truncate on public.quick_jobs from service_role;
create policy quick_jobs_select on public.quick_jobs for select to authenticated using ((select public.is_org_staff()));
insert into public.audit_field_policy (table_name, columns, key_columns) values
  ('quick_jobs', array['job_id', 'scheduled_at', 'created_by', 'created_at', 'called_off_at', 'called_off_by', 'called_off_reason'], array['job_id']);
create trigger audit_capture after insert or update or delete on public.quick_jobs
  for each row execute function audit.capture();

alter table public.invoices
  alter column contract_id drop not null,
  alter column revision_id drop not null,
  alter column sort drop not null,
  -- The address the customer pays at, /pay/<key>: never audited, and granted to nobody signed in.
  add column link_key text constraint invoices_link_key_unique unique constraint invoices_link_key check (link_key ~ '^[0-9a-f]{64}$'),
  drop constraint invoices_sent,
  -- As 0049 for a contract's invoice. A quick job's has no PDF.
  add constraint invoices_sent check ((sent_at is null) = (due_on is null) and case when contract_id is null
    then pdf_file_id is null and pdf_sha256 is null
    else (sent_at is null) = (pdf_file_id is null) and (sent_at is null) = (pdf_sha256 is null) end),
  add constraint invoices_contract_or_quick check (case when contract_id is null
    then revision_id is null and sort is null and link_key is not null and sent_at is not null and not send_when_ready
    else revision_id is not null and sort is not null and link_key is null end);
-- One live total per quick job.
create unique index invoices_one_live_per_quick_job on public.invoices (job_id) where contract_id is null and status <> 'void';

-- Everything but the link's key, as payments leaves out its page's address.
revoke select on public.invoices from authenticated;
grant select (id, number, job_id, contract_id, revision_id, sort, name, amount_cents, status, send_when_ready, due_on, pdf_file_id,
  pdf_sha256, created_by, created_at, sent_by, sent_at, email_held_at, email_queued_at, overdue_noticed_at, voided_by, voided_at,
  void_reason) on public.invoices to authenticated;

create function public.refuse_invoice_without_quick_job() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.contract_id is null and not exists (select 1 from public.quick_jobs where job_id = new.job_id) then
    raise exception 'Only a quick job is billed without a contract' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.refuse_invoice_without_quick_job() from public, anon, authenticated;
create trigger refuse_invoice_without_quick_job before insert on public.invoices
  for each row execute function public.refuse_invoice_without_quick_job();

-- ───────────────────────── 2 · 0049–0052's functions, for an invoice with no contract too ─────────────────────────
-- Job, contract (when there is one), invoice.
create or replace function public.lock_invoice(p_invoice uuid) returns public.invoices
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
  if v.contract_id is null then
    perform 1 from public.jobs where id = v.job_id for update;
  else
    perform public.lock_contract(v.contract_id);
  end if;
  select * into v from public.invoices where id = p_invoice for update;
  return v;
end;
$$;

create or replace function public.invoice_totals(p_invoice uuid)
returns table (received_cents bigint, reversed_cents bigint, refunded_cents bigint, processing_cents bigint, balance_cents bigint, overpaid_cents bigint)
language sql stable security definer
set search_path = ''
as $$
  select t.received, t.reversed, t.refunded, t.processing,
    greatest(0, d.due - (t.received - t.reversed)), greatest(0, t.received - t.reversed - t.refunded - d.due)
  from (
    select i.status, i.amount_cents, coalesce(k.status = 'cancelled', false) as cancelled,
      coalesce((select sum(p.amount_cents) from public.payments p where p.invoice_id = i.id and p.status = 'succeeded'), 0)::bigint as received,
      coalesce((select sum(p.amount_cents) from public.payments p where p.invoice_id = i.id and p.status = 'processing'), 0)::bigint as processing,
      coalesce((select sum(case when x.kind = 'dispute_won' then -x.amount_cents else x.amount_cents end)
                from public.payment_reversals x join public.payments p on p.id = x.payment_id where p.invoice_id = i.id), 0)::bigint as reversed,
      coalesce((select sum(f.amount_cents) from public.refunds f join public.payments p on p.id = f.payment_id
                where p.invoice_id = i.id and f.status <> 'failed'), 0)::bigint as refunded
    from public.invoices i left join public.contracts k on k.id = i.contract_id where i.id = p_invoice
  ) t
  cross join lateral (
    select case
      when t.status = 'void' then 0
      when t.cancelled and t.processing = 0 then least(t.amount_cents, t.received - t.reversed)
      else t.amount_cents
    end as due
  ) d;
$$;

-- Who an invoice's emails go to: each homeowner who signed its contract, or a quick job's customer when they have an email.
create function public.invoice_readers(p_invoice uuid) returns table (id uuid, name text, email text)
language sql stable security definer
set search_path = ''
as $$
  select r.user_id, r.signer_name, r.signer_email
  from public.invoices i join public.signing_requests r on r.document_kind = 'contract' and r.document_id = i.revision_id
  where i.id = p_invoice and r.signer_role = 'homeowner' and r.status = 'signed' and r.user_id is not null
  union all
  select u.id, u.display_name, u.email
  from public.invoices i join public.jobs j on j.id = i.job_id join public.customers u on u.id = j.customer_id
  where i.id = p_invoice and i.contract_id is null and u.email is not null;
$$;
revoke execute on function public.invoice_readers(uuid) from public, anon, authenticated;

create or replace function public.queue_payment_emails(p_payment uuid, p_template text) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not coalesce((select homeowner_messages_enabled from public.company_lead_settings), false) then
    return;
  end if;
  -- A quick job's customer saw it fail on the page in front of them.
  if p_template = 'payment_failed' and exists (
    select 1 from public.payments p join public.invoices i on i.id = p.invoice_id where p.id = p_payment and i.contract_id is null) then
    return;
  end if;
  insert into public.outbound_operations (operation_key, channel, recipient, template, payload)
    select p_template || ':' || p.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint || ':' || r.id, 'email',
      r.email, p_template, jsonb_build_object(
        'payment', p.id,
        'invoice', i.id,
        'number', i.number,
        'name', i.name,
        'method', p.method,
        'amountCents', p.amount_cents,
        'balanceCents', t.balance_cents,
        'receivedOn', p.received_on,
        'signerName', r.name,
        'jobName', j.name,
        'companyName', coalesce(nullif(btrim(c.dba), ''), c.legal_name))
    from public.payments p
    join public.invoices i on i.id = p.invoice_id
    join public.jobs j on j.id = i.job_id
    cross join lateral public.invoice_totals(i.id) t
    cross join lateral public.invoice_readers(i.id) r
    cross join public.company_settings c
    where p.id = p_payment and c.id;
end;
$$;

create or replace function public.queue_refund_emails(p_refund uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not coalesce((select homeowner_messages_enabled from public.company_lead_settings), false) then
    return;
  end if;
  insert into public.outbound_operations (operation_key, channel, recipient, template, payload)
    select 'refund:' || f.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint || ':' || r.id, 'email',
      r.email, 'refund', jsonb_build_object(
        'refund', f.id,
        'invoice', i.id,
        'number', i.number,
        'name', i.name,
        'method', p.method,
        'amountCents', f.amount_cents,
        'signerName', r.name,
        'jobName', j.name,
        'companyName', coalesce(nullif(btrim(c.dba), ''), c.legal_name))
    from public.refunds f
    join public.payments p on p.id = f.payment_id
    join public.invoices i on i.id = p.invoice_id
    join public.jobs j on j.id = i.job_id
    cross join lateral public.invoice_readers(i.id) r
    cross join public.company_settings c
    where f.id = p_refund and c.id;
end;
$$;

create or replace function public.payment_arrived(p_payment uuid) returns void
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
  -- A quick job is done once it is paid. A total replaced while it was being paid isn't the job's any more.
  if v.contract_id is null and v.status = 'open' and (select t.balance_cents from public.invoice_totals(v.id) t) = 0 then
    update public.jobs set status = 'complete' where id = v.job_id and status <> 'complete';
  end if;
end;
$$;

create or replace function public.record_offline_payment(p_invoice uuid, p_method text, p_amount_cents bigint, p_received_on date,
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
  if v.status <> 'open' or (v.contract_id is not null
     and not exists (select 1 from public.contracts where id = v.contract_id and status = 'executed')) then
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
  if v.contract_id is null then
    raise exception 'Change the total or call the job off instead.' using errcode = '22023';
  end if;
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

create or replace function public.money_list() returns jsonb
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
          'quick', i.contract_id is null,
          'homeowners', case when i.contract_id is null
            then (select coalesce(jsonb_agg(u.display_name), '[]'::jsonb) from public.customers u where u.id = j.customer_id)
            else (select coalesce(jsonb_agg(h.value ->> 'name' order by h.ord), '[]'::jsonb) from jsonb_array_elements(r.signers) with ordinality h (value, ord)) end,
          'last_received_on', (select max(p.received_on) from public.payments p where p.invoice_id = i.id and p.status = 'succeeded'))
        order by i.number desc), '[]'::jsonb)
      from public.invoices i
      join public.jobs j on j.id = i.job_id
      left join public.contract_revisions r on r.id = i.revision_id));
end;
$$;

-- 0050's notices. A quick job left unpaid has its own, the next morning.
create or replace function public.raise_overdue_invoices() returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.invoices;
  v_count integer := 0;
  -- The company's own clock: a quick job waits until 7 the next morning.
  v_now timestamp := (select clock_timestamp() at time zone timezone from public.company_settings where id);
begin
  for v in
    update public.invoices set overdue_noticed_at = clock_timestamp()
      where status = 'open' and due_on < public.company_today() and overdue_noticed_at is null
        and (contract_id is not null or v_now >= due_on + 1 + time '07:00')
        and exists (select 1 from public.invoice_totals(invoices.id) t where t.balance_cents > 0 and t.processing_cents = 0)
      returning *
  loop
    if v.contract_id is null then
      perform public.notify_invoice_staff('quick_job_unpaid', public.notification_title('Quick job not paid yet: ', v.name), v);
    else
      perform public.notify_invoice_staff('invoice_overdue',
        public.notification_title('Invoice ' || v.number || ' is overdue: ',
          v.name || ' · ' || (select name from public.jobs where id = v.job_id)), v);
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ───────────────────────── 3 · Paying by link (server key only) ─────────────────────────
-- start_payment for whoever holds the link: by card, the whole balance, whatever the company's card limit. An unknown
-- key gets the same answer as an invoice that can't be paid.
create function public.start_quick_payment(p_key text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.invoices;
  v_live public.payments;
  v_totals record;
  v_id uuid;
begin
  select id into v_id from public.invoices where link_key = p_key;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_billable');
  end if;
  v := public.lock_invoice(v_id);
  if v.status <> 'open' then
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
  select * into v_live from public.payments where invoice_id = v.id and status = 'started';
  if found then
    if v_live.amount_cents = v_totals.balance_cents
       and coalesce(v_live.session_expires_at, v_live.created_at + interval '1 hour') > clock_timestamp() then
      return jsonb_build_object('ok', true, 'payment', v_live.id, 'amount_cents', v_live.amount_cents, 'session_url', v_live.stripe_session_url);
    end if;
    return jsonb_build_object('ok', false, 'close', v_live.id);
  end if;
  -- The invoice's lock makes tries take turns, so the count can't be passed together.
  if (select count(*) from public.payments where invoice_id = v.id and method = 'card' and created_at > clock_timestamp() - interval '10 minutes') >= 10 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  insert into public.payments (invoice_id, method, amount_cents, status)
    values (v.id, 'card', v_totals.balance_cents, 'started')
    returning * into v_live;
  return jsonb_build_object('ok', true, 'payment', v_live.id, 'amount_cents', v_live.amount_cents, 'session_url', null);
end;
$$;
revoke execute on function public.start_quick_payment(text) from public, anon, authenticated;
grant execute on function public.start_quick_payment(text) to service_role;

-- What the link's page shows, and nothing about who the customer is, fees or Stripe. Null for an unknown key and for a
-- total voided with none after it (the job was called off). A replaced total that was paid anyway still shows its receipt.
create function public.quick_pay_view(p_key text) returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
      'state', x.state,
      'name', i.name,
      'day', i.due_on,
      'number', i.number,
      'amount_cents', i.amount_cents,
      'balance_cents', t.balance_cents,
      'paid_at', case when x.state = 'paid' and l.method = 'card' then l.succeeded_at end,
      'paid_on', case when x.state = 'paid' then l.received_on end,
      'method', case when x.state = 'paid' then l.method end,
      'refunded_cents', t.refunded_cents)
  from public.invoices i
  cross join lateral public.invoice_totals(i.id) t
  cross join lateral (
    select case
      when t.processing_cents > 0 then 'processing'
      when t.received_cents - t.reversed_cents > 0 and t.balance_cents = 0 then 'paid'
      when i.status = 'open' then 'open'
      when exists (select 1 from public.invoices o where o.job_id = i.job_id and o.contract_id is null and o.status <> 'void') then 'replaced'
    end as state) x
  left join lateral (
    select p.method, p.succeeded_at, p.received_on from public.payments p
    where p.invoice_id = i.id and p.status = 'succeeded' order by p.succeeded_at desc limit 1) l on true
  where i.link_key = p_key and x.state is not null;
$$;
revoke execute on function public.quick_pay_view(text) from public, anon, authenticated;
grant execute on function public.quick_pay_view(text) to service_role;
