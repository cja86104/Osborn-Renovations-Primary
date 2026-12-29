-- 0052 · Nothing more is due once a contract is cancelled (Phase 5A review, 28 Dec 2026; spec
-- docs/superpowers/specs/2026-12-27-phase-5a-payments-design.md §7.12).
--
-- Cancelling keeps an invoice that has money on it. When only part of it had been paid, the rest was still counted as
-- owed and overdue, while nobody could pay it, record a check on it or void it. Now such an invoice asks for no more
-- than what was kept. A payment already on its way still counts against the whole amount until it lands or fails.

-- 0050's one definition of a balance, with a cancelled contract's invoices asking for nothing more.
create or replace function public.invoice_totals(p_invoice uuid)
returns table (received_cents bigint, reversed_cents bigint, refunded_cents bigint, processing_cents bigint, balance_cents bigint, overpaid_cents bigint)
language sql stable security definer
set search_path = ''
as $$
  select t.received, t.reversed, t.refunded, t.processing,
    greatest(0, d.due - (t.received - t.reversed)), greatest(0, t.received - t.reversed - t.refunded - d.due)
  from (
    select i.status, i.amount_cents, k.status = 'cancelled' as cancelled,
      coalesce((select sum(p.amount_cents) from public.payments p where p.invoice_id = i.id and p.status = 'succeeded'), 0)::bigint as received,
      coalesce((select sum(p.amount_cents) from public.payments p where p.invoice_id = i.id and p.status = 'processing'), 0)::bigint as processing,
      coalesce((select sum(case when x.kind = 'dispute_won' then -x.amount_cents else x.amount_cents end)
                from public.payment_reversals x join public.payments p on p.id = x.payment_id where p.invoice_id = i.id), 0)::bigint as reversed,
      coalesce((select sum(f.amount_cents) from public.refunds f join public.payments p on p.id = f.payment_id
                where p.invoice_id = i.id and f.status <> 'failed'), 0)::bigint as refunded
    from public.invoices i join public.contracts k on k.id = i.contract_id where i.id = p_invoice
  ) t
  cross join lateral (
    select case
      when t.status = 'void' then 0
      when t.cancelled and t.processing = 0 then least(t.amount_cents, t.received - t.reversed)
      else t.amount_cents
    end as due
  ) d;
$$;

-- 0050's names. Nothing left to pay without being paid in full is a cancelled contract's part-paid invoice.
create or replace function public.invoice_state(p_invoice public.invoices, p_received bigint, p_reversed bigint, p_refunded bigint, p_processing bigint,
  p_balance bigint, p_overpaid bigint) returns text
language sql stable security definer
set search_path = ''
as $$
  select case
    when p_overpaid > 0 then 'overpaid'
    when p_invoice.status in ('void', 'review') then p_invoice.status
    when p_processing > 0 then 'processing'
    when p_balance = 0 then case
      when p_refunded > 0 then 'refunded'
      when p_received - p_reversed < p_invoice.amount_cents then 'part_paid'
      else 'paid' end
    when p_invoice.due_on < public.company_today() then 'overdue'
    when p_received - p_reversed > 0 then 'part_paid'
    else 'sent'
  end;
$$;

-- 0050's invoice for every reader: paid is what was kept, up to the amount, not whatever isn't owed.
create or replace function public.invoice_money_json(p_invoice uuid, p_staff boolean) returns jsonb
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
      'paid_cents', case when i.status = 'void' then 0 else least(i.amount_cents, t.received_cents - t.reversed_cents) end,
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

create or replace function public.contract_paid_cents(p_revision uuid) returns bigint
language sql stable security definer
set search_path = ''
as $$
  select coalesce(sum(least(i.amount_cents, t.received_cents - t.reversed_cents)), 0)::bigint
  from public.invoices i cross join lateral public.invoice_totals(i.id) t
  where i.revision_id = p_revision and i.status <> 'void';
$$;
