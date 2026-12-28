-- 0051 · Refunds, returned payments and disputes (Chris, 28 Dec 2026; Phase 5A Task 7; spec
-- docs/superpowers/specs/2026-12-27-phase-5a-payments-design.md §5, §7).
--
-- An owner refunds what a payment has left (start_refund). One paid online starts pending and is sent to Stripe by the
-- server, which records what Stripe says of it (record_refund_state); a check or cash is refunded by hand and only
-- recorded. A refund made in Stripe's own dashboard is recorded the same way, once per Stripe id. A bank payment that
-- comes back and a card dispute take the money off again (record_dispute), and a dispute won puts it back. None of
-- these change the payment itself: each is its own entry (0050).

alter table public.outbound_operations drop constraint outbound_operations_template_check;
alter table public.outbound_operations
  add constraint outbound_operations_template_check
  check (template in ('invitation', 'notification', 'visit_confirmation', 'visit_reminder', 'proposal_nudge', 'proposal',
    'contract_signing', 'contract_executed', 'invoice', 'payment_received', 'payment_failed', 'refund'));

-- What a payment has left: received, less what went back and what was or is being refunded. The same sum as
-- refundable_cents in invoice_payments_json (0050).
create function public.payment_refundable_cents(p_payment uuid) returns bigint
language sql stable security definer
set search_path = ''
as $$
  select case when p.status <> 'succeeded' then 0 else greatest(0, p.amount_cents
      - coalesce((select sum(case when x.kind = 'dispute_won' then -x.amount_cents else x.amount_cents end) from public.payment_reversals x where x.payment_id = p.id), 0)
      - coalesce((select sum(f.amount_cents) from public.refunds f where f.payment_id = p.id and f.status <> 'failed'), 0)) end
  from public.payments p where p.id = p_payment;
$$;
revoke execute on function public.payment_refundable_cents(uuid) from public, anon, authenticated;

-- One email per homeowner who signed, once a refund has gone. Holds no reason, reference or anything of Stripe's.
create function public.queue_refund_emails(p_refund uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not coalesce((select homeowner_messages_enabled from public.company_lead_settings), false) then
    return;
  end if;
  insert into public.outbound_operations (operation_key, channel, recipient, template, payload)
    select 'refund:' || f.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint || ':' || r.user_id, 'email',
      r.signer_email, 'refund', jsonb_build_object(
        'refund', f.id,
        'invoice', i.id,
        'number', i.number,
        'name', i.name,
        'method', p.method,
        'amountCents', f.amount_cents,
        'signerName', r.signer_name,
        'jobName', j.name,
        'companyName', coalesce(nullif(btrim(c.dba), ''), c.legal_name))
    from public.refunds f
    join public.payments p on p.id = f.payment_id
    join public.invoices i on i.id = p.invoice_id
    join public.jobs j on j.id = i.job_id
    join public.signing_requests r on r.document_kind = 'contract' and r.document_id = i.revision_id
      and r.signer_role = 'homeowner' and r.status = 'signed' and r.user_id is not null
    cross join public.company_settings c
    where f.id = p_refund and c.id;
end;
$$;
revoke execute on function public.queue_refund_emails(uuid) from public, anon, authenticated;

-- An owner refunds a payment, all or part of what it has left. The invoice's lock makes two at once take turns.
create function public.start_refund(p_payment uuid, p_amount_cents bigint, p_reason text, p_reference text default null) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.payments;
  v_reason text := public.trim_whitespace(p_reason);
  v_reference text := nullif(public.trim_whitespace(p_reference), '');
  v_left bigint;
  v_online boolean;
  v_id uuid;
begin
  if (select public.app_role()) is distinct from 'owner' then
    raise exception 'Only an owner can refund a payment.' using errcode = '42501';
  end if;
  select * into v from public.payments where id = p_payment;
  if not found then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  perform public.lock_invoice(v.invoice_id);
  select * into v from public.payments where id = p_payment for update;
  v_left := public.payment_refundable_cents(v.id);
  if v_left = 0 then
    raise exception 'There is nothing left to refund on this payment.' using errcode = '22023';
  end if;
  if p_amount_cents is null or p_amount_cents < 1 then
    raise exception 'Enter the amount to refund.' using errcode = '22023';
  end if;
  if p_amount_cents > v_left then
    raise exception 'That is more than this payment has left to refund.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_reason, '')) not between 1 and 500 then
    raise exception 'Say why it is refunded (up to 500 characters).' using errcode = '22023';
  end if;
  v_online := v.method in ('bank', 'card');
  if v_online then
    if v.stripe_payment_intent_id is null then
      raise exception 'Stripe hasn''t confirmed this payment''s details yet. Try again in a few minutes.' using errcode = '22023';
    end if;
    v_reference := null;
  elsif v_reference is null then
    raise exception 'Enter how it was given back, such as the check number.' using errcode = '22023';
  elsif char_length(v_reference) > 100 then
    raise exception 'Keep the reference to 100 characters.' using errcode = '22023';
  end if;
  insert into public.refunds (payment_id, amount_cents, reason, status, reference, created_by)
    values (v.id, p_amount_cents, v_reason, case when v_online then 'pending' else 'succeeded' end, v_reference, auth.uid())
    returning id into v_id;
  if not v_online then
    perform public.queue_refund_emails(v_id);
  end if;
  return jsonb_build_object('refund', v_id, 'online', v_online, 'amount_cents', p_amount_cents, 'intent', v.stripe_payment_intent_id);
end;
$$;
revoke execute on function public.start_refund(uuid, bigint, text, text) from public, anon;
grant execute on function public.start_refund(uuid, bigint, text, text) to authenticated;

-- What Stripe says of a refund (server key). p_refund is this app's own refund; without one, or when it already belongs
-- to another Stripe refund, the refund was made in Stripe and gets its own entry. p_stripe_refund is null only when
-- Stripe refused to make it. Moves forward only: pending, then succeeded or failed; Stripe can still fail one it had
-- called done. True when something changed.
create function public.record_refund_state(p_payment uuid, p_amount_cents bigint, p_status text, p_stripe_refund text default null, p_refund uuid default null)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.payments;
  v_invoice public.invoices;
  f public.refunds;
begin
  if p_status is null or p_status not in ('pending', 'succeeded', 'failed') then
    raise exception 'Unknown refund status' using errcode = '22023';
  end if;
  select * into v from public.payments where id = p_payment;
  if not found then
    return false;
  end if;
  if v.method not in ('bank', 'card') then
    raise exception 'Stripe knows nothing about a recorded payment' using errcode = '22023';
  end if;
  v_invoice := public.lock_invoice(v.invoice_id);
  if p_stripe_refund is not null then
    select * into f from public.refunds where stripe_refund_id = p_stripe_refund for update;
  end if;
  if f.id is null and p_refund is not null then
    select * into f from public.refunds where id = p_refund and payment_id = v.id and stripe_refund_id is null for update;
  end if;
  if f.id is null then
    if p_stripe_refund is null then
      return false;
    end if;
    insert into public.refunds (payment_id, amount_cents, reason, status, stripe_refund_id)
      values (v.id, p_amount_cents, 'Refunded in Stripe', p_status, p_stripe_refund)
      returning * into f;
  else
    if f.payment_id <> v.id or f.amount_cents is distinct from p_amount_cents then
      raise exception 'That refund is for another payment or amount' using errcode = '22023';
    end if;
    if f.status = p_status or f.status = 'failed' or p_status = 'pending' then
      -- Nothing newer about it; only its Stripe id may still be missing.
      if f.stripe_refund_id is null and p_stripe_refund is not null then
        update public.refunds set stripe_refund_id = p_stripe_refund where id = f.id;
        return true;
      end if;
      return false;
    end if;
    update public.refunds set status = p_status, stripe_refund_id = coalesce(stripe_refund_id, p_stripe_refund) where id = f.id;
  end if;
  if p_status = 'succeeded' then
    perform public.queue_refund_emails(f.id);
  elsif p_status = 'failed' then
    perform public.notify_invoice_owners('refund_failed',
      public.notification_title('A refund didn''t go through, invoice ' || v_invoice.number || ': ',
        v_invoice.name || ' · ' || (select name from public.jobs where id = v_invoice.job_id)), v_invoice);
  end if;
  return true;
end;
$$;
revoke execute on function public.record_refund_state(uuid, bigint, text, text, uuid) from public, anon, authenticated;
grant execute on function public.record_refund_state(uuid, bigint, text, text, uuid) to service_role;

-- Money Stripe took back (server key): a bank payment is returned, a card's is disputed. 'won' puts it back, and only
-- when it had been taken: an inquiry won never moved any. Once per Stripe dispute and kind; true when it is new.
create function public.record_dispute(p_payment uuid, p_dispute text, p_amount_cents bigint, p_outcome text) returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.payments;
  v_invoice public.invoices;
  v_taken public.payment_reversals;
  v_kind text;
  v_id uuid;
  v_what text;
begin
  if p_outcome is null or p_outcome not in ('taken', 'won') or p_dispute is null or p_amount_cents is null or p_amount_cents < 1 then
    raise exception 'Unknown dispute' using errcode = '22023';
  end if;
  select * into v from public.payments where id = p_payment;
  if not found then
    return false;
  end if;
  if v.method not in ('bank', 'card') then
    raise exception 'Stripe knows nothing about a recorded payment' using errcode = '22023';
  end if;
  v_invoice := public.lock_invoice(v.invoice_id);
  select * into v from public.payments where id = p_payment;
  if v.status <> 'succeeded' then
    raise exception 'Only a received payment can come back' using errcode = '22023';
  end if;
  select * into v_taken from public.payment_reversals where payment_id = v.id and stripe_id = p_dispute and kind in ('returned', 'disputed');
  if p_outcome = 'won' then
    if v_taken.id is null then
      return false;
    end if;
    v_kind := 'dispute_won';
  else
    v_kind := case v.method when 'bank' then 'returned' else 'disputed' end;
  end if;
  -- Never more than the payment, and a dispute won gives back exactly what was taken.
  insert into public.payment_reversals (payment_id, kind, amount_cents, stripe_id)
    values (v.id, v_kind, case when p_outcome = 'won' then v_taken.amount_cents else least(p_amount_cents, v.amount_cents) end, p_dispute)
    on conflict on constraint payment_reversals_once do nothing
    returning id into v_id;
  if v_id is null then
    return false;
  end if;
  perform public.void_if_contract_cancelled(v_invoice.id);
  v_what := v_invoice.name || ' · ' || (select name from public.jobs where id = v_invoice.job_id);
  perform public.notify_invoice_staff('payment_returned', public.notification_title(
    case v_kind when 'returned' then 'The bank returned a payment, invoice ' when 'disputed' then 'A card payment was disputed, invoice '
      else 'A dispute was won, invoice ' end || v_invoice.number || ': ', v_what), v_invoice);
  if v_kind = 'dispute_won' and (select t.overpaid_cents from public.invoice_totals(v_invoice.id) t) > 0 then
    perform public.notify_invoice_owners('payment_overpaid', public.notification_title('Refund needed, invoice ' || v_invoice.number || ' is overpaid: ', v_what), v_invoice);
  end if;
  return true;
end;
$$;
revoke execute on function public.record_dispute(uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.record_dispute(uuid, text, bigint, text) to service_role;

-- 0050's list, plus refunds under way: one Stripe never answered about every 5 minutes, one it has every 6 hours.
create or replace function public.payments_to_check(p_limit integer) returns setof uuid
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
         or exists (select 1 from public.refunds f where f.payment_id = x.id and f.status = 'pending'
             and greatest(f.created_at, coalesce(x.checked_at, f.created_at))
               < clock_timestamp() - case when f.stripe_refund_id is null then interval '4 minutes' else interval '6 hours' end)
      order by coalesce(x.checked_at, x.created_at), x.id
      limit greatest(0, least(coalesce(p_limit, 0), 100))
      for update skip locked
    ) due
    where p.id = due.id
    returning p.id;
$$;

-- 0050's check, plus refunds.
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
      'contract', 'contract_executed', 'invoice', 'payment_received', 'payment_failed', 'refund') then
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
  -- A refund sent (0051): unless it has failed since.
  if v_kind = 'refund' then
    return exists (select 1 from public.refunds f where f.id = v_id and f.status = 'succeeded');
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
