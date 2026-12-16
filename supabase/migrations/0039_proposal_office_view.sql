-- 0039 · The office reads a proposal the way the homeowner does, and the unsent-PDF sweep goes objects first
-- (Phase 3B, plan Task 6, 16 Dec 2026).
-- Send draws the PDF from the proposal it has just prepared, so owner and office need the homeowner's view of it.
-- The JSON is built in one place, proposal_view_json; proposal_for_homeowner keeps its checks and calls it, and
-- proposal_for_office (owner and office, any status, preparing included) calls it too. The shape is RawProposal,
-- read by shapeProposalView (app/lib/proposals.ts).

create function public.proposal_view_json(p_proposal uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  x public.proposals;
begin
  select * into x from public.proposals where id = p_proposal;
  return (
    select jsonb_build_object(
      'id', x.id,
      'status', x.status,
      'expired', public.proposal_expired(x.status, x.expires_on),
      'title', v.title,
      'customer_name', cu.display_name,
      'address', nullif(concat_ws(', ', pr.address_line1, pr.city, pr.region), ''),
      'version_number', v.number,
      'price_view', x.price_view,
      'exclusions', v.exclusions,
      'notes', v.notes,
      'payment_schedule', x.payment_schedule,
      'timing', x.timing,
      'warranty_terms', x.warranty_terms,
      'payment_terms', x.payment_terms,
      'identifiers', x.identifiers,
      'sent_at', x.sent_at,
      'expires_on', x.expires_on::text,
      'recommended_total_cents', v.price_cents,
      'low_total_cents', v.low_price_cents,
      'high_total_cents', v.high_price_cents,
      'newer_proposal_id', (select x.replaced_by where exists (
          select 1 from public.proposal_recipients r where r.proposal_id = x.replaced_by and r.user_id = auth.uid())),
      'acceptance', public.proposal_acceptance_json(x.id),
      'sections', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', s.id,
          'name', s.name,
          'recommended_option_id', s.recommended_option_id,
          'options', (
            select jsonb_agg(jsonb_build_object(
              'id', o.id,
              'name', o.name,
              'price_cents', o.price_cents,
              'includes', (
                select coalesce(jsonb_agg(jsonb_build_object(
                  'description', l.description,
                  'allowance_cents', case when l.kind = 'allowance' then l.line_price_cents end) order by l.sort), '[]'::jsonb)
                from public.estimate_version_lines l where l.option_id = o.id),
              'lines', case when x.price_view = 'line_items' then (
                select coalesce(jsonb_agg(jsonb_build_object(
                  'description', l.description, 'qty_milli', l.qty_milli, 'unit', l.unit, 'kind', l.kind,
                  'price_cents', l.line_price_cents, 'special_order', l.special_order) order by l.sort), '[]'::jsonb)
                from public.estimate_version_lines l where l.option_id = o.id) end
            ) order by o.sort)
            from public.estimate_version_options o where o.section_id = s.id)
        ) order by s.sort)
        from public.estimate_version_sections s where s.version_id = v.id), '[]'::jsonb))
    from public.estimate_versions v
    join public.customers cu on cu.id = x.customer_id
    join public.leads l on l.id = x.lead_id
    left join public.properties pr on pr.id = l.property_id
    where v.id = x.version_id);
end;
$$;
revoke execute on function public.proposal_view_json(uuid) from public, anon, authenticated;

create or replace function public.proposal_for_homeowner(p_proposal uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  x public.proposals := public.my_proposal(p_proposal);
begin
  return public.proposal_view_json(x.id);
end;
$$;

create function public.proposal_for_office(p_proposal uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  x public.proposals;
begin
  perform public.require_estimate_staff();
  select * into x from public.proposals where id = p_proposal;
  if not found then
    raise exception 'Proposal not found' using errcode = 'P0002';
  end if;
  return public.proposal_view_json(x.id);
end;
$$;
revoke execute on function public.proposal_for_office(uuid) from public, anon;
grant execute on function public.proposal_for_office(uuid) to authenticated;

-- The cron's sweep of unsent proposals, objects first (as sweepAbandonedLeadUploads): sweep_preparing_proposals
-- removes preparing proposals over an hour old and now only lists the estimate PDFs no proposal points to; the
-- server removes their stored objects, then forget_swept_proposal_pdfs removes those records. Before 0039 the
-- records went first, and a failed object removal would have left objects with nothing pointing to them.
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
      and not exists (select 1 from public.proposals x where x.pdf_file_id = f.id);
  return v_paths;
end;
$$;

create function public.forget_swept_proposal_pdfs(p_paths text[]) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.files f
    where f.path = any (p_paths) and f.document_kind = 'estimate' and f.mime_type = 'application/pdf'
      and f.created_at < now() - interval '1 hour'
      and not exists (select 1 from public.proposals x where x.pdf_file_id = f.id);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.forget_swept_proposal_pdfs(text[]) from public, anon, authenticated;
grant execute on function public.forget_swept_proposal_pdfs(text[]) to service_role;
