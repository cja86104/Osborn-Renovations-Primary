-- 0045 · Homeowners initial the warranty (Chris, 26 Dec 2026). The warranty comes from Settings · Terms, not from the
-- contract template, so it had no "Initial here" of its own. prepare_contract (0044) now freezes it as the contract's
-- last section (key 'warranty'), always marked for initials: finish_contract_send then asks every homeowner for them
-- and sign_document refuses without them, as for any marked section. Everything else in the function is 0044's, and
-- contracts already sent keep the document they were sent with.

create or replace function public.prepare_contract(p_contract uuid) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.contracts;
  v_job public.jobs;
  v_lead public.leads;
  v_settings public.company_settings;
  v_proposal public.proposals;
  v_acceptance public.proposal_acceptances;
  v_version public.estimate_versions;
  v_template public.contract_template_versions;
  v_source jsonb;
  v_pick jsonb;
  v_kind text;
  v_price_view text;
  v_warranty text;
  v_payment_terms text;
  v_identifiers jsonb;
  v_in_person_by uuid;
  v_in_person_at timestamptz;
  v_total bigint;
  v_row jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_sum bigint := 0;
  v_name text;
  v_amount bigint;
  v_due_kind text;
  v_due_on date;
  v_stage text;
  v_start date;
  v_finish date;
  v_signer jsonb;
  v_signers jsonb := '[]'::jsonb;
  v_email text;
  v_emails text[] := '{}';
  v_include_insurance boolean;
  v_partner_ids uuid[] := '{}';
  v_partners jsonb;
  v_sections jsonb;
  v_number integer;
  v_revision uuid;
  v_text text;
begin
  perform public.require_estimate_staff();
  v := public.lock_contract(p_contract);
  if v.status in ('signed', 'executed', 'cancelled') then
    raise exception 'This contract can''t be changed now.' using errcode = '22023';
  end if;
  select * into v_job from public.jobs where id = v.job_id;
  select * into v_lead from public.leads where id = v_job.lead_id;
  select * into v_settings from public.company_settings where id;

  -- A revision left preparing by a Send that never finished is dropped (it has no requests and no PDF).
  update public.contracts set current_revision_id = null
    where id = v.id and current_revision_id in (select id from public.contract_revisions where contract_id = v.id and status = 'preparing');
  delete from public.contract_revisions where contract_id = v.id and status = 'preparing';

  -- The price: the accepted proposal, else a saved version with an option per choice section agreed in person.
  select * into v_proposal from public.proposals where lead_id = v_lead.id and status = 'accepted';
  v_source := nullif(v.draft -> 'source', 'null'::jsonb);
  if v_proposal.id is not null then
    if v_source is not null then
      raise exception 'This job''s price comes from its accepted proposal.' using errcode = '22023';
    end if;
    select * into v_acceptance from public.proposal_acceptances where proposal_id = v_proposal.id;
    select * into v_version from public.estimate_versions where id = v_proposal.version_id;
    v_kind := 'proposal';
    v_pick := jsonb_build_object('picks', v_acceptance.picks, 'prices', v_acceptance.section_prices, 'total', v_acceptance.total_cents);
    v_price_view := v_proposal.price_view;
    v_warranty := v_proposal.warranty_terms;
    v_payment_terms := v_proposal.payment_terms;
    v_identifiers := v_proposal.identifiers;
  else
    if v_source is null then
      raise exception 'Pick the estimate version and options agreed.' using errcode = '22023';
    end if;
    select ev.* into v_version from public.estimate_versions ev join public.estimates e on e.id = ev.estimate_id
      where ev.id::text = v_source ->> 'version' and e.lead_id = v_lead.id;
    if not found then
      raise exception 'That estimate version isn''t this job''s.' using errcode = '22023';
    end if;
    v_pick := public.proposal_pick_total(v_version.id, v_source -> 'picks');
    v_kind := 'in_person';
    v_price_view := 'option_totals';
    v_in_person_by := (v_source ->> 'by')::uuid;
    v_in_person_at := (v_source ->> 'at')::timestamptz;
    v_warranty := public.proposal_text(v_settings.warranty_terms);
    v_payment_terms := public.proposal_text(v_settings.payment_terms);
    v_identifiers := coalesce((select jsonb_agg(jsonb_build_object('label', i.label, 'value', i.value) order by i.sort_order, i.label)
      from public.company_identifiers i where i.show_on_documents), '[]'::jsonb);
  end if;
  v_total := (v_pick ->> 'total')::bigint;

  -- The payment schedule: 1–20 rows that add up to the total to the cent.
  if jsonb_array_length(coalesce(v.draft -> 'schedule', '[]'::jsonb)) not between 1 and 20 then
    raise exception 'Add the payment schedule (1 to 20 payments).' using errcode = '22023';
  end if;
  for v_row in select value from jsonb_array_elements(v.draft -> 'schedule') loop
    if jsonb_typeof(v_row) <> 'object' then
      raise exception 'Each payment needs a name, an amount and when it is due.' using errcode = '22023';
    end if;
    v_name := public.trim_whitespace(v_row ->> 'name');
    if char_length(coalesce(v_name, '')) not between 1 and 120 then
      raise exception 'Each payment needs a name (up to 120 characters).' using errcode = '22023';
    end if;
    if jsonb_typeof(v_row -> 'amount_cents') <> 'number' or (v_row ->> 'amount_cents') !~ '^\d{1,15}$'
       or (v_row ->> 'amount_cents')::bigint < 1 then
      raise exception 'Each payment needs an amount above $0.00.' using errcode = '22023';
    end if;
    v_amount := (v_row ->> 'amount_cents')::bigint;
    v_due_kind := v_row ->> 'due_kind';
    v_due_on := null;
    v_stage := null;
    if v_due_kind = 'on_date' then
      v_due_on := public.contract_draft_date(v_row -> 'due_on', 'A payment''s due date');
      if v_due_on is null then
        raise exception 'Give the date "%" is due.', v_name using errcode = '22023';
      end if;
    elsif v_due_kind = 'at_stage' then
      v_stage := public.trim_whitespace(v_row ->> 'stage');
      if char_length(coalesce(v_stage, '')) not between 1 and 120 then
        raise exception 'Describe the stage when "%" is due (up to 120 characters).', v_name using errcode = '22023';
      end if;
    elsif v_due_kind is distinct from 'on_signing' then
      raise exception 'Say when "%" is due.', v_name using errcode = '22023';
    end if;
    v_sum := v_sum + v_amount;
    v_rows := v_rows || jsonb_build_object('name', v_name, 'amount_cents', v_amount, 'due_kind', v_due_kind,
      'due_on', v_due_on::text, 'stage', v_stage);
  end loop;
  if v_sum <> v_total then
    raise exception '% to schedule.',
      case when v_sum < v_total then to_char((v_total - v_sum) / 100.0, 'FM$999,999,999,990.00') || ' left'
           else to_char((v_sum - v_total) / 100.0, 'FM$999,999,999,990.00') || ' over the total' end
      using errcode = '22023';
  end if;

  v_start := public.contract_draft_date(v.draft -> 'start_on', 'The start date');
  v_finish := public.contract_draft_date(v.draft -> 'finish_on', 'The finish date');
  if v_start is not null and v_finish is not null and v_finish < v_start then
    raise exception 'The finish date is before the start.' using errcode = '22023';
  end if;

  -- The homeowners who sign: 1–4, each with a name and their own email, none a staff or trade partner login.
  if jsonb_array_length(coalesce(v.draft -> 'signers', '[]'::jsonb)) not between 1 and 4 then
    raise exception 'Name one to four homeowners who sign.' using errcode = '22023';
  end if;
  for v_signer in select value from jsonb_array_elements(v.draft -> 'signers') loop
    v_name := public.trim_whitespace(v_signer ->> 'name');
    v_email := lower(btrim(v_signer ->> 'email'));
    if char_length(coalesce(v_name, '')) not between 1 and 120 or v_email is null
       or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
      raise exception 'Each homeowner who signs needs a name and an email.' using errcode = '22023';
    end if;
    if v_email = any (v_emails) then
      raise exception 'Each homeowner who signs needs their own email.' using errcode = '22023';
    end if;
    if exists (select 1 from auth.users u join public.profiles p on p.id = u.id
               where lower(u.email) = v_email and p.role <> 'homeowner') then
      raise exception 'That email belongs to a staff or trade partner login.' using errcode = '22023';
    end if;
    v_emails := v_emails || v_email;
    v_signers := v_signers || jsonb_build_object('name', v_name, 'email', v_email);
  end loop;

  v_include_insurance := coalesce((v.draft ->> 'include_insurance')::boolean, false);
  if v_include_insurance and (public.proposal_text(v_settings.insurer_name) is null
      or public.proposal_text(v_settings.insurer_policy_number) is null) then
    raise exception 'Add the insurer and policy number in Settings first.' using errcode = '22023';
  end if;

  -- Trade partners named: companies with someone on this job now, not removed.
  for v_text in select value from jsonb_array_elements_text(coalesce(v.draft -> 'trade_partner_ids', '[]'::jsonb)) loop
    if v_text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not exists (
         select 1 from public.job_members m join public.sub_companies s on s.id = m.sub_company_id
         where m.job_id = v_job.id and m.removed_at is null and s.id = v_text::uuid and s.status <> 'removed') then
      raise exception 'Pick trade partners from those on this job.' using errcode = '22023';
    end if;
    if not v_text::uuid = any (v_partner_ids) then
      v_partner_ids := v_partner_ids || v_text::uuid;
    end if;
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'trade', coalesce(s.trade, '')) order by s.name), '[]'::jsonb)
    into v_partners from public.sub_companies s where s.id = any (v_partner_ids);

  select * into v_template from public.contract_template_versions order by number desc limit 1;
  if not found then
    raise exception 'Save the contract template in Settings · Terms first.' using errcode = '22023';
  end if;

  -- The scope: each section with only the option agreed, the proposal's way (prices only, never cost).
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id,
      'name', s.name,
      'recommended_option_id', o.id,
      'options', jsonb_build_array(jsonb_build_object(
        'id', o.id,
        'name', o.name,
        'price_cents', o.price_cents,
        'includes', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'description', l.description,
            'allowance_cents', case when l.kind = 'allowance' then l.line_price_cents end) order by l.sort), '[]'::jsonb)
          from public.estimate_version_lines l where l.option_id = o.id),
        'lines', case when v_price_view = 'line_items' then (
          select coalesce(jsonb_agg(jsonb_build_object(
            'description', l.description, 'qty_milli', l.qty_milli, 'unit', l.unit, 'kind', l.kind,
            'price_cents', l.line_price_cents, 'special_order', l.special_order) order by l.sort), '[]'::jsonb)
          from public.estimate_version_lines l where l.option_id = o.id) end))
    ) order by s.sort), '[]'::jsonb)
    into v_sections
    from public.estimate_version_sections s
    join lateral (
      select o2.* from public.estimate_version_options o2
      where o2.section_id = s.id
        and (o2.id::text = (v_pick -> 'picks') ->> s.id::text
             or (select count(*) from public.estimate_version_options c where c.section_id = s.id) = 1)
      order by o2.sort limit 1
    ) o on true
    where s.version_id = v_version.id;

  select coalesce(max(number), 0) + 1 into v_number from public.contract_revisions where contract_id = v.id;
  insert into public.contract_revisions (contract_id, number, source_kind, proposal_id, version_id, in_person_by,
      in_person_at, picks, section_prices, total_cents, price_view, start_on, finish_on, include_insurance, signers,
      template_version_id, document)
    values (v.id, v_number, v_kind, case when v_kind = 'proposal' then v_proposal.id end, v_version.id, v_in_person_by,
      v_in_person_at, v_pick -> 'picks', v_pick -> 'prices', v_total, v_price_view, v_start, v_finish,
      v_include_insurance, v_signers, v_template.id,
      jsonb_build_object(
        'title', v_version.title,
        'address', (select nullif(concat_ws(', ', pr.address_line1, pr.city, pr.region), '')
                    from public.properties pr where pr.id = v_job.property_id),
        'price_view', v_price_view,
        'parties', jsonb_build_object(
          'company', jsonb_build_object(
            'legal_name', v_settings.legal_name,
            'address', nullif(concat_ws(', ', v_settings.address_line1, v_settings.address_line2, v_settings.city,
              v_settings.region, v_settings.postal_code), ''),
            'identifiers', v_identifiers,
            'insurer', case when v_include_insurance then jsonb_build_object(
              'name', public.proposal_text(v_settings.insurer_name),
              'policy', public.proposal_text(v_settings.insurer_policy_number)) end),
          'homeowners', v_signers),
        'sections', v_sections,
        'exclusions', v_version.exclusions,
        'total_cents', v_total,
        'schedule', v_rows,
        'start_on', v_start::text,
        'finish_on', v_finish::text,
        'trade_partners', v_partners,
        'terms', v_template.sections || case when v_warranty is null then '[]'::jsonb else jsonb_build_array(
          jsonb_build_object('key', 'warranty', 'title', 'Warranty', 'text', v_warranty, 'initial', true)) end,
        'warranty_terms', null,
        'payment_terms', v_payment_terms))
    returning id into v_revision;
  insert into public.contract_payment_items (revision_id, sort, name, amount_cents, due_kind, due_on, stage)
    select v_revision, (r.ord - 1)::smallint, r.value ->> 'name', (r.value ->> 'amount_cents')::bigint, r.value ->> 'due_kind',
      (r.value ->> 'due_on')::date, r.value ->> 'stage'
    from jsonb_array_elements(v_rows) with ordinality r (value, ord);
  return v_revision;
end;
$$;
