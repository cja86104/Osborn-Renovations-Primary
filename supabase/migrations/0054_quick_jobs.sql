-- 0054 · Quick jobs (Chris, 29 Dec 2026; Phase 5B Task 2; spec docs/superpowers/specs/2026-12-29-phase-5b-quick-jobs-design.md
-- §5–§9).
--
-- Owner and office make a quick job, move it, call it off and see its card. Whoever is going (an active crew lead or
-- crew member of the job) also sets its total and shows the customer the code, and sees that job's address, customer,
-- time, total and whether it is paid, and no other money. A total never changes in place: setting another voids the
-- old invoice, whose link stops working, and makes a new one. Nothing changes under an open payment page or once money
-- is received; the server closes the page first (quick_live_payment). While a page is open the server asks Stripe about
-- it, at most every 3 seconds however many screens wait (claim_payment_check), and notes a declined card for them all.
-- Lock order as 0050: job, invoice, payment.

-- ───────────────────────── 1 · Asking Stripe while someone waits ─────────────────────────
create table public.quick_payment_checks (
  payment_id uuid primary key references public.payments (id) on delete cascade,
  asked_at timestamptz not null default clock_timestamp(),
  declined boolean not null default false
);
alter table public.quick_payment_checks enable row level security;
alter table public.quick_payment_checks force row level security;
revoke all on public.quick_payment_checks from anon, authenticated;
revoke insert, update, truncate on public.quick_payment_checks from service_role;

-- True when it is this caller's turn to ask Stripe about a quick job's payment that is under way (server key).
create function public.claim_payment_check(p_payment uuid) returns boolean
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.quick_payment_checks as k (payment_id)
    select p.id from public.payments p join public.invoices i on i.id = p.invoice_id
    where p.id = p_payment and i.contract_id is null and p.status in ('started', 'processing')
    on conflict (payment_id) do update set asked_at = clock_timestamp()
      where k.asked_at < clock_timestamp() - interval '3 seconds';
  return found;
end;
$$;
revoke execute on function public.claim_payment_check(uuid) from public, anon, authenticated;
grant execute on function public.claim_payment_check(uuid) to service_role;

-- Whether the last card tried on the open page was declined (server key). The page stays open for another card, so
-- this isn't an end to the payment.
create function public.note_payment_declined(p_payment uuid, p_declined boolean) returns void
language sql security definer
set search_path = ''
as $$
  update public.quick_payment_checks set declined = coalesce(p_declined, false)
    where payment_id = p_payment and declined is distinct from coalesce(p_declined, false);
$$;
revoke execute on function public.note_payment_declined(uuid, boolean) from public, anon, authenticated;
grant execute on function public.note_payment_declined(uuid, boolean) to service_role;

-- ───────────────────────── 2 · Who, and what they see (internal) ─────────────────────────
-- Owner or office, or an active crew lead or crew member on the job; only for a quick job.
create function public.can_take_payment(p_job uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  -- A disabled person has no role: null must read as no, or the check would let them through.
  select exists (select 1 from public.quick_jobs where job_id = p_job)
    and (public.is_org_staff() or (coalesce(public.app_role() in ('crew_lead', 'crew'), false) and exists (
      select 1 from public.job_members m where m.job_id = p_job and m.user_id = auth.uid() and m.removed_at is null)));
$$;
revoke execute on function public.can_take_payment(uuid) from public, anon, authenticated;

create function public.require_payment_taker(p_job uuid) returns void
language plpgsql stable
set search_path = ''
as $$
begin
  if not public.can_take_payment(p_job) then
    raise exception 'You''re not on this job.' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function public.require_payment_taker(uuid) from public, anon, authenticated;

-- The payment under way on an invoice and whether its last card was declined.
create function public.quick_payment_under_way(p_invoice uuid) returns table (payment uuid, declined boolean)
language sql stable security definer
set search_path = ''
as $$
  select p.id, p.status = 'started' and coalesce(k.declined, false)
  from public.payments p left join public.quick_payment_checks k on k.payment_id = p.id
  where p.invoice_id = p_invoice and p.status in ('started', 'processing');
$$;
revoke execute on function public.quick_payment_under_way(uuid) from public, anon, authenticated;

-- A quick job as the person going sees it: no fee, refund, reference, email or other job.
create function public.quick_take_json(p_job uuid, p_with_key boolean) returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
      'job_id', j.id,
      'name', j.name,
      'scheduled_at', q.scheduled_at,
      'called_off', q.called_off_at is not null,
      'customer_name', u.display_name,
      'customer_phone', u.phone,
      'address', jsonb_build_object('line1', h.address_line1, 'line2', h.address_line2, 'city', h.city, 'region', h.region, 'postal_code', h.postal_code),
      'total', (
        select v.view - array['name', 'day', 'number', 'refunded_cents']
          || jsonb_build_object('invoice', i.id) || case when p_with_key then jsonb_build_object('key', i.link_key) else '{}'::jsonb end
        from public.invoices i cross join lateral (select public.quick_pay_view(i.link_key) as view) v
        where i.job_id = j.id and i.contract_id is null and i.status <> 'void'))
  from public.quick_jobs q
  join public.jobs j on j.id = q.job_id
  left join public.customers u on u.id = j.customer_id
  left join public.properties h on h.id = j.property_id
  where q.job_id = p_job;
$$;
revoke execute on function public.quick_take_json(uuid, boolean) from public, anon, authenticated;

-- Whoever is going, but the person acting.
create function public.notify_quick_job_crew(p_job uuid, p_kind text, p_title text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_recipient uuid;
begin
  for v_recipient in
    select m.user_id from public.job_members m join public.profiles x on x.id = m.user_id
    where m.job_id = p_job and m.removed_at is null and m.job_role in ('crew_lead', 'crew') and x.status = 'active'
      and m.user_id is distinct from auth.uid()
  loop
    perform public.notify(v_recipient, p_kind, p_title, null, '/field?job=' || p_job, 'job', p_job);
  end loop;
end;
$$;
revoke execute on function public.notify_quick_job_crew(uuid, text, text) from public, anon, authenticated;

-- 0053's page, plus the payment under way (for the server, which asks Stripe about it and never shows it) and a decline.
create or replace function public.quick_pay_view(p_key text) returns jsonb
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
      'refunded_cents', t.refunded_cents,
      'live_payment', w.payment,
      'declined', coalesce(w.declined, false))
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
  left join lateral public.quick_payment_under_way(i.id) w on true
  where i.link_key = p_key and x.state is not null;
$$;

-- ───────────────────────── 3 · The total ─────────────────────────
-- Sets a quick job's total. p_replaces is the invoice the person was looking at (none: they saw no total); when that
-- isn't the live one any more, somebody else set it, and they are told instead of it being replaced unseen.
create function public.set_quick_total(p_job uuid, p_total_cents bigint, p_replaces uuid default null) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.invoices;
  v_name text;
begin
  perform public.require_payment_taker(p_job);
  -- Stripe's own limits.
  if p_total_cents is null or p_total_cents not between 50 and 99999999 then
    raise exception 'Enter a total between $0.50 and $999,999.99.' using errcode = '22023';
  end if;
  select name into v_name from public.jobs where id = p_job for update;
  if exists (select 1 from public.quick_jobs where job_id = p_job and called_off_at is not null) then
    return jsonb_build_object('ok', false, 'reason', 'called_off');
  end if;
  select * into v from public.invoices where job_id = p_job and contract_id is null and status <> 'void' for update;
  if found then
    if public.invoice_kept_cents(v.id) > 0 or exists (select 1 from public.payments where invoice_id = v.id and status = 'processing') then
      return jsonb_build_object('ok', false, 'reason', 'paid');
    end if;
    if v.amount_cents = p_total_cents then
      return jsonb_build_object('ok', true, 'invoice', v.id);
    end if;
    if v.id is distinct from p_replaces then
      return jsonb_build_object('ok', false, 'reason', 'changed');
    end if;
    if exists (select 1 from public.payments where invoice_id = v.id and status = 'started') then
      return jsonb_build_object('ok', false, 'reason', 'paying');
    end if;
    update public.invoices set status = 'void', voided_by = auth.uid(), voided_at = clock_timestamp(), void_reason = 'Total changed' where id = v.id;
  elsif p_replaces is not null then
    return jsonb_build_object('ok', false, 'reason', 'changed');
  end if;
  -- Numbers are given out one at a time, in order (0049).
  perform pg_advisory_xact_lock(hashtextextended('invoice_number', 0));
  insert into public.invoices (number, job_id, name, amount_cents, status, send_when_ready, due_on, sent_by, sent_at, link_key)
    values (coalesce((select max(number) from public.invoices), 1000) + 1, p_job, rtrim(left(btrim(v_name), 120)), p_total_cents, 'open', false,
      public.company_today(), auth.uid(), clock_timestamp(),
      replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
    returning * into v;
  return jsonb_build_object('ok', true, 'invoice', v.id);
end;
$$;
revoke execute on function public.set_quick_total(uuid, bigint, uuid) from public, anon;
grant execute on function public.set_quick_total(uuid, bigint, uuid) to authenticated;

-- The payment whose page is open, which the server closes before the total changes or the job is called off.
create function public.quick_live_payment(p_job uuid) returns uuid
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform public.require_payment_taker(p_job);
  return (select p.id from public.payments p join public.invoices i on i.id = p.invoice_id
          where i.job_id = p_job and i.contract_id is null and i.status = 'open' and p.status = 'started');
end;
$$;
revoke execute on function public.quick_live_payment(uuid) from public, anon;
grant execute on function public.quick_live_payment(uuid) to authenticated;

-- ───────────────────────── 4 · Make, move, call off (owner and office) ─────────────────────────
create function public.create_quick_job(
  p_name text, p_site jsonb, p_scheduled_at timestamptz, p_going uuid[], p_total_cents bigint default null,
  p_work_details text default null, p_crew_notes text default null,
  p_customer uuid default null, p_customer_name text default null, p_phone text default null, p_email text default null
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_name text := public.trim_whitespace(p_name);
  v_job uuid;
  v_person uuid;
begin
  perform public.require_org_staff();
  if char_length(coalesce(v_name, '')) not between 1 and 120 then
    raise exception 'Say what''s wrong (up to 120 characters).' using errcode = '22023';
  end if;
  if nullif(btrim(p_site ->> 'address_line1'), '') is null then
    raise exception 'Add the street address, so whoever goes can find it.' using errcode = '22023';
  end if;
  if p_scheduled_at is null then
    raise exception 'Pick a day and time.' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(p_going) g (id)
    where not exists (select 1 from public.profiles x where x.id = g.id and x.status = 'active' and x.role in ('crew_lead', 'crew'))) then
    raise exception 'Only active crew can be sent.' using errcode = '22023';
  end if;
  v_job := public.create_job(v_name, 'scheduled', p_site, p_work_details, p_crew_notes, p_customer, p_customer_name, p_phone, p_email);
  insert into public.quick_jobs (job_id, scheduled_at) values (v_job, p_scheduled_at);
  for v_person in select distinct g.id from unnest(p_going) g (id) loop
    perform public.add_job_member(v_job, v_person);
  end loop;
  if p_total_cents is not null then
    perform public.set_quick_total(v_job, p_total_cents);
  end if;
  return v_job;
end;
$$;
revoke execute on function public.create_quick_job(text, jsonb, timestamptz, uuid[], bigint, text, text, uuid, text, text, text) from public, anon;
grant execute on function public.create_quick_job(text, jsonb, timestamptz, uuid[], bigint, text, text, uuid, text, text, text) to authenticated;

-- Locks a quick job for a change by owner or office; refused once it is called off.
create function public.lock_quick_job(p_job uuid, p_called_off text) returns public.quick_jobs
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.quick_jobs;
begin
  perform public.require_estimate_staff();
  perform 1 from public.jobs where id = p_job for update;
  select * into v from public.quick_jobs where job_id = p_job for update;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v.called_off_at is not null then
    raise exception '%', p_called_off using errcode = '22023';
  end if;
  return v;
end;
$$;
revoke execute on function public.lock_quick_job(uuid, text) from public, anon, authenticated;

create function public.move_quick_job(p_job uuid, p_scheduled_at timestamptz) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.quick_jobs;
begin
  v := public.lock_quick_job(p_job, 'This job was called off.');
  if p_scheduled_at is null then
    raise exception 'Pick a day and time.' using errcode = '22023';
  end if;
  if v.scheduled_at = p_scheduled_at then
    return;
  end if;
  update public.quick_jobs set scheduled_at = p_scheduled_at where job_id = p_job;
  perform public.notify_quick_job_crew(p_job, 'quick_job_moved', public.notification_title(
    'Now ' || to_char(p_scheduled_at at time zone (select timezone from public.company_settings where id), 'Dy, Mon FMDD, FMHH12:MI AM') || ': ',
    (select name from public.jobs where id = p_job)));
end;
$$;
revoke execute on function public.move_quick_job(uuid, timestamptz) from public, anon;
grant execute on function public.move_quick_job(uuid, timestamptz) to authenticated;

-- Voids the unpaid total, so the customer's link stops working, and completes the job.
create function public.call_off_quick_job(p_job uuid, p_reason text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.invoices;
  v_reason text := public.trim_whitespace(p_reason);
begin
  perform public.lock_quick_job(p_job, 'This job was already called off.');
  if char_length(coalesce(v_reason, '')) not between 1 and 500 then
    raise exception 'Say why it is called off (up to 500 characters).' using errcode = '22023';
  end if;
  select * into v from public.invoices where job_id = p_job and contract_id is null and status <> 'void' for update;
  if found then
    if public.invoice_kept_cents(v.id) > 0 or exists (select 1 from public.payments where invoice_id = v.id and status = 'processing') then
      raise exception 'Money was received for this job, so it can''t be called off.' using errcode = '22023';
    end if;
    if exists (select 1 from public.payments where invoice_id = v.id and status = 'started') then
      raise exception 'The customer has the payment page open. Try again in a moment.' using errcode = '22023';
    end if;
    update public.invoices set status = 'void', voided_by = auth.uid(), voided_at = clock_timestamp(), void_reason = 'Job called off' where id = v.id;
  end if;
  update public.quick_jobs set called_off_at = clock_timestamp(), called_off_by = auth.uid(), called_off_reason = v_reason where job_id = p_job;
  update public.jobs set status = 'complete' where id = p_job and status <> 'complete';
  perform public.notify_quick_job_crew(p_job, 'quick_job_called_off',
    public.notification_title('Called off, don''t go: ', (select name from public.jobs where id = p_job)));
end;
$$;
revoke execute on function public.call_off_quick_job(uuid, text) from public, anon;
grant execute on function public.call_off_quick_job(uuid, text) to authenticated;

-- ───────────────────────── 5 · Reading ─────────────────────────
create function public.quick_job_for_taker(p_job uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform public.require_payment_taker(p_job);
  return public.quick_take_json(p_job, true);
end;
$$;
revoke execute on function public.quick_job_for_taker(uuid) from public, anon;
grant execute on function public.quick_job_for_taker(uuid) to authenticated;

-- Today: the caller's own quick jobs still to do, soonest first, without their links.
create function public.my_quick_jobs() returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if public.app_role() is null or public.app_role() not in ('crew_lead', 'crew') then
    raise exception 'Only crew have a Today list.' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(public.quick_take_json(q.job_id, false) order by q.scheduled_at, q.job_id), '[]'::jsonb)
    from public.quick_jobs q join public.jobs j on j.id = q.job_id
    where j.status <> 'complete' and exists (
      select 1 from public.job_members m where m.job_id = q.job_id and m.user_id = auth.uid() and m.removed_at is null));
end;
$$;
revoke execute on function public.my_quick_jobs() from public, anon;
grant execute on function public.my_quick_jobs() to authenticated;

-- The job panel's Quick job card (owner and office); null for any other job.
create function public.quick_job_card(p_job uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform public.require_estimate_staff();
  return (
    select jsonb_build_object(
      'job_id', q.job_id,
      'today', public.company_today(),
      'scheduled_at', q.scheduled_at,
      'customer_name', u.display_name,
      'going', (select coalesce(jsonb_agg(x.display_name order by x.display_name), '[]'::jsonb)
                from public.job_members m join public.profiles x on x.id = m.user_id
                where m.job_id = q.job_id and m.removed_at is null and m.job_role in ('crew_lead', 'crew')),
      'called_off', case when q.called_off_at is not null then jsonb_build_object('at', q.called_off_at, 'by', o.display_name, 'reason', q.called_off_reason) end,
      'total', (
        select public.invoice_money_json(i.id, true) || jsonb_build_object(
          'key', i.link_key,
          'set_by', b.display_name,
          'set_at', i.created_at,
          'live_payment', w.payment,
          'declined', coalesce(w.declined, false),
          'payments', public.invoice_payments_json(i.id, true))
        from public.invoices i
        left join public.profiles b on b.id = i.created_by
        left join lateral public.quick_payment_under_way(i.id) w on true
        where i.job_id = q.job_id and i.contract_id is null and i.status <> 'void'))
    from public.quick_jobs q
    join public.jobs j on j.id = q.job_id
    left join public.customers u on u.id = j.customer_id
    left join public.profiles o on o.id = q.called_off_by
    where q.job_id = p_job);
end;
$$;
revoke execute on function public.quick_job_card(uuid) from public, anon;
grant execute on function public.quick_job_card(uuid) to authenticated;

-- ───────────────────────── 6 · Records to keep ─────────────────────────
-- 0047's, plus quick jobs: call one off instead.
create or replace function public.delete_job(p_job uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_status text;
  v_contract uuid;
begin
  if not public.is_org_staff() then
    raise exception 'Only owner or office can delete a job' using errcode = '42501';
  end if;
  select status into v_status from public.jobs where id = p_job for update;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_status <> 'pre_construction'
    or exists (select 1 from public.job_members where job_id = p_job)
    or exists (select 1 from public.files where job_id = p_job)
    or exists (select 1 from public.invitations where job_id = p_job)
    or exists (select 1 from public.contracts where job_id = p_job and status <> 'draft')
    or exists (select 1 from public.quick_jobs where job_id = p_job)
  then
    raise exception 'Only an empty pre-construction job can be deleted' using errcode = '22023';
  end if;
  delete from public.contracts where job_id = p_job returning id into v_contract;
  -- The draft held the homeowners' names and emails. It was never sent, so its history keeps only that it existed.
  if v_contract is not null then
    update public.audit_log set
        before = case when before is null then null else jsonb_build_object('erased', true) end,
        after = case when after is null then null else jsonb_build_object('erased', true) end
      where table_name = 'contracts' and row_id = v_contract::text;
  end if;
  delete from public.jobs where id = p_job;
end;
$$;

-- 0050's check. A disabled homeowner, or one signed in by anything but an email link, has no role, and the empty answer
-- let them read and pay the invoice they had signed for by calling the database directly (found 29 Dec 2026).
create or replace function public.is_invoice_signer(p_invoice uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((select public.app_role()) = 'homeowner', false) and exists (
    select 1 from public.invoices i
    join public.signing_requests r on r.document_kind = 'contract' and r.document_id = i.revision_id
    where i.id = p_invoice and i.sent_at is not null and r.signer_role = 'homeowner' and r.status = 'signed' and r.user_id = auth.uid());
$$;
