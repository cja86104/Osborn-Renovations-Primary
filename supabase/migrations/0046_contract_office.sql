-- 0046 · Office contract screens (Chris, 26 Dec 2026; Phase 4 Task 11, locked mockup Panels).
-- 1. Resend for one person: the Contract card's Resend email emails the signer it is beside, and Resend beside a
--    signed copy emails that homeowner again. send_contract_emails (0044) emails everyone still waiting.
-- 2. delete_job (0018) knows contracts: a job whose contract was only ever a draft goes with its draft; once a
--    contract was sent it is a record, so the job stays.

create function public.resend_signing_email(p_request uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_request public.signing_requests;
  v_rev public.contract_revisions;
  v public.contracts;
begin
  perform public.require_estimate_staff();
  select * into v_request from public.signing_requests where id = p_request and document_kind = 'contract';
  if not found then
    raise exception 'Contract not found' using errcode = 'P0002';
  end if;
  select * into v_rev from public.contract_revisions where id = v_request.document_id;
  v := public.lock_contract(v_rev.contract_id);
  select * into v_request from public.signing_requests where id = p_request;
  if v_request.signer_role <> 'homeowner' then
    raise exception 'Only homeowners sign from an email.' using errcode = '22023';
  end if;
  if v.status <> 'sent' or v.current_revision_id is distinct from v_rev.id or v_request.status <> 'pending' then
    raise exception 'They don''t need to sign this contract now.' using errcode = '22023';
  end if;
  if not coalesce((select homeowner_messages_enabled from public.company_lead_settings), false) then
    raise exception 'Homeowner emails are off.' using errcode = '22023';
  end if;
  if exists (select 1 from public.outbound_operations o
             where o.operation_key like 'contract:' || p_request || ':%' and o.status in ('pending', 'sending')) then
    raise exception 'Their email is already on its way.' using errcode = '22023';
  end if;
  insert into public.outbound_operations (operation_key, channel, recipient, template, payload)
    select 'contract:' || v_request.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint, 'email',
      v_request.signer_email, 'contract_signing', jsonb_build_object(
        'key', v_request.link_key,
        'companyName', coalesce(nullif(btrim(c.dba), ''), c.legal_name),
        'signerName', v_request.signer_name,
        'title', v_rev.document ->> 'title',
        'revision', v_rev.number)
    from public.company_settings c where c.id;
end;
$$;
revoke execute on function public.resend_signing_email(uuid) from public, anon;
grant execute on function public.resend_signing_email(uuid) to authenticated;

create function public.resend_contract_copy(p_delivery uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_delivery public.document_deliveries;
  v_rev public.contract_revisions;
begin
  perform public.require_estimate_staff();
  select * into v_delivery from public.document_deliveries where id = p_delivery and document_kind = 'contract' and channel = 'email';
  if not found then
    raise exception 'Contract not found' using errcode = 'P0002';
  end if;
  select * into v_rev from public.contract_revisions where id = v_delivery.document_id;
  perform public.lock_contract(v_rev.contract_id);
  if not coalesce((select homeowner_messages_enabled from public.company_lead_settings), false) then
    raise exception 'Homeowner emails are off.' using errcode = '22023';
  end if;
  if exists (select 1 from public.outbound_operations o
             where o.operation_key like 'contract_executed:' || p_delivery || ':%' and o.status in ('pending', 'sending')) then
    raise exception 'Their copy is already on its way.' using errcode = '22023';
  end if;
  update public.document_deliveries set status = 'queued', updated_at = clock_timestamp() where id = p_delivery;
  insert into public.outbound_operations (operation_key, channel, recipient, template, payload)
    select 'contract_executed:' || p_delivery || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint, 'email',
      v_delivery.recipient_email, 'contract_executed', jsonb_build_object(
        'delivery', p_delivery,
        'companyName', coalesce(nullif(btrim(c.dba), ''), c.legal_name),
        'title', v_rev.document ->> 'title',
        'path', '/portal/contracts')
    from public.company_settings c where c.id;
end;
$$;
revoke execute on function public.resend_contract_copy(uuid) from public, anon;
grant execute on function public.resend_contract_copy(uuid) to authenticated;

create or replace function public.delete_job(p_job uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_status text;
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
  delete from public.contracts where job_id = p_job;
  delete from public.jobs where id = p_job;
end;
$$;
