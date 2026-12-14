-- 0033 · Job work details and crew notes (Chris, 13 Dec 2026; spec docs/superpowers/specs/2026-12-13-job-work-details-design.md).
-- Work details: what the homeowner wants done, written by owner or office, read by everyone on the job (the job row's
-- own audience). Crew notes: site notes read by owner, office, crew lead, crew and trade partners on the job, never
-- the homeowner, so they live in their own table behind their own row rule. Only create_job, save_job and win_lead
-- write either, each in its one transaction. Lengths are counted in characters (char_length) after trimming all whitespace, as the app does.

-- ───────────────────────── 0 · Trimming as the app trims ─────────────────────────
-- btrim() strips only spaces; the app's trim() strips all whitespace (line breaks, tabs, no-break spaces). This strips
-- the same set, written out (not \s) so the database locale can't change it (as address_part, 0029), so text that is
-- only blank lines is empty here too and a value the app trimmed comes back unchanged.
create function public.trim_whitespace(p text) returns text
language sql immutable
set search_path = ''
as $$
  select regexp_replace(p, '^[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$', '', 'g')
$$;

-- ───────────────────────── 1 · Work details on the job ─────────────────────────
alter table public.jobs add column work_details text
  constraint jobs_work_details_length check (work_details is null or char_length(public.trim_whitespace(work_details)) between 1 and 4000);
-- No insert or update grant: only the functions below write it.

-- ───────────────────────── 2 · Crew notes ─────────────────────────
create table public.job_crew_notes (
  job_id uuid primary key references public.jobs (id) on delete cascade,
  body text not null constraint job_crew_notes_length check (char_length(public.trim_whitespace(body)) between 1 and 2000),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null
);
alter table public.job_crew_notes enable row level security;
revoke all on public.job_crew_notes from anon, authenticated;
grant select on public.job_crew_notes to authenticated;

-- True when the signed-in active user works on the job: crew lead, crew or a trade partner (theirs or their company's
-- membership), never the homeowner. Mirrors is_job_member (0002).
create function public.is_job_worker(p_job uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.app_role() is not null and exists (
    select 1 from public.job_members m
    where m.job_id = p_job and m.removed_at is null and m.job_role in ('crew_lead', 'crew', 'sub')
      and (m.user_id = auth.uid()
           or (m.sub_company_id is not null and m.sub_company_id = public.current_sub_company()))
  )
$$;
revoke execute on function public.is_job_worker(uuid) from public, anon;
grant execute on function public.is_job_worker(uuid) to authenticated;

-- is_org_staff() in a sub-select (once per query, 0029/0032); is_job_worker(job_id) answers per row.
create policy job_crew_notes_select on public.job_crew_notes for select to authenticated
  using ((select public.is_org_staff()) or public.is_job_worker(job_id));

-- Sets a job's crew notes: empty or blank removes them. Called only from create_job and save_job.
create function public.set_job_crew_notes(p_job uuid, p_notes text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_body text := nullif(public.trim_whitespace(p_notes), '');
begin
  if v_body is null then
    delete from public.job_crew_notes where job_id = p_job;
  else
    insert into public.job_crew_notes (job_id, body, updated_at, updated_by) values (p_job, v_body, now(), auth.uid())
      on conflict (job_id) do update set body = excluded.body, updated_at = excluded.updated_at, updated_by = excluded.updated_by
      where public.job_crew_notes.body is distinct from excluded.body;
  end if;
end;
$$;
revoke execute on function public.set_job_crew_notes(uuid, text) from public, anon, authenticated;

-- ───────────────────────── 3 · create_job and save_job carry both ─────────────────────────
drop function public.create_job(text, text, jsonb);
drop function public.save_job(uuid, text, text, jsonb);

-- As in 0029, plus work details and crew notes in the same transaction.
create function public.create_job(p_name text, p_status text, p_site jsonb, p_work_details text default null,
  p_crew_notes text default null) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_property uuid;
  v_job uuid;
  v_line1 text := nullif(btrim(p_site ->> 'address_line1'), '');
  v_line2 text := nullif(btrim(p_site ->> 'address_line2'), '');
  v_city text := nullif(btrim(p_site ->> 'city'), '');
  v_region text := nullif(btrim(p_site ->> 'region'), '');
  v_postal text := nullif(btrim(p_site ->> 'postal_code'), '');
  v_lat numeric := (p_site ->> 'site_lat')::numeric;
  v_lng numeric := (p_site ->> 'site_lng')::numeric;
  v_source text := nullif(p_site ->> 'site_pin_source', '');
begin
  perform public.require_org_staff();
  if coalesce(v_line1, v_line2, v_city, v_region, v_postal) is not null or v_lat is not null then
    insert into public.properties (address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source)
      values (v_line1, v_line2, v_city, v_region, v_postal, v_lat, v_lng, v_source)
      returning id into v_property;
  end if;
  insert into public.jobs (name, status, property_id, work_details)
    values (btrim(p_name), p_status, v_property, nullif(public.trim_whitespace(p_work_details), ''))
    returning id into v_job;
  perform public.set_job_crew_notes(v_job, p_crew_notes);
  return v_job;
end;
$$;
revoke execute on function public.create_job(text, text, jsonb, text, text) from public, anon;
grant execute on function public.create_job(text, text, jsonb, text, text) to authenticated;

-- As in 0028, plus work details and crew notes in the same transaction. The whole form is sent, so an empty or
-- missing value clears the field.
create function public.save_job(p_job uuid, p_name text, p_status text, p_site jsonb, p_work_details text default null,
  p_crew_notes text default null) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_property uuid;
  v_line1 text := nullif(btrim(p_site ->> 'address_line1'), '');
  v_line2 text := nullif(btrim(p_site ->> 'address_line2'), '');
  v_city text := nullif(btrim(p_site ->> 'city'), '');
  v_region text := nullif(btrim(p_site ->> 'region'), '');
  v_postal text := nullif(btrim(p_site ->> 'postal_code'), '');
  v_lat numeric := (p_site ->> 'site_lat')::numeric;
  v_lng numeric := (p_site ->> 'site_lng')::numeric;
  v_source text := nullif(p_site ->> 'site_pin_source', '');
begin
  perform public.require_org_staff();
  select property_id into v_property from public.jobs where id = p_job for update;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  update public.jobs set name = btrim(p_name), status = p_status, work_details = nullif(public.trim_whitespace(p_work_details), '')
    where id = p_job;
  perform public.set_job_crew_notes(p_job, p_crew_notes);
  if v_property is not null then
    update public.properties
      set address_line1 = v_line1, address_line2 = v_line2, city = v_city, region = v_region, postal_code = v_postal,
        site_lat = v_lat, site_lng = v_lng, site_pin_source = v_source
      where id = v_property;
  elsif coalesce(v_line1, v_line2, v_city, v_region, v_postal) is not null or v_lat is not null then
    insert into public.properties (address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source)
      values (v_line1, v_line2, v_city, v_region, v_postal, v_lat, v_lng, v_source)
      returning id into v_property;
    update public.jobs set property_id = v_property where id = p_job;
  end if;
  return v_property;
end;
$$;
revoke execute on function public.save_job(uuid, text, text, jsonb, text, text) from public, anon;
grant execute on function public.save_job(uuid, text, text, jsonb, text, text) to authenticated;

-- ───────────────────────── 4 · Win carries the lead's description ─────────────────────────
-- As in 0029, plus the new job's work details from the lead's "What's the job". Crew notes start empty.
create or replace function public.win_lead(p_lead uuid, p_job_name text, p_invite_email text default null, p_invite_token text default null) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.leads;
  v_job uuid;
  v_name text;
  v_email text := nullif(lower(btrim(p_invite_email)), '');
  v_cancelled integer;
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

  insert into public.jobs (name, status, property_id, customer_id, lead_id, work_details)
    values (btrim(p_job_name), 'pre_construction', v.property_id, v.customer_id, p_lead, nullif(public.trim_whitespace(v.description), ''))
    returning id into v_job;
  update public.files set job_id = v_job where lead_id = p_lead;
  update public.leads
    set stage = 'won', stage_entered_at = now(), won_at = now(), next_step = null, next_step_due = null
    where id = p_lead;
  perform public.log_lead(p_lead, 'stage', 'Won · job ' || btrim(p_job_name) || ' created');
  update public.site_visits set status = 'cancelled' where lead_id = p_lead and status = 'scheduled';
  get diagnostics v_cancelled = row_count;
  if v_cancelled > 0 then
    perform public.log_lead(p_lead, 'visit', 'Site visit cancelled: the lead was won');
  end if;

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

-- ───────────────────────── 5 · Audit ─────────────────────────
update public.audit_field_policy set columns = columns || array['work_details'] where table_name = 'jobs';
insert into public.audit_field_policy (table_name, columns, key_columns)
  values ('job_crew_notes', array['job_id', 'body', 'updated_at', 'updated_by'], array['job_id']);
create trigger audit_capture after insert or update or delete on public.job_crew_notes
  for each row execute function audit.capture();
