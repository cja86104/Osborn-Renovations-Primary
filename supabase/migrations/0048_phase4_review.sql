-- 0048 · Phase 4 review (26 Dec 2026).
-- 1. Two homeowners signing at the same moment each saw the other as unsigned, so nobody told the owners the contract
--    was ready to countersign. signing_document_event (0044) now has them take turns.
-- 2. The clean-up of unsent proposal PDFs (0039) took any estimate PDF no proposal holds, so one filed on a job or
--    shared with a person would have gone after an hour. A PDF a Send left behind is on no job or lead and shared with
--    nobody. The contract clean-up (app/lib/contracts.server.ts) follows the same rule.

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
    -- Homeowners signing at the same moment take turns here: the later one then sees the earlier one's signature, so
    -- exactly one of them finds everyone signed and tells the owners.
    perform pg_advisory_xact_lock(hashtextextended('contract_signed:' || p_document, 0));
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

create or replace function public.sweep_preparing_proposals() returns text[]
language plpgsql security definer
set search_path = ''
as $$
declare
  v_paths text[];
begin
  delete from public.proposals where status = 'preparing' and created_at < now() - interval '1 hour';
  select coalesce(array_agg(f.path), '{}') into v_paths
    from public.files f
    where f.document_kind = 'estimate' and f.mime_type = 'application/pdf' and f.created_at < now() - interval '1 hour'
      and f.job_id is null and f.lead_id is null
      and not exists (select 1 from public.file_grants x where x.file_id = f.id)
      and not exists (select 1 from public.proposals x where x.pdf_file_id = f.id);
  return v_paths;
end;
$$;
