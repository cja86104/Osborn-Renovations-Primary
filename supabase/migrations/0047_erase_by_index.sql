-- 0047 · Erasing by the index (Chris's test run, 26 Dec 2026: "canceling statement due to statement timeout").
-- delete_customer (0031, last changed in 0038) wiped a customer's details from audit_log with one condition over every
-- table, which no index could answer, so each delete read the whole history and got slower as it grew. The same rows
-- are now found by audit_log_table_row_idx, and the one compound key by an index of its own. Nothing else changes.
-- delete_job (0046) also wipes the history of a contract draft it removes: the draft names the homeowners.

create index audit_log_proposal_recipients_idx on public.audit_log (split_part(row_id, ':', 1))
  where table_name = 'proposal_recipients';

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
  -- One row per thing, found by the index (0047): a single condition over every table here made Postgres read the
  -- whole history each time.
  update public.audit_log a set
      before = case when a.before is null then null else v_erased end,
      after = case when a.after is null then null else v_erased end
    from (
      select 'customers' as table_name, p_customer::text as row_id
      union all select 'properties', unnest(v_properties)::text
      union all select 'leads', unnest(v_leads)::text
      union all select 'lead_activities', unnest(v_activities)::text
      union all select 'site_visits', unnest(v_visits)::text
      union all select 'files', unnest(v_files || v_pdfs)::text
      union all select 'proposals', unnest(v_proposals)::text
      union all select 'proposal_acceptances', unnest(v_proposals)::text
      union all select 'proposal_events', unnest(v_events)::text
      union all select 'estimates', unnest(v_estimates)::text
      union all select 'estimate_versions', unnest(v_versions)::text
    ) k
    where a.table_name = k.table_name and a.row_id = k.row_id;
  -- Recipients are keyed '<proposal>:<person>'; audit_log_proposal_recipients_idx finds them by the proposal.
  update public.audit_log a set
      before = case when a.before is null then null else v_erased end,
      after = case when a.after is null then null else v_erased end
    from unnest(v_proposals) as p (id)
    where a.table_name = 'proposal_recipients' and split_part(a.row_id, ':', 1) = p.id::text;
  return v_paths;
end;
$$;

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
