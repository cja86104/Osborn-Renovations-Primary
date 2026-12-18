-- 0043 · The contract template (Phase 4, Chris 17 Dec 2026). Spec docs/superpowers/specs/2026-12-17-phase-4-contracts-design.md
-- §6, plan docs/superpowers/plans/2026-12-17-phase-4-contracts.md Task 4. Follows 0042 (customers on jobs), which was
-- applied to Osborn Testing on its own, so the contract work continues in new migrations.

-- ───────────────────────── The contract template ─────────────────────────
-- The company's own contract wording as sections, kept as frozen versions: Settings · Terms saves a new version, and a
-- contract keeps the version it was sent with. Owner edits; owner and office read; nobody writes the table directly.
-- A version can't change. It can be deleted only with the secret key (test cleanup) and only while no contract uses it
-- (the contract tables reference it, on delete restrict).
create table public.contract_template_versions (
  id uuid primary key default gen_random_uuid(),
  number integer not null unique constraint contract_template_versions_number check (number >= 1),
  -- [{"key": uuid, "title": text, "text": text, "initial": boolean}], checked by save_contract_template.
  sections jsonb not null constraint contract_template_versions_sections check (jsonb_typeof(sections) = 'array'),
  saved_by uuid default auth.uid() references auth.users (id) on delete set null,
  saved_at timestamptz not null default clock_timestamp()
);

create function public.refuse_template_version_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- The saver's login being deleted is the one change allowed (saved_by goes to null, nothing else moves).
  if (to_jsonb(old) ->> 'saved_by') is not null and (to_jsonb(new) ->> 'saved_by') is null
    and to_jsonb(new) - 'saved_by' = to_jsonb(old) - 'saved_by' then
    return new;
  end if;
  raise exception 'A saved template version can''t be changed' using errcode = '42501';
end;
$$;
revoke execute on function public.refuse_template_version_change() from public, anon, authenticated;
create trigger refuse_template_version_change before update on public.contract_template_versions
  for each row execute function public.refuse_template_version_change();

alter table public.contract_template_versions enable row level security;
alter table public.contract_template_versions force row level security;
revoke all on public.contract_template_versions from anon, authenticated;
grant select on public.contract_template_versions to authenticated;
create policy contract_template_versions_select on public.contract_template_versions for select to authenticated
  using ((select public.is_org_staff()));

create trigger audit_capture after insert or update or delete on public.contract_template_versions
  for each row execute function audit.capture();
insert into public.audit_field_policy (table_name, columns) values
  ('contract_template_versions', array['id', 'number', 'sections', 'saved_by', 'saved_at']);

-- Checks and tidies sections sent from Settings · Terms: 1–40 sections; title 1–120 characters; text 1–20,000;
-- initial true or false; a key is kept when it is a uuid the list doesn't repeat, else a new one is made. Internal.
create function public.contract_template_sections(p_sections jsonb) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_keys uuid[] := '{}';
  v jsonb;
  v_key uuid;
  v_title text;
  v_text text;
begin
  if p_sections is null or jsonb_typeof(p_sections) <> 'array' or jsonb_array_length(p_sections) = 0 then
    raise exception 'Add at least one section' using errcode = '22023';
  end if;
  if jsonb_array_length(p_sections) > 40 then
    raise exception 'A contract template can have up to 40 sections' using errcode = '22023';
  end if;
  for v in select value from jsonb_array_elements(p_sections) loop
    if jsonb_typeof(v) <> 'object' or jsonb_typeof(v -> 'initial') is distinct from 'boolean'
      or jsonb_typeof(v -> 'title') is distinct from 'string' or jsonb_typeof(v -> 'text') is distinct from 'string' then
      raise exception 'Each section needs a title, its text and whether it is initialled' using errcode = '22023';
    end if;
    v_title := public.trim_whitespace(v ->> 'title');
    v_text := public.trim_whitespace(replace(v ->> 'text', E'\r\n', E'\n'));
    if char_length(v_title) not between 1 and 120 then
      raise exception 'Give each section a title of up to 120 characters' using errcode = '22023';
    end if;
    if char_length(v_text) not between 1 and 20000 then
      raise exception 'Each section''s text must be 1 to 20,000 characters' using errcode = '22023';
    end if;
    v_key := null;
    if jsonb_typeof(v -> 'key') = 'string' and (v ->> 'key') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      v_key := (v ->> 'key')::uuid;
      if v_key = any (v_keys) then
        raise exception 'Two sections have the same key' using errcode = '22023';
      end if;
    end if;
    v_key := coalesce(v_key, gen_random_uuid());
    v_keys := v_keys || v_key;
    v_out := v_out || jsonb_build_array(jsonb_build_object('key', v_key, 'title', v_title, 'text', v_text, 'initial', (v ->> 'initial')::boolean));
  end loop;
  return v_out;
end;
$$;
revoke execute on function public.contract_template_sections(jsonb) from public, anon, authenticated;

-- Saves the template as a new version and returns its number; an unchanged template returns the latest number.
create function public.save_contract_template(p_sections jsonb) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_sections jsonb;
  v_latest public.contract_template_versions;
  v_number integer;
begin
  if (select public.app_role()) is distinct from 'owner' then
    raise exception 'Only an owner can change the contract template' using errcode = '42501';
  end if;
  v_sections := public.contract_template_sections(p_sections);
  -- One save at a time, so two owners saving at once get numbers in order.
  perform pg_advisory_xact_lock(hashtext('contract_template_versions'));
  select * into v_latest from public.contract_template_versions order by number desc limit 1;
  if found and v_latest.sections = v_sections then
    return v_latest.number;
  end if;
  insert into public.contract_template_versions (number, sections)
    values (coalesce(v_latest.number, 0) + 1, v_sections)
    returning number into v_number;
  return v_number;
end;
$$;
revoke execute on function public.save_contract_template(jsonb) from public, anon;
grant execute on function public.save_contract_template(jsonb) to authenticated;

-- The template as it stands: the latest version, or (before the first save) today's contract boilerplate as one
-- section, numbered null, so the editor starts from what the owner already wrote. Owner and office.
create function public.current_contract_template() returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v public.contract_template_versions;
  v_boilerplate text;
begin
  perform public.require_org_staff();
  select * into v from public.contract_template_versions order by number desc limit 1;
  if found then
    return jsonb_build_object('number', v.number, 'sections', v.sections, 'saved_at', v.saved_at, 'saved_by', v.saved_by);
  end if;
  select nullif(public.trim_whitespace(contract_boilerplate), '') into v_boilerplate from public.company_settings where id;
  return jsonb_build_object('number', null, 'saved_at', null, 'saved_by', null, 'sections',
    case when v_boilerplate is null then '[]'::jsonb
    else jsonb_build_array(jsonb_build_object('key', gen_random_uuid(), 'title', 'Contract terms', 'text', v_boilerplate, 'initial', false)) end);
end;
$$;
revoke execute on function public.current_contract_template() from public, anon;
grant execute on function public.current_contract_template() to authenticated;
