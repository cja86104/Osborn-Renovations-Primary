-- 0036 · What goes in a cost code (Chris, 15 Dec 2026).
-- A cost code gets an optional description, "What goes in it" on the form (for example "Tile, setting materials, tile
-- labor"), so whoever picks a code knows which bucket a cost belongs in. Up to 500 characters once trimmed, as an
-- item's description. Only save_cost_code writes it (no direct write grants, as 0035); it reads like the rest of the
-- code: owner and office only (cost_codes_select, unchanged).

-- ───────────────────────── 1 · The column ─────────────────────────
alter table public.cost_codes
  add column description text constraint cost_codes_description_length
    check (description is null or char_length(public.trim_whitespace(description)) between 1 and 500);

-- ───────────────────────── 2 · save_cost_code takes it ─────────────────────────
-- The form sends the whole code: an empty description clears it. A caller that leaves p_description out gets none
-- (the default is null), so older calls still work. The three-argument form is replaced, not kept beside it.
revoke execute on function public.save_cost_code(uuid, text, text) from authenticated;
drop function public.save_cost_code(uuid, text, text);

create function public.save_cost_code(
  p_id uuid default null,
  p_code text default null,
  p_name text default null,
  p_description text default null
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid := p_id;
  v_code text := public.trim_whitespace(p_code);
  v_name text := public.trim_whitespace(p_name);
  v_description text := nullif(public.trim_whitespace(p_description), '');
begin
  perform public.require_library_staff();
  if v_id is null then
    insert into public.cost_codes (code, name, description) values (v_code, v_name, v_description) returning id into v_id;
  else
    update public.cost_codes set code = v_code, name = v_name, description = v_description where id = v_id;
    if not found then
      raise exception 'Cost code not found' using errcode = 'P0002';
    end if;
  end if;
  return v_id;
end;
$$;

revoke execute on function public.save_cost_code(uuid, text, text, text) from public, anon;
grant execute on function public.save_cost_code(uuid, text, text, text) to authenticated;

-- ───────────────────────── 3 · Audit ─────────────────────────
update public.audit_field_policy
  set columns = columns || array['description']
  where table_name = 'cost_codes';
