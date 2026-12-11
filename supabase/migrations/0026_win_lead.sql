-- 0026 · Win: one lead makes exactly one job (10 Dec 2026). Spec: 2026-12-10-phase-2-leads-crm-design.md §6.
-- The lead row is locked first, so two Wins at once queue up: the second finds the job the first made and returns
-- it (jobs_lead_id_unique backs this up). A homeowner invite is created only while homeowner email is on; with it
-- off the request is held on the lead, and release_held_invite turns it into a normal invitation later (Chris,
-- 10 Dec 2026: nothing leaves from an unapproved address, and no expiry clock starts while it waits).

create function public.win_lead(p_lead uuid, p_job_name text, p_invite_email text default null, p_invite_token text default null) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.leads;
  v_job uuid;
  v_name text;
  v_email text := nullif(lower(btrim(p_invite_email)), '');
begin
  perform public.require_org_staff();
  select * into v from public.leads where id = p_lead for update;
  if not found then
    raise exception 'Lead not found' using errcode = 'P0002';
  end if;
  select id into v_job from public.jobs where lead_id = p_lead;
  if v_job is not null then
    return v_job;
  end if;
  if v.stage = 'lost' then
    raise exception 'A lost lead can''t be won. Reopen it first.' using errcode = '22023';
  end if;

  insert into public.jobs (name, status, property_id, customer_id, lead_id)
    values (btrim(p_job_name), 'pre_construction', v.property_id, v.customer_id, p_lead)
    returning id into v_job;
  update public.files set job_id = v_job where lead_id = p_lead;
  update public.leads
    set stage = 'won', stage_entered_at = now(), won_at = now(), next_step = null, next_step_due = null
    where id = p_lead;
  perform public.log_lead(p_lead, 'stage', 'Won · job ' || btrim(p_job_name) || ' created');

  if v_email is not null then
    select display_name into v_name from public.customers where id = v.customer_id;
    if (select homeowner_messages_enabled from public.company_lead_settings) then
      perform public.create_invitation_with_email(v_email, v_name, 'homeowner', p_invite_token, now() + interval '7 days', v_job);
      perform public.log_lead(p_lead, 'system', 'Homeowner portal invite sent to ' || v_email);
    else
      update public.leads set invite_email = v_email, invite_held_at = now() where id = p_lead;
      perform public.log_lead(p_lead, 'system', 'Homeowner portal invite held until email is on');
    end if;
  end if;
  return v_job;
end;
$$;

-- Turns a held invite into a normal invitation once homeowner email is on; null when nothing is held (any more).
create function public.release_held_invite(p_lead uuid, p_token text) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.leads;
  v_job uuid;
  v_name text;
  v_id uuid;
begin
  perform public.require_org_staff();
  if not (select homeowner_messages_enabled from public.company_lead_settings) then
    raise exception 'Turn on messages to homeowners first' using errcode = '22023';
  end if;
  select * into v from public.leads where id = p_lead for update;
  if not found then
    raise exception 'Lead not found' using errcode = 'P0002';
  end if;
  if v.invite_held_at is null then
    return null;
  end if;
  select id into v_job from public.jobs where lead_id = p_lead;
  select display_name into v_name from public.customers where id = v.customer_id;
  v_id := public.create_invitation_with_email(v.invite_email, v_name, 'homeowner', p_token, now() + interval '7 days', v_job);
  update public.leads set invite_held_at = null where id = p_lead;
  perform public.log_lead(p_lead, 'system', 'Homeowner portal invite sent to ' || v.invite_email);
  return v_id;
end;
$$;

revoke execute on function public.win_lead(uuid, text, text, text), public.release_held_invite(uuid, text) from public, anon;
grant execute on function public.win_lead(uuid, text, text, text), public.release_held_invite(uuid, text) to authenticated;
