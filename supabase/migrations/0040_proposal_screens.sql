-- 0040 · Proposal screens (Phase 3B, plan Tasks 7–8, 16 Dec 2026).
-- The proposal's JSON (proposal_view_json, 0039) carries its PDF's file id, so the homeowner page can offer the
-- download: the homeowner can't read the proposals table, and can_read_file decides the download itself.

create or replace function public.proposal_view_json(p_proposal uuid) returns jsonb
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
      'pdf_file_id', x.pdf_file_id,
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
