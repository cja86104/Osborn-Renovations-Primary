-- 0035 · Estimating, Phase 3A (Chris, 14 Dec 2026; spec docs/superpowers/specs/2026-12-14-phase-3a-estimating-design.md,
-- plan docs/superpowers/plans/2026-12-14-phase-3a-estimating.md).
-- Owner and office only, at every layer: every table is read by owner and office alone, and every write goes through
-- a security-definer function here (no direct write grants). Money is integer cents, rates basis points, quantities
-- integer thousandths. The unit and kind lists, and every bound, are the ones in app/lib/estimate-math.ts.
-- Built in three parts:
--   Part 1 · Cost library: cost codes, items, assemblies and their items, and the labor rate in force today.
--   Part 2 · Estimates: drafts, frozen versions and the line math (Task 3).
--   Part 3 · Win, customer delete and templates (Task 4).

-- ═════════════════════════ Part 1 · Cost library ═════════════════════════
-- The library starts empty: no shipped items, assemblies, cost codes or prices. Changing a price changes future
-- estimates only (lines copy their prices when added). Archived rows stay where they are used and leave the pick
-- lists; nothing in the library is ever deleted.

-- ───────────────────────── 1 · Tables ─────────────────────────
create table public.cost_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null constraint cost_codes_code_length check (char_length(public.trim_whitespace(code)) between 1 and 20),
  name text not null constraint cost_codes_name_length check (char_length(public.trim_whitespace(name)) between 1 and 120),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null
);
-- One code per spelling, whatever the case of A–Z; an archived code keeps its code. lower() follows the database
-- locale, so (as address_key, 0029) only A–Z are lowercased: the same codes collide on every installation.
create function public.ascii_lower(p text) returns text
language sql immutable
set search_path = ''
as $$
  select translate(p, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz')
$$;
create unique index cost_codes_code_unique on public.cost_codes (public.ascii_lower(code));

create table public.cost_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null constraint cost_items_kind check (kind in ('material', 'labor', 'subcontract', 'equipment', 'permit_fee')),
  name text not null constraint cost_items_name_length check (char_length(public.trim_whitespace(name)) between 1 and 120),
  description text constraint cost_items_description_length
    check (description is null or char_length(public.trim_whitespace(description)) between 1 and 500),
  unit text not null constraint cost_items_unit check (unit in ('each', 'hour', 'day', 'sq_ft', 'linear_ft', 'sq_yd', 'square',
    'cu_yd', 'sheet', 'bundle', 'gallon', 'lump_sum')),
  unit_cost_cents integer not null constraint cost_items_unit_cost check (unit_cost_cents between 0 and 100000000),
  -- Null: the company's default markup at the time the item is added to an estimate.
  markup_bps integer constraint cost_items_markup check (markup_bps is null or markup_bps between 0 and 50000),
  -- Every library item has a cost code (blueprint; Phase 10 budgets by code). Estimate lines keep theirs optional.
  cost_code_id uuid not null references public.cost_codes (id) on delete restrict,
  -- One of company_settings.trades when saved (save_cost_item checks), or none.
  trade text constraint cost_items_trade_length check (trade is null or char_length(public.trim_whitespace(trade)) between 1 and 120),
  -- When set, a line's unit cost is that role's labor rate in force when it is added (spec §5.4).
  labor_role public.app_role constraint cost_items_labor_role_staff check (labor_role is null or labor_role in ('owner', 'office', 'crew_lead', 'crew')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  constraint cost_items_labor_role_hourly check (labor_role is null or (kind = 'labor' and unit = 'hour'))
);
create index cost_items_cost_code_idx on public.cost_items (cost_code_id);

create table public.assemblies (
  id uuid primary key default gen_random_uuid(),
  name text not null constraint assemblies_name_length check (char_length(public.trim_whitespace(name)) between 1 and 120),
  description text constraint assemblies_description_length
    check (description is null or char_length(public.trim_whitespace(description)) between 1 and 500),
  -- What the assembly is sold by.
  unit text not null constraint assemblies_unit check (unit in ('each', 'hour', 'day', 'sq_ft', 'linear_ft', 'sq_yd', 'square',
    'cu_yd', 'sheet', 'bundle', 'gallon', 'lump_sum')),
  trade text constraint assemblies_trade_length check (trade is null or char_length(public.trim_whitespace(trade)) between 1 and 120),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null
);

-- Adding an assembly at quantity N copies each item at qty_per_unit_milli × N. Sort is 0, 1, 2… in the saved order.
create table public.assembly_items (
  assembly_id uuid not null references public.assemblies (id) on delete cascade,
  sort integer not null constraint assembly_items_sort check (sort between 0 and 1999),
  cost_item_id uuid not null references public.cost_items (id) on delete restrict,
  qty_per_unit_milli bigint not null constraint assembly_items_qty check (qty_per_unit_milli between 1 and 1000000000),
  primary key (assembly_id, sort)
);
create index assembly_items_cost_item_idx on public.assembly_items (cost_item_id);

-- ───────────────────────── 2 · Access ─────────────────────────
-- Owner and office read; no direct writes for anyone. is_org_staff() in a sub-select (once per query, 0029/0032).
alter table public.cost_codes enable row level security;
alter table public.cost_codes force row level security;
alter table public.cost_items enable row level security;
alter table public.cost_items force row level security;
alter table public.assemblies enable row level security;
alter table public.assemblies force row level security;
alter table public.assembly_items enable row level security;
alter table public.assembly_items force row level security;
revoke all on public.cost_codes, public.cost_items, public.assemblies, public.assembly_items from anon, authenticated;
grant select on public.cost_codes, public.cost_items, public.assemblies, public.assembly_items to authenticated;

create policy cost_codes_select on public.cost_codes for select to authenticated
  using ((select public.is_org_staff()));
create policy cost_items_select on public.cost_items for select to authenticated
  using ((select public.is_org_staff()));
create policy assemblies_select on public.assemblies for select to authenticated
  using ((select public.is_org_staff()));
create policy assembly_items_select on public.assembly_items for select to authenticated
  using ((select public.is_org_staff()));

-- ───────────────────────── 3 · Who may call, and reading the forms ─────────────────────────
-- The same check as require_org_staff (0025), with a message about the library.
create function public.require_library_staff() returns void
language plpgsql stable
set search_path = ''
as $$
begin
  if not public.is_org_staff() then
    raise exception 'Only owner or office can work with the cost library.' using errcode = '42501';
  end if;
end;
$$;

-- An object with only the expected keys: a misspelt key (markup for markup_bps) is refused, never ignored.
create function public.library_require_keys(p_value jsonb, p_allowed text[], p_what text) returns void
language plpgsql immutable
set search_path = ''
as $$
declare
  v_key text;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'object' then
    raise exception '% must be sent as an object', p_what using errcode = '22023';
  end if;
  select k into v_key from jsonb_object_keys(p_value) as k where k <> all (p_allowed) order by k limit 1;
  if v_key is not null then
    raise exception 'Unknown field "%" in %', v_key, p_what using errcode = '22023';
  end if;
end;
$$;

-- The save functions take the form as jsonb. These read one value and refuse a wrong type (22023), so a number sent
-- as text or a fraction never reaches a column; range and list checks are the tables' own (23514).

-- A whole number, or null when missing or null. Every library number fits an integer column, so anything past one
-- is refused here (22023) instead of failing the cast; values inside it meet the tables' own range checks (23514).
create function public.library_whole_number(p_value jsonb, p_field text) returns bigint
language plpgsql immutable
set search_path = ''
as $$
declare
  v numeric;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_value) <> 'number' then
    raise exception '% must be a whole number', p_field using errcode = '22023';
  end if;
  v := (p_value #>> '{}')::numeric;
  if v <> trunc(v) or abs(v) > 2147483647 then
    raise exception '% must be a whole number', p_field using errcode = '22023';
  end if;
  return v::bigint;
end;
$$;

-- Text trimmed of all whitespace (trim_whitespace, 0033); blank or missing is null.
create function public.library_text(p_value jsonb, p_field text) returns text
language plpgsql immutable
set search_path = ''
as $$
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_value) <> 'string' then
    raise exception '% must be text', p_field using errcode = '22023';
  end if;
  return nullif(public.trim_whitespace(p_value #>> '{}'), '');
end;
$$;

-- A row id, or null when missing or null.
create function public.library_id(p_value jsonb, p_field text) returns uuid
language plpgsql immutable
set search_path = ''
as $$
declare
  v text := public.library_text(p_value, p_field);
begin
  if v is null then
    return null;
  end if;
  if v !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    raise exception '% is not an id', p_field using errcode = '22023';
  end if;
  return v::uuid;
end;
$$;

-- A trade must be one of the company's trades (company_settings.trades), or the one the row already has, so a trade
-- later taken off the company list doesn't stop the row being edited.
create function public.require_company_trade(p_trade text, p_current text) returns void
language plpgsql stable
set search_path = ''
as $$
begin
  if p_trade is null or p_trade is not distinct from p_current then
    return;
  end if;
  if not exists (select 1 from public.company_settings c where c.id and p_trade = any (c.trades)) then
    raise exception 'That trade is not one of the company''s trades' using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.library_whole_number(jsonb, text), public.library_text(jsonb, text), public.library_id(jsonb, text),
  public.require_company_trade(text, text), public.library_require_keys(jsonb, text[], text), public.require_library_staff(),
  public.ascii_lower(text) from public, anon, authenticated;

-- ───────────────────────── 4 · Cost codes ─────────────────────────
-- p_id null adds a code; otherwise edits that one. Returns the code's id.
create function public.save_cost_code(p_id uuid default null, p_code text default null, p_name text default null) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid := p_id;
  v_code text := public.trim_whitespace(p_code);
  v_name text := public.trim_whitespace(p_name);
begin
  perform public.require_library_staff();
  if v_id is null then
    insert into public.cost_codes (code, name) values (v_code, v_name) returning id into v_id;
  else
    update public.cost_codes set code = v_code, name = v_name where id = v_id;
    if not found then
      raise exception 'Cost code not found' using errcode = 'P0002';
    end if;
  end if;
  return v_id;
end;
$$;

-- Archive (p_archived true; the first archive time is kept) or restore (false).
create function public.set_cost_code_archived(p_id uuid, p_archived boolean) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.require_library_staff();
  if p_archived is null then
    raise exception 'Say whether to archive or restore' using errcode = '22023';
  end if;
  update public.cost_codes
    set archived_at = case when p_archived then coalesce(archived_at, now()) end
    where id = p_id;
  if not found then
    raise exception 'Cost code not found' using errcode = 'P0002';
  end if;
end;
$$;

-- ───────────────────────── 5 · Cost items ─────────────────────────
-- p_id null adds an item; otherwise edits that one. p_item is the whole form, keyed by column: kind, name, description,
-- unit, unit_cost_cents, markup_bps, cost_code_id, trade and labor_role. Any other key is refused. A missing or empty
-- value clears it; kind, unit, unit cost and cost code can't be cleared (22023, by name). An archived cost code can't be given to an item; an item keeps the one it already has. Archiving
-- is set_cost_item_archived's.
create function public.save_cost_item(p_id uuid default null, p_item jsonb default null) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid := p_id;
  v_kind text;
  v_name text;
  v_description text;
  v_unit text;
  v_cost bigint;
  v_markup bigint;
  v_code uuid;
  v_trade text;
  v_role text;
  v_current public.cost_items;
begin
  perform public.require_library_staff();
  perform public.library_require_keys(p_item, array['kind', 'name', 'description', 'unit', 'unit_cost_cents', 'markup_bps',
    'cost_code_id', 'trade', 'labor_role'], 'the item');
  v_kind := public.library_text(p_item -> 'kind', 'Kind');
  v_name := coalesce(public.library_text(p_item -> 'name', 'Name'), '');
  v_description := public.library_text(p_item -> 'description', 'Description');
  v_unit := public.library_text(p_item -> 'unit', 'Unit');
  v_cost := public.library_whole_number(p_item -> 'unit_cost_cents', 'Unit cost');
  v_markup := public.library_whole_number(p_item -> 'markup_bps', 'Markup');
  v_code := public.library_id(p_item -> 'cost_code_id', 'Cost code');
  v_trade := public.library_text(p_item -> 'trade', 'Trade');
  v_role := public.library_text(p_item -> 'labor_role', 'Labor role');
  -- Missing values are named here (22023), not left to the columns' not-null rules (branch review M-4).
  if v_kind is null then
    raise exception 'Kind is required' using errcode = '22023';
  end if;
  if v_unit is null then
    raise exception 'Unit is required' using errcode = '22023';
  end if;
  if v_cost is null then
    raise exception 'Unit cost is required' using errcode = '22023';
  end if;
  if v_code is null then
    raise exception 'Pick a cost code.' using errcode = '22023';
  end if;
  if v_role is not null and v_role not in ('owner', 'office', 'crew_lead', 'crew') then
    raise exception 'Labor role must be a staff role with a labor rate' using errcode = '22023';
  end if;

  if v_id is not null then
    select * into v_current from public.cost_items where id = v_id for update;
    if not found then
      raise exception 'Cost item not found' using errcode = 'P0002';
    end if;
  end if;
  perform public.require_company_trade(v_trade, v_current.trade);
  -- The code is locked so it can't be archived while this save gives it to the item.
  if v_code is not null and v_code is distinct from v_current.cost_code_id then
    perform 1 from public.cost_codes where id = v_code and archived_at is null for share;
    if not found then
      raise exception 'That cost code is archived or gone' using errcode = '22023';
    end if;
  end if;

  if v_id is null then
    insert into public.cost_items (kind, name, description, unit, unit_cost_cents, markup_bps, cost_code_id, trade, labor_role)
      values (v_kind, v_name, v_description, v_unit, v_cost, v_markup, v_code, v_trade, v_role::public.app_role)
      returning id into v_id;
  else
    update public.cost_items
      set kind = v_kind, name = v_name, description = v_description, unit = v_unit, unit_cost_cents = v_cost,
        markup_bps = v_markup, cost_code_id = v_code, trade = v_trade, labor_role = v_role::public.app_role,
        updated_at = now(), updated_by = auth.uid()
      where id = v_id;
  end if;
  return v_id;
end;
$$;

-- Archive (p_archived true; the first archive time is kept) or restore (false). The item stays in every assembly and
-- on every line that has it.
create function public.set_cost_item_archived(p_id uuid, p_archived boolean) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.require_library_staff();
  if p_archived is null then
    raise exception 'Say whether to archive or restore' using errcode = '22023';
  end if;
  update public.cost_items
    set archived_at = case when p_archived then coalesce(archived_at, now()) end, updated_at = now(), updated_by = auth.uid()
    where id = p_id;
  if not found then
    raise exception 'Cost item not found' using errcode = 'P0002';
  end if;
end;
$$;

-- ───────────────────────── 6 · Assemblies ─────────────────────────
-- p_id null adds an assembly; otherwise edits that one. p_assembly is the whole form (name, description, unit, trade);
-- p_items is the whole list of its items in order, each {cost_item_id, qty_per_unit_milli} (other keys refused): 1 to 2,000 items (a draft
-- holds at most 2,000 lines), none archived unless the assembly already holds it. The assembly's items are replaced in the same transaction; a row whose
-- place in the list is unchanged is kept, so the audit log shows only real changes.
create function public.save_assembly(p_id uuid default null, p_assembly jsonb default null, p_items jsonb default null) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid := p_id;
  v_name text;
  v_description text;
  v_unit text;
  v_trade text;
  v_current public.assemblies;
  v_count integer;
  v_item_ids uuid[] := '{}';
  v_qtys bigint[] := '{}';
  v_element jsonb;
begin
  perform public.require_library_staff();
  perform public.library_require_keys(p_assembly, array['name', 'description', 'unit', 'trade'], 'the assembly');
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'The assembly''s items must be sent as a list' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_items);
  if v_count < 1 or v_count > 2000 then
    raise exception 'An assembly holds 1 to 2,000 items' using errcode = '22023';
  end if;
  v_name := coalesce(public.library_text(p_assembly -> 'name', 'Name'), '');
  v_description := public.library_text(p_assembly -> 'description', 'Description');
  v_unit := public.library_text(p_assembly -> 'unit', 'Unit');
  v_trade := public.library_text(p_assembly -> 'trade', 'Trade');
  -- Missing values are named here (22023), not left to the columns' not-null rules (branch review M-4).
  if v_unit is null then
    raise exception 'Unit is required' using errcode = '22023';
  end if;
  for v_element in select e from jsonb_array_elements(p_items) as t(e) loop
    perform public.library_require_keys(v_element, array['cost_item_id', 'qty_per_unit_milli'], 'an assembly item');
    v_item_ids := v_item_ids || public.library_id(v_element -> 'cost_item_id', 'Item');
    if public.library_whole_number(v_element -> 'qty_per_unit_milli', 'Quantity') is null then
      raise exception 'Quantity is required' using errcode = '22023';
    end if;
    v_qtys := v_qtys || public.library_whole_number(v_element -> 'qty_per_unit_milli', 'Quantity');
  end loop;
  if array_position(v_item_ids, null) is not null then
    raise exception 'Each assembly item needs an item' using errcode = '22023';
  end if;
  if v_id is not null then
    select * into v_current from public.assemblies where id = v_id for update;
    if not found then
      raise exception 'Assembly not found' using errcode = 'P0002';
    end if;
  end if;
  -- Every item exists and is not archived, except an item the assembly already holds, which may stay when it was
  -- archived since (as an item keeps its archived cost code). Locked so none can be archived while this save adds it.
  perform 1 from public.cost_items where id = any (v_item_ids) for share;
  if exists (
    select 1 from unnest(v_item_ids) as w(id)
    where not exists (select 1 from public.cost_items i where i.id = w.id and i.archived_at is null)
      and not exists (select 1 from public.assembly_items a where a.assembly_id = v_id and a.cost_item_id = w.id)
  ) then
    raise exception 'That item is archived or gone' using errcode = '22023';
  end if;
  perform public.require_company_trade(v_trade, v_current.trade);

  if v_id is null then
    insert into public.assemblies (name, description, unit, trade)
      values (v_name, v_description, v_unit, v_trade)
      returning id into v_id;
  else
    update public.assemblies
      set name = v_name, description = v_description, unit = v_unit, trade = v_trade, updated_at = now(), updated_by = auth.uid()
      where id = v_id;
    delete from public.assembly_items where assembly_id = v_id and sort >= v_count;
  end if;
  insert into public.assembly_items (assembly_id, sort, cost_item_id, qty_per_unit_milli)
    select v_id, (w.ord - 1)::integer, w.item, q.qty
    from unnest(v_item_ids) with ordinality as w(item, ord)
    join unnest(v_qtys) with ordinality as q(qty, ord) using (ord)
    on conflict (assembly_id, sort) do update
      set cost_item_id = excluded.cost_item_id, qty_per_unit_milli = excluded.qty_per_unit_milli
      where (public.assembly_items.cost_item_id, public.assembly_items.qty_per_unit_milli)
        is distinct from (excluded.cost_item_id, excluded.qty_per_unit_milli);
  return v_id;
end;
$$;

-- Archive (p_archived true; the first archive time is kept) or restore (false).
create function public.set_assembly_archived(p_id uuid, p_archived boolean) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.require_library_staff();
  if p_archived is null then
    raise exception 'Say whether to archive or restore' using errcode = '22023';
  end if;
  update public.assemblies
    set archived_at = case when p_archived then coalesce(archived_at, now()) end, updated_at = now(), updated_by = auth.uid()
    where id = p_id;
  if not found then
    raise exception 'Assembly not found' using errcode = 'P0002';
  end if;
end;
$$;

-- ───────────────────────── 7 · Labor rate in force ─────────────────────────
-- What the role costs the company per hour on the company's today: the rate with the latest effective_from on or
-- before it (spec §5.4). Null when the role has none yet, or before the company is set up.
create function public.current_labor_rate_cents(p_role public.app_role) returns integer
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_rate integer;
begin
  perform public.require_library_staff();
  select r.rate_cents_per_hour into v_rate
    from public.labor_rates r
    where r.role = p_role and r.effective_from <= public.company_today()
    order by r.effective_from desc
    limit 1;
  return v_rate;
end;
$$;

revoke execute on function public.save_cost_code(uuid, text, text), public.set_cost_code_archived(uuid, boolean),
  public.save_cost_item(uuid, jsonb), public.set_cost_item_archived(uuid, boolean),
  public.save_assembly(uuid, jsonb, jsonb), public.set_assembly_archived(uuid, boolean),
  public.current_labor_rate_cents(public.app_role) from public, anon;
grant execute on function public.save_cost_code(uuid, text, text), public.set_cost_code_archived(uuid, boolean),
  public.save_cost_item(uuid, jsonb), public.set_cost_item_archived(uuid, boolean),
  public.save_assembly(uuid, jsonb, jsonb), public.set_assembly_archived(uuid, boolean),
  public.current_labor_rate_cents(public.app_role) to authenticated;

-- ───────────────────────── 8 · Audit ─────────────────────────
insert into public.audit_field_policy (table_name, columns, key_columns) values
  ('cost_codes', array['id', 'code', 'name', 'archived_at', 'created_at', 'created_by'], array['id']),
  ('cost_items', array['id', 'kind', 'name', 'description', 'unit', 'unit_cost_cents', 'markup_bps', 'cost_code_id', 'trade',
    'labor_role', 'archived_at', 'created_at', 'created_by', 'updated_at', 'updated_by'], array['id']),
  ('assemblies', array['id', 'name', 'description', 'unit', 'trade', 'archived_at', 'created_at', 'created_by', 'updated_at',
    'updated_by'], array['id']),
  ('assembly_items', array['assembly_id', 'sort', 'cost_item_id', 'qty_per_unit_milli'], array['assembly_id', 'sort']);
create trigger audit_capture after insert or update or delete on public.cost_codes
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.cost_items
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.assemblies
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.assembly_items
  for each row execute function audit.capture();

-- ═════════════════════════ Part 2 · Estimates ═════════════════════════
-- One estimate per lead. The draft lives in estimate_sections / _options / _lines and is replaced whole on each save
-- (save_estimate_draft), guarded by estimates.draft_saved_at so two people editing at once never overwrite each
-- other. A version is a frozen copy of the draft with its computed line, option and estimate totals and the company's
-- markup and overhead at that moment; nothing can change or delete a version except delete_customer (Part 3), which
-- switches app.erasing_customer on for its own transaction. The draft is read-only while the lead is won or lost.

-- ───────────────────────── 9 · Line math ─────────────────────────
-- The one definition of a line's cost and price (spec §5.3), mirrored exactly by app/lib/estimate-math.ts
-- (tests/isolated/estimate-math-mirror.test.ts): cost = round half up (qty_milli × unit cost / 1000), price = round
-- half up (cost × (10000 + markup) / 10000); a credit's price is minus its amount and it costs nothing. Inputs out of
-- range and a line priced over $100,000,000.00 are refused (22003), as the TypeScript throws. numeric division by
-- 1000 or 10000 is exact, and round() on numeric rounds halves away from zero (up, for these non-negative values).
-- plpgsql, not SQL, so it can refuse.
create function public.estimate_line_cost(p_qty_milli bigint, p_unit_cost_cents bigint) returns bigint
language plpgsql immutable strict parallel safe
set search_path = ''
as $$
begin
  if p_qty_milli < 0 or p_qty_milli > 1000000000 then
    raise exception 'Quantity must be a whole number from 0 to 1000000000 thousandths' using errcode = '22003';
  end if;
  if p_unit_cost_cents < 0 or p_unit_cost_cents > 100000000 then
    raise exception 'Unit cost must be a whole number of cents from 0 to 100000000' using errcode = '22003';
  end if;
  return round(p_qty_milli::numeric * p_unit_cost_cents / 1000)::bigint;
end;
$$;

create function public.estimate_line_price(p_kind text, p_qty_milli bigint, p_unit_cost_cents bigint, p_markup_bps integer) returns bigint
language plpgsql immutable strict parallel safe
set search_path = ''
as $$
declare
  v_cost bigint;
  v_price numeric;
begin
  if p_kind not in ('item', 'allowance', 'credit') then
    raise exception 'Unknown line kind' using errcode = '22023';
  end if;
  if p_markup_bps < 0 or p_markup_bps > 50000 then
    raise exception 'Markup must be a whole number of basis points from 0 to 50000' using errcode = '22003';
  end if;
  v_cost := public.estimate_line_cost(p_qty_milli, p_unit_cost_cents);
  if p_kind = 'credit' then
    return -p_unit_cost_cents;
  end if;
  v_price := round(v_cost::numeric * (10000 + p_markup_bps) / 10000);
  if v_price > 10000000000 then
    raise exception 'A line''s price can''t be more than $100,000,000.00' using errcode = '22003';
  end if;
  return v_price::bigint;
end;
$$;

-- ───────────────────────── 10 · Tables ─────────────────────────
create table public.estimates (
  id uuid primary key default gen_random_uuid(),
  -- One estimate per lead. Leads are removed only by delete_customer, which removes the estimate first (Part 3).
  lead_id uuid not null unique references public.leads (id) on delete restrict,
  -- The job Win made (set by win_lead, Part 3); deleting that job unlinks it, and winning again links the new one.
  job_id uuid unique references public.jobs (id) on delete set null,
  title text not null constraint estimates_title_length check (char_length(public.trim_whitespace(title)) between 1 and 120),
  exclusions text constraint estimates_exclusions_length
    check (exclusions is null or char_length(public.trim_whitespace(exclusions)) between 1 and 4000),
  notes text constraint estimates_notes_length check (notes is null or char_length(public.trim_whitespace(notes)) between 1 and 4000),
  -- When the draft was last saved, to the millisecond (what a browser's clock keeps), so the stamp a screen sends
  -- back matches exactly. Every save moves it forward by at least a millisecond.
  draft_saved_at timestamptz not null default date_trunc('milliseconds', clock_timestamp()),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null
);

-- The draft. Sort is 0, 1, 2… in the saved order; a section with one option is fixed scope, two or three a choice.
-- The recommended option is one of the section's own (composite key), checked when the save commits.
create table public.estimate_sections (
  id uuid primary key default gen_random_uuid(),
  estimate_id uuid not null references public.estimates (id) on delete cascade,
  name text not null constraint estimate_sections_name_length check (char_length(public.trim_whitespace(name)) between 1 and 120),
  sort integer not null constraint estimate_sections_sort check (sort between 0 and 99),
  recommended_option_id uuid not null,
  unique (estimate_id, sort)
);

create table public.estimate_options (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.estimate_sections (id) on delete cascade,
  name text not null constraint estimate_options_name_length check (char_length(public.trim_whitespace(name)) between 1 and 120),
  sort integer not null constraint estimate_options_sort check (sort between 0 and 2),
  unique (section_id, sort),
  unique (id, section_id)
);
alter table public.estimate_sections
  add constraint estimate_sections_recommended_fkey foreign key (recommended_option_id, id)
    references public.estimate_options (id, section_id) deferrable initially deferred;

-- One line. Units and kinds are app/lib/estimate-math.ts's lists. A credit is a lump sum of one with no markup and
-- counts as minus its amount; an allowance is a lump sum of one. item_kind is the library kind of an item line.
-- source_item_id / source_assembly_id are for reporting only and never read for prices.
create table public.estimate_lines (
  id uuid primary key default gen_random_uuid(),
  option_id uuid not null references public.estimate_options (id) on delete cascade,
  sort integer not null constraint estimate_lines_sort check (sort between 0 and 1999),
  kind text not null constraint estimate_lines_kind check (kind in ('item', 'allowance', 'credit')),
  item_kind text constraint estimate_lines_item_kind check (item_kind is null or (kind = 'item' and item_kind in ('material', 'labor',
    'subcontract', 'equipment', 'permit_fee'))),
  description text not null constraint estimate_lines_description_length
    check (char_length(public.trim_whitespace(description)) between 1 and 500),
  unit text not null constraint estimate_lines_unit check (unit in ('each', 'hour', 'day', 'sq_ft', 'linear_ft', 'sq_yd', 'square',
    'cu_yd', 'sheet', 'bundle', 'gallon', 'lump_sum')),
  qty_milli bigint not null constraint estimate_lines_qty check (qty_milli between 0 and 1000000000),
  unit_cost_cents integer not null constraint estimate_lines_unit_cost check (unit_cost_cents between 0 and 100000000),
  markup_bps integer not null constraint estimate_lines_markup check (markup_bps between 0 and 50000),
  cost_code_id uuid references public.cost_codes (id) on delete restrict,
  special_order boolean not null default false,
  special_order_note text constraint estimate_lines_special_order_note
    check (special_order_note is null or (special_order and char_length(public.trim_whitespace(special_order_note)) between 1 and 500)),
  source_item_id uuid references public.cost_items (id) on delete restrict,
  source_assembly_id uuid references public.assemblies (id) on delete restrict,
  assembly_group text constraint estimate_lines_assembly_group check (assembly_group is null or char_length(assembly_group) between 1 and 120),
  -- Copied at a price whose library item is archived: shown "Item archived, check the price".
  archived_source boolean not null default false,
  unique (option_id, sort),
  constraint estimate_lines_credit_shape check (kind <> 'credit' or (qty_milli = 1000 and markup_bps = 0 and unit = 'lump_sum')),
  constraint estimate_lines_allowance_shape check (kind <> 'allowance' or (qty_milli = 1000 and unit = 'lump_sum'))
);

-- Versions: frozen copies with their totals. Cost and price follow each section's recommended option; low and high
-- take each section's cheapest and dearest option. Title, exclusions and notes are frozen with the lines.
create table public.estimate_versions (
  id uuid primary key default gen_random_uuid(),
  estimate_id uuid not null references public.estimates (id) on delete cascade,
  number integer not null constraint estimate_versions_number check (number >= 1),
  label text constraint estimate_versions_label_length check (label is null or char_length(public.trim_whitespace(label)) between 1 and 120),
  saved_at timestamptz not null default clock_timestamp(),
  saved_by uuid default auth.uid() references auth.users (id) on delete set null,
  title text not null,
  exclusions text,
  notes text,
  -- company_financial_settings when saved; null where "Not set yet".
  default_markup_bps integer,
  overhead_bps integer,
  cost_cents bigint not null,
  price_cents bigint not null constraint estimate_versions_price check (price_cents >= 0),
  low_price_cents bigint not null,
  high_price_cents bigint not null,
  unique (estimate_id, number)
);

create table public.estimate_version_sections (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.estimate_versions (id) on delete cascade,
  name text not null,
  sort integer not null,
  recommended_option_id uuid not null,
  unique (version_id, sort)
);

create table public.estimate_version_options (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.estimate_version_sections (id) on delete cascade,
  name text not null,
  sort integer not null,
  cost_cents bigint not null,
  price_cents bigint not null constraint estimate_version_options_price check (price_cents >= 0),
  unique (section_id, sort),
  unique (id, section_id)
);
alter table public.estimate_version_sections
  add constraint estimate_version_sections_recommended_fkey foreign key (recommended_option_id, id)
    references public.estimate_version_options (id, section_id) deferrable initially deferred;

create table public.estimate_version_lines (
  id uuid primary key default gen_random_uuid(),
  option_id uuid not null references public.estimate_version_options (id) on delete cascade,
  sort integer not null,
  kind text not null,
  item_kind text,
  description text not null,
  unit text not null,
  qty_milli bigint not null,
  unit_cost_cents integer not null,
  markup_bps integer not null,
  cost_code_id uuid references public.cost_codes (id) on delete restrict,
  -- The cost code as it read when the version was saved (null when the line has none), so renaming or re-coding a
  -- code later never changes what an old version shows (branch review M-8). Not part of what a version says: the
  -- draft comparison (estimate_version_body) leaves them out, as the draft has no such columns.
  cost_code_code text,
  cost_code_name text,
  special_order boolean not null,
  special_order_note text,
  source_item_id uuid references public.cost_items (id) on delete restrict,
  source_assembly_id uuid references public.assemblies (id) on delete restrict,
  assembly_group text,
  archived_source boolean not null,
  line_cost_cents bigint not null,
  line_price_cents bigint not null constraint estimate_version_lines_price check (line_price_cents <= 10000000000),
  unique (option_id, sort)
);

-- Versions never change. delete_customer (Part 3) is the one path past this: it switches app.erasing_customer on
-- for its own transaction only (set_config(..., true)), and no granted function lets anyone else do so. The one
-- change allowed otherwise is the database's own: when the login that saved a version is deleted, saved_by goes
-- to null (its foreign key) and nothing else on the row changes. Version lines keep their library ids under
-- restrict keys: library rows are archived, never deleted, so nothing ever cascades into a version from there.
create function public.refuse_version_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.erasing_customer', true), '') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'UPDATE' and tg_table_name = 'estimate_versions' then
    if (to_jsonb(old) ->> 'saved_by') is not null and (to_jsonb(new) ->> 'saved_by') is null
      and to_jsonb(new) - 'saved_by' = to_jsonb(old) - 'saved_by' then
      return new;
    end if;
  end if;
  raise exception 'A saved version can''t be changed or deleted' using errcode = 'P0001';
end;
$$;
create trigger refuse_version_change before update or delete on public.estimate_versions
  for each row execute function public.refuse_version_change();
create trigger refuse_version_change before update or delete on public.estimate_version_sections
  for each row execute function public.refuse_version_change();
create trigger refuse_version_change before update or delete on public.estimate_version_options
  for each row execute function public.refuse_version_change();
create trigger refuse_version_change before update or delete on public.estimate_version_lines
  for each row execute function public.refuse_version_change();

-- ───────────────────────── 11 · Access ─────────────────────────
-- Owner and office read; no direct writes for anyone. is_org_staff() in a sub-select (once per query, 0029/0032).
alter table public.estimates enable row level security;
alter table public.estimates force row level security;
alter table public.estimate_sections enable row level security;
alter table public.estimate_sections force row level security;
alter table public.estimate_options enable row level security;
alter table public.estimate_options force row level security;
alter table public.estimate_lines enable row level security;
alter table public.estimate_lines force row level security;
alter table public.estimate_versions enable row level security;
alter table public.estimate_versions force row level security;
alter table public.estimate_version_sections enable row level security;
alter table public.estimate_version_sections force row level security;
alter table public.estimate_version_options enable row level security;
alter table public.estimate_version_options force row level security;
alter table public.estimate_version_lines enable row level security;
alter table public.estimate_version_lines force row level security;
revoke all on public.estimates, public.estimate_sections, public.estimate_options, public.estimate_lines, public.estimate_versions,
  public.estimate_version_sections, public.estimate_version_options, public.estimate_version_lines from anon, authenticated;
grant select on public.estimates, public.estimate_sections, public.estimate_options, public.estimate_lines, public.estimate_versions,
  public.estimate_version_sections, public.estimate_version_options, public.estimate_version_lines to authenticated;
-- Supabase's default privileges also give the server key (service_role) every new table. Versions never change (spec
-- §8), the server key path included: it keeps reading them but can't add to, change or empty one (as 0006 does for the
-- audit log). Only 0035's definer functions write them, as the table owner. Checked by
-- tests/isolated/estimate-version-grants.test.ts, which applies Supabase's defaults first.
revoke insert, update, delete, truncate on public.estimate_versions, public.estimate_version_sections, public.estimate_version_options,
  public.estimate_version_lines from service_role;

create policy estimates_select on public.estimates for select to authenticated
  using ((select public.is_org_staff()));
create policy estimate_sections_select on public.estimate_sections for select to authenticated
  using ((select public.is_org_staff()));
create policy estimate_options_select on public.estimate_options for select to authenticated
  using ((select public.is_org_staff()));
create policy estimate_lines_select on public.estimate_lines for select to authenticated
  using ((select public.is_org_staff()));
create policy estimate_versions_select on public.estimate_versions for select to authenticated
  using ((select public.is_org_staff()));
create policy estimate_version_sections_select on public.estimate_version_sections for select to authenticated
  using ((select public.is_org_staff()));
create policy estimate_version_options_select on public.estimate_version_options for select to authenticated
  using ((select public.is_org_staff()));
create policy estimate_version_lines_select on public.estimate_version_lines for select to authenticated
  using ((select public.is_org_staff()));

-- ───────────────────────── 12 · Helpers ─────────────────────────
-- The same check as require_org_staff (0025), with a message about estimates.
create function public.require_estimate_staff() returns void
language plpgsql stable
set search_path = ''
as $$
begin
  if not public.is_org_staff() then
    raise exception 'Only owner or office can work with estimates.' using errcode = '42501';
  end if;
end;
$$;

-- A yes/no from the form; missing or null is no.
create function public.estimate_flag(p_value jsonb, p_field text) returns boolean
language plpgsql immutable
set search_path = ''
as $$
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return false;
  end if;
  if jsonb_typeof(p_value) <> 'boolean' then
    raise exception '% must be true or false', p_field using errcode = '22023';
  end if;
  return (p_value #>> '{}')::boolean;
end;
$$;

-- A whole number the form must send (library_whole_number, then not missing).
create function public.estimate_required_number(p_value jsonb, p_field text) returns bigint
language plpgsql immutable
set search_path = ''
as $$
declare
  v bigint := public.library_whole_number(p_value, p_field);
begin
  if v is null then
    raise exception '% is required', p_field using errcode = '22023';
  end if;
  return v;
end;
$$;

-- The next draft stamp: now to the millisecond, and always at least a millisecond after the last one.
create function public.estimate_next_stamp(p_previous timestamptz) returns timestamptz
language sql volatile
set search_path = ''
as $$
  select greatest(date_trunc('milliseconds', clock_timestamp()), p_previous + interval '1 millisecond')
$$;

-- Locks an estimate for a change to its draft or versions: the lead first (shared, the order win_lead locks in),
-- then the estimate. Refuses a missing estimate and one whose lead is won or lost.
create function public.estimate_lock_for_change(p_estimate uuid) returns public.estimates
language plpgsql
set search_path = ''
as $$
declare
  v public.estimates;
  v_lead uuid;
  v_stage text;
begin
  select lead_id into v_lead from public.estimates where id = p_estimate;
  if v_lead is null then
    raise exception 'Estimate not found' using errcode = 'P0002';
  end if;
  select stage into v_stage from public.leads where id = v_lead for share;
  if v_stage in ('won', 'lost') then
    raise exception 'This estimate can''t be changed now: the lead is won or lost.' using errcode = '22023';
  end if;
  select * into v from public.estimates where id = p_estimate for update;
  -- Removed while this waited for it (a customer delete): gone, not "someone else changed it" (branch review M-3).
  if not found then
    raise exception 'Estimate not found' using errcode = 'P0002';
  end if;
  return v;
end;
$$;

-- Reads one line of the form and adds it to an option. Keys as the estimate_lines columns; any other is refused.
create function public.estimate_insert_line(p_option uuid, p_sort integer, p_line jsonb) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_kind text;
  v_unit text;
begin
  perform public.library_require_keys(p_line, array['kind', 'item_kind', 'description', 'unit', 'qty_milli', 'unit_cost_cents',
    'markup_bps', 'cost_code_id', 'special_order', 'special_order_note', 'source_item_id', 'source_assembly_id', 'assembly_group',
    'archived_source'], 'a line');
  -- Missing values are named here (22023), not left to the columns' not-null rules.
  v_kind := public.library_text(p_line -> 'kind', 'Kind');
  v_unit := public.library_text(p_line -> 'unit', 'Unit');
  if v_kind is null then
    raise exception 'Kind is required' using errcode = '22023';
  end if;
  if v_unit is null then
    raise exception 'Unit is required' using errcode = '22023';
  end if;
  insert into public.estimate_lines (option_id, sort, kind, item_kind, description, unit, qty_milli, unit_cost_cents, markup_bps,
    cost_code_id, special_order, special_order_note, source_item_id, source_assembly_id, assembly_group, archived_source)
  values (
    p_option,
    p_sort,
    v_kind,
    public.library_text(p_line -> 'item_kind', 'Item kind'),
    coalesce(public.library_text(p_line -> 'description', 'Description'), ''),
    v_unit,
    public.estimate_required_number(p_line -> 'qty_milli', 'Quantity'),
    public.estimate_required_number(p_line -> 'unit_cost_cents', 'Unit cost'),
    public.estimate_required_number(p_line -> 'markup_bps', 'Markup'),
    public.library_id(p_line -> 'cost_code_id', 'Cost code'),
    public.estimate_flag(p_line -> 'special_order', 'Special order'),
    public.library_text(p_line -> 'special_order_note', 'Special order note'),
    public.library_id(p_line -> 'source_item_id', 'Source item'),
    public.library_id(p_line -> 'source_assembly_id', 'Source assembly'),
    public.library_text(p_line -> 'assembly_group', 'Assembly group'),
    public.estimate_flag(p_line -> 'archived_source', 'Archived source')
  );
end;
$$;

-- Writes the draft's sections from the form into an estimate that has none. p_sections is the whole list:
-- [{name, recommended_option_index, options: [{name, lines: [line…]}]}], other keys refused. At most 100 sections,
-- 1 to 3 options each, 2,000 lines counting every option, the recommended option one of the section's own (by its
-- place, 0-based). Then no option may be priced below zero, which a credit larger than the option would do.
create function public.estimate_write_draft(p_estimate uuid, p_sections jsonb) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_section jsonb;
  v_section_sort integer;
  v_option jsonb;
  v_option_sort integer;
  v_line jsonb;
  v_line_sort integer;
  v_count integer;
  v_recommended bigint;
  v_section_id uuid;
  v_option_ids uuid[];
  v_lines integer := 0;
begin
  if p_sections is null or jsonb_typeof(p_sections) <> 'array' then
    raise exception 'The sections must be sent as a list' using errcode = '22023';
  end if;
  if jsonb_array_length(p_sections) > 100 then
    raise exception 'Up to 100 sections in an estimate.' using errcode = '22023';
  end if;
  for v_section, v_section_sort in select e, (o - 1)::integer from jsonb_array_elements(p_sections) with ordinality as t(e, o) loop
    perform public.library_require_keys(v_section, array['name', 'recommended_option_index', 'options'], 'a section');
    if v_section -> 'options' is null or jsonb_typeof(v_section -> 'options') <> 'array' then
      raise exception 'A section''s options must be sent as a list' using errcode = '22023';
    end if;
    v_count := jsonb_array_length(v_section -> 'options');
    if v_count < 1 then
      raise exception 'A section needs at least one option.' using errcode = '22023';
    end if;
    if v_count > 3 then
      raise exception 'Up to three options per section.' using errcode = '22023';
    end if;
    v_recommended := public.library_whole_number(v_section -> 'recommended_option_index', 'Recommended option');
    if v_recommended is null or v_recommended < 0 or v_recommended >= v_count then
      raise exception 'The recommended option must be one of the section''s own options.' using errcode = '22023';
    end if;
    v_section_id := gen_random_uuid();
    v_option_ids := array(select gen_random_uuid() from generate_series(1, v_count));
    insert into public.estimate_sections (id, estimate_id, name, sort, recommended_option_id)
      values (v_section_id, p_estimate, coalesce(public.library_text(v_section -> 'name', 'Section name'), ''), v_section_sort,
        v_option_ids[v_recommended + 1]);
    for v_option, v_option_sort in select e, (o - 1)::integer from jsonb_array_elements(v_section -> 'options') with ordinality as t(e, o) loop
      perform public.library_require_keys(v_option, array['name', 'lines'], 'an option');
      if v_option -> 'lines' is null or jsonb_typeof(v_option -> 'lines') <> 'array' then
        raise exception 'An option''s lines must be sent as a list' using errcode = '22023';
      end if;
      v_lines := v_lines + jsonb_array_length(v_option -> 'lines');
      if v_lines > 2000 then
        raise exception 'Up to 2,000 lines in an estimate, counting every option.' using errcode = '22023';
      end if;
      insert into public.estimate_options (id, section_id, name, sort)
        values (v_option_ids[v_option_sort + 1], v_section_id, coalesce(public.library_text(v_option -> 'name', 'Option name'), ''), v_option_sort);
      for v_line, v_line_sort in select e, (o - 1)::integer from jsonb_array_elements(v_option -> 'lines') with ordinality as t(e, o) loop
        perform public.estimate_insert_line(v_option_ids[v_option_sort + 1], v_line_sort, v_line);
      end loop;
    end loop;
  end loop;
  perform public.estimate_check_option_prices(p_estimate);
end;
$$;

-- No option of the draft priced below zero (spec §5.5). Pricing every line also refuses one over the cap.
create function public.estimate_check_option_prices(p_estimate uuid) returns void
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.estimate_sections s
    join public.estimate_options o on o.section_id = s.id
    join public.estimate_lines l on l.option_id = o.id
    where s.estimate_id = p_estimate
    group by o.id
    having sum(public.estimate_line_price(l.kind, l.qty_milli, l.unit_cost_cents, l.markup_bps)) < 0
  ) then
    raise exception 'A credit can''t be more than the option''s price.' using errcode = '22023';
  end if;
end;
$$;

-- Freezes the estimate's draft as its next version and returns the version's id. The caller has checked who may
-- and locked the estimate (estimate_lock_for_change); win_lead (Part 3) uses this too. Refuses a draft with no lines.
-- Each line's cost code is copied as it reads now (code and name), beside its id.
create function public.estimate_freeze_version(p_estimate uuid, p_label text) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_estimate public.estimates;
  v_version uuid := gen_random_uuid();
  v_number integer;
  v_markup integer;
  v_overhead integer;
  v_cost bigint;
  v_price bigint;
  v_low bigint;
  v_high bigint;
  v_section public.estimate_sections;
  v_new_section uuid;
  v_old_options uuid[];
  v_new_options uuid[];
  i integer;
begin
  select * into v_estimate from public.estimates where id = p_estimate;
  if not exists (
    select 1 from public.estimate_sections s join public.estimate_options o on o.section_id = s.id
      join public.estimate_lines l on l.option_id = o.id where s.estimate_id = p_estimate
  ) then
    raise exception 'Add a line before saving a version.' using errcode = '22023';
  end if;
  select coalesce(max(number), 0) + 1 into v_number from public.estimate_versions where estimate_id = p_estimate;
  select f.default_markup_bps, f.overhead_bps into v_markup, v_overhead from public.company_financial_settings f where f.id;

  with option_totals as (
    select o.section_id, o.id,
      coalesce(sum(case when l.kind = 'credit' then 0 else public.estimate_line_cost(l.qty_milli, l.unit_cost_cents) end), 0) as cost,
      coalesce(sum(public.estimate_line_price(l.kind, l.qty_milli, l.unit_cost_cents, l.markup_bps)), 0) as price
    from public.estimate_sections s
    join public.estimate_options o on o.section_id = s.id
    left join public.estimate_lines l on l.option_id = o.id
    where s.estimate_id = p_estimate
    group by o.section_id, o.id
  ), section_totals as (
    select s.id,
      (select t.cost from option_totals t where t.id = s.recommended_option_id) as cost,
      (select t.price from option_totals t where t.id = s.recommended_option_id) as price,
      (select min(t.price) from option_totals t where t.section_id = s.id) as low,
      (select max(t.price) from option_totals t where t.section_id = s.id) as high
    from public.estimate_sections s where s.estimate_id = p_estimate
  )
  select coalesce(sum(cost), 0), coalesce(sum(price), 0), coalesce(sum(low), 0), coalesce(sum(high), 0)
    into v_cost, v_price, v_low, v_high
    from section_totals;

  insert into public.estimate_versions (id, estimate_id, number, label, title, exclusions, notes, default_markup_bps, overhead_bps,
      cost_cents, price_cents, low_price_cents, high_price_cents)
    values (v_version, p_estimate, v_number, nullif(public.trim_whitespace(p_label), ''), v_estimate.title, v_estimate.exclusions,
      v_estimate.notes, v_markup, v_overhead, v_cost, v_price, v_low, v_high);

  for v_section in select * from public.estimate_sections where estimate_id = p_estimate order by sort loop
    v_new_section := gen_random_uuid();
    v_old_options := array(select o.id from public.estimate_options o where o.section_id = v_section.id order by o.sort);
    v_new_options := array(select gen_random_uuid() from generate_series(1, cardinality(v_old_options)));
    insert into public.estimate_version_sections (id, version_id, name, sort, recommended_option_id)
      values (v_new_section, v_version, v_section.name, v_section.sort,
        v_new_options[array_position(v_old_options, v_section.recommended_option_id)]);
    for i in 1 .. cardinality(v_old_options) loop
      insert into public.estimate_version_options (id, section_id, name, sort, cost_cents, price_cents)
        select v_new_options[i], v_new_section, o.name, o.sort,
          coalesce(sum(case when l.kind = 'credit' then 0 else public.estimate_line_cost(l.qty_milli, l.unit_cost_cents) end), 0),
          coalesce(sum(public.estimate_line_price(l.kind, l.qty_milli, l.unit_cost_cents, l.markup_bps)), 0)
        from public.estimate_options o left join public.estimate_lines l on l.option_id = o.id
        where o.id = v_old_options[i]
        group by o.id, o.name, o.sort;
      insert into public.estimate_version_lines (option_id, sort, kind, item_kind, description, unit, qty_milli, unit_cost_cents,
          markup_bps, cost_code_id, cost_code_code, cost_code_name, special_order, special_order_note, source_item_id, source_assembly_id,
          assembly_group, archived_source, line_cost_cents, line_price_cents)
        select v_new_options[i], l.sort, l.kind, l.item_kind, l.description, l.unit, l.qty_milli, l.unit_cost_cents, l.markup_bps,
          l.cost_code_id, c.code, c.name, l.special_order, l.special_order_note, l.source_item_id, l.source_assembly_id, l.assembly_group,
          l.archived_source,
          case when l.kind = 'credit' then 0 else public.estimate_line_cost(l.qty_milli, l.unit_cost_cents) end,
          public.estimate_line_price(l.kind, l.qty_milli, l.unit_cost_cents, l.markup_bps)
        from public.estimate_lines l left join public.cost_codes c on c.id = l.cost_code_id
        where l.option_id = v_old_options[i];
    end loop;
  end loop;
  return v_version;
end;
$$;

-- What a library item costs a line today (spec §5.4): a labor item with a labor role costs that role's rate in force
-- on the company's today, refused by name when the role has none or it is past a line's cost limit; any other item
-- its own unit cost. library_lines and start_estimate's template pricing (Part 3) both use this.
create function public.estimate_item_unit_cost(p_labor_role public.app_role, p_unit_cost_cents integer) returns integer
language plpgsql stable
set search_path = ''
as $$
declare
  v_cost integer;
begin
  if p_labor_role is null then
    return p_unit_cost_cents;
  end if;
  v_cost := public.current_labor_rate_cents(p_labor_role);
  if v_cost is null then
    raise exception 'Set a labor rate for that role first' using errcode = '22023';
  end if;
  if v_cost > 100000000 then
    raise exception 'That labor rate is over the line cost limit.' using errcode = '22023';
  end if;
  return v_cost;
end;
$$;

revoke execute on function public.estimate_line_cost(bigint, bigint), public.estimate_line_price(text, bigint, bigint, integer),
  public.refuse_version_change(), public.require_estimate_staff(), public.estimate_flag(jsonb, text),
  public.estimate_required_number(jsonb, text), public.estimate_next_stamp(timestamptz), public.estimate_lock_for_change(uuid),
  public.estimate_insert_line(uuid, integer, jsonb), public.estimate_write_draft(uuid, jsonb),
  public.estimate_check_option_prices(uuid), public.estimate_freeze_version(uuid, text),
  public.estimate_item_unit_cost(public.app_role, integer) from public, anon, authenticated;

-- ───────────────────────── 13 · Estimate functions ─────────────────────────
-- Starts the lead's estimate, titled from the lead's description ("Estimate" if it is blank): an empty draft, or with
-- p_template the template's sections, options and lines at today's prices (estimate_template_priced, Part 3,
-- which names a line or option that can't be priced today), checked as any draft save is (estimate_write_draft). A lead in New, Contacted or Site visit moves to Estimating,
-- logged as set_lead_stage logs it (its stall timer restarts). Other owners and office are told. The templates
-- table and its pricing helpers are in Part 3; plpgsql resolves them when the function runs.
create function public.start_estimate(p_lead uuid, p_template uuid default null) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.leads;
  v_estimate uuid;
  v_body jsonb;
  v_default integer;
begin
  perform public.require_estimate_staff();
  v := public.lock_open_lead(p_lead);
  if p_template is not null then
    select body into v_body from public.estimate_templates where id = p_template;
    if not found then
      raise exception 'Template not found' using errcode = 'P0002';
    end if;
  end if;
  insert into public.estimates (lead_id, title)
    values (p_lead, coalesce(nullif(public.trim_whitespace(left(public.trim_whitespace(v.description), 120)), ''), 'Estimate'))
    returning id into v_estimate;
  if v_body is not null then
    select f.default_markup_bps into v_default from public.company_financial_settings f where f.id;
    perform public.estimate_write_draft(v_estimate, public.estimate_template_priced(v_body, v_default));
  end if;
  perform public.log_lead(p_lead, 'system', 'Estimate started');
  if v.stage in ('new', 'contacted', 'site_visit') then
    update public.leads set stage = 'estimating', stage_entered_at = now(), stall_reminded_at = null where id = p_lead;
    perform public.log_lead(p_lead, 'stage', 'Moved to ' || public.lead_stage_label('estimating'));
  end if;
  perform public.notify_org_staff('estimate_started', public.notification_title('Estimate started: ', public.lead_display_name(p_lead)),
    '/office/leads/' || p_lead || '/estimate', 'estimate', v_estimate);
  return v_estimate;
end;
$$;

-- Saves the whole draft (spec §6) and returns its new stamp. p_expected is the stamp the screen loaded; if anyone
-- saved since, nothing is written and the caller is told to reload (40001). Title, exclusions and notes are trimmed;
-- blank exclusions or notes are cleared.
create function public.save_estimate_draft(
  p_estimate uuid, p_expected timestamptz, p_title text, p_sections jsonb, p_exclusions text default null, p_notes text default null
) returns timestamptz
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.estimates;
  v_stamp timestamptz;
begin
  perform public.require_estimate_staff();
  v := public.estimate_lock_for_change(p_estimate);
  if v.draft_saved_at is distinct from p_expected then
    raise exception 'Someone else changed this estimate. Reload to see it.' using errcode = '40001';
  end if;
  delete from public.estimate_sections where estimate_id = p_estimate;
  perform public.estimate_write_draft(p_estimate, p_sections);
  v_stamp := public.estimate_next_stamp(v.draft_saved_at);
  update public.estimates
    set title = coalesce(public.trim_whitespace(p_title), ''),
      exclusions = nullif(public.trim_whitespace(p_exclusions), ''),
      notes = nullif(public.trim_whitespace(p_notes), ''),
      draft_saved_at = v_stamp
    where id = p_estimate;
  return v_stamp;
end;
$$;

-- The lines to add for one library item or assembly at a quantity (thousandths), in the draft's line form, with
-- today's prices copied (spec §5.4): a labor item with a labor role costs that role's rate in force today; an item
-- with no markup gets the company's default markup, or 0 while that is not set. An assembly's items come at
-- qty_per_unit × quantity (half up), sharing one new assembly_group; an item archived since it went into the
-- assembly comes at its saved cost, marked archived_source. Nothing is written.
create function public.library_lines(p_item uuid default null, p_assembly uuid default null, p_qty_milli bigint default null) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_default integer;
  v_group text := gen_random_uuid()::text;
  v_lines jsonb := '[]'::jsonb;
  v_item public.cost_items;
  v_assembly public.assemblies;
  v_qty numeric;
  v_cost integer;
  r record;
begin
  perform public.require_estimate_staff();
  if (p_item is null) = (p_assembly is null) then
    raise exception 'Pick one item or one assembly' using errcode = '22023';
  end if;
  if p_qty_milli is null or p_qty_milli < 0 or p_qty_milli > 1000000000 then
    raise exception 'Quantity must be from 0 to 1,000,000' using errcode = '22023';
  end if;
  select f.default_markup_bps into v_default from public.company_financial_settings f where f.id;

  if p_item is not null then
    select * into v_item from public.cost_items where id = p_item;
    if not found then
      raise exception 'Cost item not found' using errcode = 'P0002';
    end if;
    if v_item.archived_at is not null then
      raise exception 'That item is archived' using errcode = '22023';
    end if;
  else
    select * into v_assembly from public.assemblies where id = p_assembly;
    if not found then
      raise exception 'Assembly not found' using errcode = 'P0002';
    end if;
    if v_assembly.archived_at is not null then
      raise exception 'That assembly is archived' using errcode = '22023';
    end if;
  end if;

  for r in
    select i.id, i.kind, i.name, i.unit, i.unit_cost_cents, i.markup_bps, i.cost_code_id, i.labor_role, i.archived_at,
      case when p_item is not null then p_qty_milli::numeric else round(a.qty_per_unit_milli::numeric * p_qty_milli / 1000) end as qty
    from public.cost_items i
    left join public.assembly_items a on a.cost_item_id = i.id and a.assembly_id = p_assembly
    where (p_item is not null and i.id = p_item) or (p_assembly is not null and a.assembly_id = p_assembly)
    order by a.sort nulls first
  loop
    v_qty := r.qty;
    if v_qty > 1000000000 then
      raise exception 'That quantity is too large for this assembly' using errcode = '22023';
    end if;
    v_cost := public.estimate_item_unit_cost(r.labor_role, r.unit_cost_cents);
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'kind', 'item',
      'item_kind', r.kind,
      'description', r.name,
      'unit', r.unit,
      'qty_milli', v_qty::bigint,
      'unit_cost_cents', v_cost,
      'markup_bps', coalesce(r.markup_bps, v_default, 0),
      'cost_code_id', r.cost_code_id,
      'special_order', false,
      'special_order_note', null,
      'source_item_id', r.id,
      'source_assembly_id', p_assembly,
      'assembly_group', case when p_assembly is not null then v_group end,
      'archived_source', r.archived_at is not null
    ));
  end loop;
  return v_lines;
end;
$$;

-- Freezes the draft as the next version (1, 2, 3…) with the company's markup and overhead now, and returns its id.
-- p_expected is the draft stamp the screen shows: a draft someone else saved since is never frozen unseen (40001).
-- A draft that says the same as the latest version (Win's comparison, estimate_has_unsaved_changes: sections,
-- options, lines, title, exclusions and notes) is refused with "Nothing has changed since version N.", so a
-- double-tapped Save version makes one version (branch review M-7). The lead's owner is told when someone else saved it.
create function public.save_estimate_version(p_estimate uuid, p_expected timestamptz, p_label text default null) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.estimates;
  v_version uuid;
  v_number integer;
  v_owner uuid;
begin
  perform public.require_estimate_staff();
  v := public.estimate_lock_for_change(p_estimate);
  if v.draft_saved_at is distinct from p_expected then
    raise exception 'Someone else changed this estimate. Reload to see it.' using errcode = '40001';
  end if;
  select max(number) into v_number from public.estimate_versions where estimate_id = p_estimate;
  -- With no line the freeze below says "Add a line"; estimate_has_unsaved_changes answers false for that too.
  if v_number is not null and not public.estimate_has_unsaved_changes(p_estimate) and exists (
    select 1 from public.estimate_sections s join public.estimate_options o on o.section_id = s.id
      join public.estimate_lines l on l.option_id = o.id where s.estimate_id = p_estimate
  ) then
    raise exception 'Nothing has changed since version %.', v_number using errcode = '22023';
  end if;
  v_version := public.estimate_freeze_version(p_estimate, p_label);
  select number into v_number from public.estimate_versions where id = v_version;
  select owner_id into v_owner from public.leads where id = v.lead_id;
  if v_owner is distinct from auth.uid() then
    perform public.notify(v_owner, 'estimate_version_saved',
      public.notification_title('Version ' || v_number || ' saved: ', public.lead_display_name(v.lead_id)), null,
      '/office/leads/' || v.lead_id || '/estimate', 'estimate', p_estimate);
  end if;
  return v_version;
end;
$$;

-- Replaces the draft with a copy of one of its versions (start again from an older version), title, exclusions and
-- notes included, and returns the draft's new stamp. p_expected is the draft stamp the screen shows, so a draft
-- someone else saved since is never overwritten unseen (40001). The version itself is untouched.
create function public.copy_version_to_draft(p_version uuid, p_expected timestamptz) returns timestamptz
language plpgsql security definer
set search_path = ''
as $$
declare
  v_version public.estimate_versions;
  v public.estimates;
  v_stamp timestamptz;
  v_section public.estimate_version_sections;
  v_new_section uuid;
  v_old_options uuid[];
  v_new_options uuid[];
  i integer;
begin
  perform public.require_estimate_staff();
  select * into v_version from public.estimate_versions where id = p_version;
  if not found then
    raise exception 'Version not found' using errcode = 'P0002';
  end if;
  v := public.estimate_lock_for_change(v_version.estimate_id);
  if v.draft_saved_at is distinct from p_expected then
    raise exception 'Someone else changed this estimate. Reload to see it.' using errcode = '40001';
  end if;
  delete from public.estimate_sections where estimate_id = v.id;
  for v_section in select * from public.estimate_version_sections where version_id = p_version order by sort loop
    v_new_section := gen_random_uuid();
    v_old_options := array(select o.id from public.estimate_version_options o where o.section_id = v_section.id order by o.sort);
    v_new_options := array(select gen_random_uuid() from generate_series(1, cardinality(v_old_options)));
    insert into public.estimate_sections (id, estimate_id, name, sort, recommended_option_id)
      values (v_new_section, v.id, v_section.name, v_section.sort, v_new_options[array_position(v_old_options, v_section.recommended_option_id)]);
    for i in 1 .. cardinality(v_old_options) loop
      insert into public.estimate_options (id, section_id, name, sort)
        select v_new_options[i], v_new_section, o.name, o.sort from public.estimate_version_options o where o.id = v_old_options[i];
      insert into public.estimate_lines (option_id, sort, kind, item_kind, description, unit, qty_milli, unit_cost_cents, markup_bps,
          cost_code_id, special_order, special_order_note, source_item_id, source_assembly_id, assembly_group, archived_source)
        select v_new_options[i], l.sort, l.kind, l.item_kind, l.description, l.unit, l.qty_milli, l.unit_cost_cents, l.markup_bps,
          l.cost_code_id, l.special_order, l.special_order_note, l.source_item_id, l.source_assembly_id, l.assembly_group, l.archived_source
        from public.estimate_version_lines l where l.option_id = v_old_options[i];
    end loop;
  end loop;
  v_stamp := public.estimate_next_stamp(v.draft_saved_at);
  update public.estimates
    set title = v_version.title, exclusions = v_version.exclusions, notes = v_version.notes, draft_saved_at = v_stamp
    where id = v.id;
  return v_stamp;
end;
$$;

revoke execute on function public.start_estimate(uuid, uuid), public.save_estimate_draft(uuid, timestamptz, text, jsonb, text, text),
  public.library_lines(uuid, uuid, bigint), public.save_estimate_version(uuid, timestamptz, text), public.copy_version_to_draft(uuid, timestamptz)
  from public, anon;
grant execute on function public.start_estimate(uuid, uuid), public.save_estimate_draft(uuid, timestamptz, text, jsonb, text, text),
  public.library_lines(uuid, uuid, bigint), public.save_estimate_version(uuid, timestamptz, text), public.copy_version_to_draft(uuid, timestamptz)
  to authenticated;

-- ───────────────────────── 14 · Audit ─────────────────────────
-- The estimate and each version are audited. The draft's sections, options and lines are not (replaced whole on
-- each save; frozen versions are the record), nor the version's own (immutable copies; the version row records who
-- and when): see tests/isolated/audit-coverage.test.ts.
insert into public.audit_field_policy (table_name, columns, key_columns) values
  ('estimates', array['id', 'lead_id', 'job_id', 'title', 'exclusions', 'notes', 'draft_saved_at', 'created_at', 'created_by'], array['id']),
  ('estimate_versions', array['id', 'estimate_id', 'number', 'label', 'saved_at', 'saved_by', 'title', 'exclusions', 'notes',
    'default_markup_bps', 'overhead_bps', 'cost_cents', 'price_cents', 'low_price_cents', 'high_price_cents'], array['id']);
create trigger audit_capture after insert or update or delete on public.estimates
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.estimate_versions
  for each row execute function audit.capture();

-- ═════════════════════════ Part 3 · Win, customer delete and templates ═════════════════════════
-- Win carries the lead's estimate to the job, saving unsaved draft changes as a version first (spec §5.6); deleting
-- that job unlinks it (estimates.job_id on delete set null) and winning again links the new job. delete_customer
-- removes the customer's estimates with their drafts and versions: the one path past the version lock. Templates are
-- saved estimate structures; starting an estimate from one copies it into the draft at today's library prices (§5.7).

-- ───────────────────────── 15 · Templates ─────────────────────────
-- body is the draft's form (save_estimate_draft's p_sections): [{name, recommended_option_index, options: [{name,
-- lines: [line…]}]}], each line with every estimate_lines key. Only sections, options and lines: no title,
-- exclusions or notes, which belong to one customer's job. The same limits as a draft, and at least one line.
create table public.estimate_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null constraint estimate_templates_name_length check (char_length(public.trim_whitespace(name)) between 1 and 120),
  -- One of company_settings.trades when saved (save_estimate_template checks), or none.
  trade text constraint estimate_templates_trade_length check (trade is null or char_length(public.trim_whitespace(trade)) between 1 and 120),
  body jsonb not null constraint estimate_templates_body_list check (jsonb_typeof(body) = 'array'),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Owner and office read; no direct writes for anyone. is_org_staff() in a sub-select (once per query, 0029/0032).
alter table public.estimate_templates enable row level security;
alter table public.estimate_templates force row level security;
revoke all on public.estimate_templates from anon, authenticated;
grant select on public.estimate_templates to authenticated;
create policy estimate_templates_select on public.estimate_templates for select to authenticated
  using ((select public.is_org_staff()));

insert into public.audit_field_policy (table_name, columns, key_columns) values
  ('estimate_templates', array['id', 'name', 'trade', 'body', 'created_at', 'created_by', 'updated_at'], array['id']);
create trigger audit_capture after insert or update or delete on public.estimate_templates
  for each row execute function audit.capture();

-- ───────────────────────── 16 · Draft, version and template bodies ─────────────────────────
-- The draft of an estimate in the body form, read in one statement (one snapshot), in order.
create function public.estimate_draft_body(p_estimate uuid) returns jsonb
language sql stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'name', s.name,
      'recommended_option_index', (select o.sort from public.estimate_options o where o.id = s.recommended_option_id),
      'options', (
        select jsonb_agg(jsonb_build_object('name', o.name, 'lines', (
            select coalesce(jsonb_agg(to_jsonb(l) - 'id' - 'option_id' - 'sort' order by l.sort), '[]'::jsonb)
            from public.estimate_lines l where l.option_id = o.id
          )) order by o.sort)
        from public.estimate_options o where o.section_id = s.id)
    ) order by s.sort), '[]'::jsonb)
  from public.estimate_sections s where s.estimate_id = p_estimate
$$;

-- A version in the same form (its computed line cost and price, and its cost code snapshot, left out).
create function public.estimate_version_body(p_version uuid) returns jsonb
language sql stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'name', s.name,
      'recommended_option_index', (select o.sort from public.estimate_version_options o where o.id = s.recommended_option_id),
      'options', (
        select jsonb_agg(jsonb_build_object('name', o.name, 'lines', (
            select coalesce(jsonb_agg(to_jsonb(l) - 'id' - 'option_id' - 'sort' - 'line_cost_cents' - 'line_price_cents' - 'cost_code_code'
                - 'cost_code_name' order by l.sort), '[]'::jsonb)
            from public.estimate_version_lines l where l.option_id = o.id
          )) order by o.sort)
        from public.estimate_version_options o where o.section_id = s.id)
    ) order by s.sort), '[]'::jsonb)
  from public.estimate_version_sections s where s.version_id = p_version
$$;

-- Whether Win must save the draft as a version first: the draft has a line, and there is no version yet or the
-- draft (its sections, options and lines, title, exclusions and notes) differs from the latest version. A draft
-- emptied of every line after version N answers false: Win then saves nothing and links the job to version N, the
-- latest saved, and the emptied draft is not kept as a version (branch review M-9; spec §5.6). Compared
-- by content, not by stamps: the draft's stamp is kept to the millisecond and a version's saved_at is not, so a
-- draft saved in the same millisecond as a version could not be told apart by time.
create function public.estimate_has_unsaved_changes(p_estimate uuid) returns boolean
language plpgsql stable
set search_path = ''
as $$
declare
  v public.estimates;
  v_latest public.estimate_versions;
begin
  select * into v from public.estimates where id = p_estimate;
  if not exists (
    select 1 from public.estimate_sections s join public.estimate_options o on o.section_id = s.id
      join public.estimate_lines l on l.option_id = o.id where s.estimate_id = p_estimate
  ) then
    return false;
  end if;
  select * into v_latest from public.estimate_versions where estimate_id = p_estimate order by number desc limit 1;
  if not found then
    return true;
  end if;
  return (v.title, v.exclusions, v.notes) is distinct from (v_latest.title, v_latest.exclusions, v_latest.notes)
    or public.estimate_draft_body(p_estimate) is distinct from public.estimate_version_body(v_latest.id);
end;
$$;

-- One line of a template body, checked and returned with every key in its stored type: the same rules as an
-- estimate_lines row (kinds, units, bounds, credit and allowance shapes, the price cap), refused here with 22023
-- (the price cap with 22003, as estimate_line_price), and the library ids it names must exist.
create function public.estimate_body_line(p_line jsonb) returns jsonb
language plpgsql stable
set search_path = ''
as $$
declare
  v_kind text;
  v_item_kind text;
  v_description text;
  v_unit text;
  v_qty bigint;
  v_cost bigint;
  v_markup bigint;
  v_code uuid;
  v_special boolean;
  v_note text;
  v_item uuid;
  v_assembly uuid;
  v_group text;
begin
  perform public.library_require_keys(p_line, array['kind', 'item_kind', 'description', 'unit', 'qty_milli', 'unit_cost_cents',
    'markup_bps', 'cost_code_id', 'special_order', 'special_order_note', 'source_item_id', 'source_assembly_id', 'assembly_group',
    'archived_source'], 'a line');
  v_kind := public.library_text(p_line -> 'kind', 'Kind');
  if v_kind is null or v_kind not in ('item', 'allowance', 'credit') then
    raise exception 'A line''s kind must be item, allowance or credit' using errcode = '22023';
  end if;
  v_item_kind := public.library_text(p_line -> 'item_kind', 'Item kind');
  if v_item_kind is not null and (v_kind <> 'item' or v_item_kind not in ('material', 'labor', 'subcontract', 'equipment', 'permit_fee')) then
    raise exception 'Only an item line has an item kind, and it must be a library kind' using errcode = '22023';
  end if;
  v_description := public.library_text(p_line -> 'description', 'Description');
  if v_description is null or char_length(v_description) > 500 then
    raise exception 'Each line needs a description of up to 500 characters' using errcode = '22023';
  end if;
  v_unit := public.library_text(p_line -> 'unit', 'Unit');
  if v_unit is null or v_unit not in ('each', 'hour', 'day', 'sq_ft', 'linear_ft', 'sq_yd', 'square', 'cu_yd', 'sheet', 'bundle',
    'gallon', 'lump_sum') then
    raise exception 'A line''s unit must be one of the estimate units' using errcode = '22023';
  end if;
  v_qty := public.estimate_required_number(p_line -> 'qty_milli', 'Quantity');
  v_cost := public.estimate_required_number(p_line -> 'unit_cost_cents', 'Unit cost');
  v_markup := public.estimate_required_number(p_line -> 'markup_bps', 'Markup');
  if v_qty < 0 or v_qty > 1000000000 then
    raise exception 'Quantity must be from 0 to 1,000,000' using errcode = '22023';
  end if;
  if v_cost < 0 or v_cost > 100000000 then
    raise exception 'Unit cost must be from $0.00 to $1,000,000.00' using errcode = '22023';
  end if;
  if v_markup < 0 or v_markup > 50000 then
    raise exception 'Markup must be from 0%% to 500%%' using errcode = '22023';
  end if;
  if v_kind = 'credit' and (v_qty <> 1000 or v_markup <> 0 or v_unit <> 'lump_sum') then
    raise exception 'A credit is a lump sum of one with no markup' using errcode = '22023';
  end if;
  if v_kind = 'allowance' and (v_qty <> 1000 or v_unit <> 'lump_sum') then
    raise exception 'An allowance is a lump sum of one' using errcode = '22023';
  end if;
  v_special := public.estimate_flag(p_line -> 'special_order', 'Special order');
  v_note := public.library_text(p_line -> 'special_order_note', 'Special order note');
  if v_note is not null and (not v_special or char_length(v_note) > 500) then
    raise exception 'A special order note goes on a special order line, up to 500 characters' using errcode = '22023';
  end if;
  v_group := public.library_text(p_line -> 'assembly_group', 'Assembly group');
  if v_group is not null and char_length(v_group) > 120 then
    raise exception 'Assembly group is too long' using errcode = '22023';
  end if;
  v_code := public.library_id(p_line -> 'cost_code_id', 'Cost code');
  if v_code is not null and not exists (select 1 from public.cost_codes where id = v_code) then
    raise exception 'That cost code is gone' using errcode = '22023';
  end if;
  v_item := public.library_id(p_line -> 'source_item_id', 'Source item');
  if v_item is not null and not exists (select 1 from public.cost_items where id = v_item) then
    raise exception 'That library item is gone' using errcode = '22023';
  end if;
  v_assembly := public.library_id(p_line -> 'source_assembly_id', 'Source assembly');
  if v_assembly is not null and not exists (select 1 from public.assemblies where id = v_assembly) then
    raise exception 'That assembly is gone' using errcode = '22023';
  end if;
  -- Refuses a line priced over the cap.
  perform public.estimate_line_price(v_kind, v_qty, v_cost, v_markup::integer);
  return jsonb_build_object(
    'kind', v_kind,
    'item_kind', v_item_kind,
    'description', v_description,
    'unit', v_unit,
    'qty_milli', v_qty,
    'unit_cost_cents', v_cost,
    'markup_bps', v_markup,
    'cost_code_id', v_code,
    'special_order', v_special,
    'special_order_note', v_note,
    'source_item_id', v_item,
    'source_assembly_id', v_assembly,
    'assembly_group', v_group,
    'archived_source', public.estimate_flag(p_line -> 'archived_source', 'Archived source')
  );
end;
$$;

-- A whole template body, checked with a draft's limits (estimate_write_draft's messages) and returned in the stored
-- form: at most 100 sections, 1 to 3 options each with a name, the recommended option one of the section's own,
-- 1 to 2,000 lines counting every option, no option priced below zero.
create function public.estimate_template_body(p_body jsonb) returns jsonb
language plpgsql stable
set search_path = ''
as $$
declare
  v_section jsonb;
  v_option jsonb;
  v_line jsonb;
  v_count integer;
  v_recommended bigint;
  v_name text;
  v_options jsonb;
  v_lines jsonb;
  v_price bigint;
  v_total integer := 0;
  v_result jsonb := '[]'::jsonb;
begin
  if p_body is null or jsonb_typeof(p_body) <> 'array' then
    raise exception 'The sections must be sent as a list' using errcode = '22023';
  end if;
  if jsonb_array_length(p_body) > 100 then
    raise exception 'Up to 100 sections in an estimate.' using errcode = '22023';
  end if;
  for v_section in select e from jsonb_array_elements(p_body) with ordinality as t(e, o) order by o loop
    perform public.library_require_keys(v_section, array['name', 'recommended_option_index', 'options'], 'a section');
    v_name := public.library_text(v_section -> 'name', 'Section name');
    if v_name is null or char_length(v_name) > 120 then
      raise exception 'Each section needs a name of up to 120 characters' using errcode = '22023';
    end if;
    if v_section -> 'options' is null or jsonb_typeof(v_section -> 'options') <> 'array' then
      raise exception 'A section''s options must be sent as a list' using errcode = '22023';
    end if;
    v_count := jsonb_array_length(v_section -> 'options');
    if v_count < 1 then
      raise exception 'A section needs at least one option.' using errcode = '22023';
    end if;
    if v_count > 3 then
      raise exception 'Up to three options per section.' using errcode = '22023';
    end if;
    v_recommended := public.library_whole_number(v_section -> 'recommended_option_index', 'Recommended option');
    if v_recommended is null or v_recommended < 0 or v_recommended >= v_count then
      raise exception 'The recommended option must be one of the section''s own options.' using errcode = '22023';
    end if;
    v_options := '[]'::jsonb;
    for v_option in select e from jsonb_array_elements(v_section -> 'options') with ordinality as t(e, o) order by o loop
      perform public.library_require_keys(v_option, array['name', 'lines'], 'an option');
      if v_option -> 'lines' is null or jsonb_typeof(v_option -> 'lines') <> 'array' then
        raise exception 'An option''s lines must be sent as a list' using errcode = '22023';
      end if;
      v_total := v_total + jsonb_array_length(v_option -> 'lines');
      if v_total > 2000 then
        raise exception 'Up to 2,000 lines in an estimate, counting every option.' using errcode = '22023';
      end if;
      v_lines := '[]'::jsonb;
      v_price := 0;
      for v_line in select e from jsonb_array_elements(v_option -> 'lines') with ordinality as t(e, o) order by o loop
        v_line := public.estimate_body_line(v_line);
        v_price := v_price + public.estimate_line_price(v_line ->> 'kind', (v_line ->> 'qty_milli')::bigint,
          (v_line ->> 'unit_cost_cents')::bigint, (v_line ->> 'markup_bps')::integer);
        v_lines := v_lines || jsonb_build_array(v_line);
      end loop;
      if v_price < 0 then
        raise exception 'A credit can''t be more than the option''s price.' using errcode = '22023';
      end if;
      v_name := public.library_text(v_option -> 'name', 'Option name');
      if v_name is null or char_length(v_name) > 120 then
        raise exception 'Each option needs a name of up to 120 characters' using errcode = '22023';
      end if;
      v_options := v_options || jsonb_build_array(jsonb_build_object('name', v_name, 'lines', v_lines));
    end loop;
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'name', public.library_text(v_section -> 'name', 'Section name'),
      'recommended_option_index', v_recommended,
      'options', v_options));
  end loop;
  if v_total = 0 then
    raise exception 'Add a line before saving a template.' using errcode = '22023';
  end if;
  return v_result;
end;
$$;

-- One template line at today's prices (spec §5.7). An item line from the library is repriced as library_lines
-- prices it: the item's unit cost or its labor role's rate today, its markup or the company default (0 while that
-- is not set). Its source item archived, gone, or now sold by another unit or of another kind: kept at the
-- template's cost and markup, marked archived_source ("Item archived, check the price").
-- Typed lines, allowances and credits keep the cost saved in the template.
create function public.estimate_template_line_priced(p_line jsonb, p_default_markup integer) returns jsonb
language plpgsql stable
set search_path = ''
as $$
declare
  v_item public.cost_items;
begin
  if p_line ->> 'kind' <> 'item' or p_line ->> 'source_item_id' is null then
    return p_line;
  end if;
  select * into v_item from public.cost_items where id = (p_line ->> 'source_item_id')::uuid;
  -- An item whose unit or kind changed since would price something else now (a bundle line at a square's price, an
  -- hour's rate on a bundle): kept and marked, like an archived one.
  if not found or v_item.archived_at is not null or v_item.unit is distinct from p_line ->> 'unit'
    or v_item.kind is distinct from p_line ->> 'item_kind' then
    return p_line || jsonb_build_object('archived_source', true);
  end if;
  return p_line || jsonb_build_object(
    'unit_cost_cents', public.estimate_item_unit_cost(v_item.labor_role, v_item.unit_cost_cents),
    'markup_bps', coalesce(v_item.markup_bps, p_default_markup, 0),
    'archived_source', false);
end;
$$;

-- A template body with every line priced for today, in order. A line that can't be priced today (its labor role has
-- no rate or one over the line cost limit, or it now prices over the cap) or an option whose credit is now more than
-- its lines is refused by place and name (22023: "This template can't be used: section 2, option 1, line 3
-- ("Roofer"): Set a labor rate for that role first."), so the person knows what to fix (branch review M-10).
-- Places count from 1; a description or name is cut to 60 characters in the message.
create function public.estimate_template_priced(p_body jsonb, p_default_markup integer) returns jsonb
language plpgsql stable
set search_path = ''
as $$
declare
  v_section jsonb;
  v_section_n integer;
  v_option jsonb;
  v_option_n integer;
  v_line jsonb;
  v_line_n integer;
  v_priced jsonb;
  v_lines jsonb;
  v_options jsonb;
  v_price bigint;
  v_result jsonb := '[]'::jsonb;
  v_message text;
begin
  for v_section, v_section_n in select e, o::integer from jsonb_array_elements(p_body) with ordinality as t(e, o) order by o loop
    v_options := '[]'::jsonb;
    for v_option, v_option_n in select e, o::integer from jsonb_array_elements(v_section -> 'options') with ordinality as t(e, o) order by o loop
      v_lines := '[]'::jsonb;
      v_price := 0;
      for v_line, v_line_n in select e, o::integer from jsonb_array_elements(v_option -> 'lines') with ordinality as t(e, o) order by o loop
        begin
          v_priced := public.estimate_template_line_priced(v_line, p_default_markup);
          v_price := v_price + public.estimate_line_price(v_priced ->> 'kind', (v_priced ->> 'qty_milli')::bigint,
            (v_priced ->> 'unit_cost_cents')::bigint, (v_priced ->> 'markup_bps')::integer);
        exception when sqlstate '22023' or sqlstate '22003' then
          get stacked diagnostics v_message = message_text;
          raise exception 'This template can''t be used: section %, option %, line % ("%"): %.', v_section_n, v_option_n, v_line_n,
            left(coalesce(v_line ->> 'description', ''), 60), rtrim(v_message, '.') using errcode = '22023';
        end;
        v_lines := v_lines || jsonb_build_array(v_priced);
      end loop;
      if v_price < 0 then
        raise exception 'This template can''t be used: section %, option % ("%"): A credit can''t be more than the option''s price.',
          v_section_n, v_option_n, left(coalesce(v_option ->> 'name', ''), 60) using errcode = '22023';
      end if;
      v_options := v_options || jsonb_build_array(jsonb_build_object('name', v_option -> 'name', 'lines', v_lines));
    end loop;
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'name', v_section -> 'name',
      'recommended_option_index', v_section -> 'recommended_option_index',
      'options', v_options));
  end loop;
  return v_result;
end;
$$;

revoke execute on function public.estimate_draft_body(uuid), public.estimate_version_body(uuid), public.estimate_has_unsaved_changes(uuid),
  public.estimate_body_line(jsonb), public.estimate_template_body(jsonb), public.estimate_template_line_priced(jsonb, integer),
  public.estimate_template_priced(jsonb, integer) from public, anon, authenticated;

-- ───────────────────────── 17 · Saving and deleting templates ─────────────────────────
-- (Starting an estimate from a template is start_estimate's p_template, §13.)
-- p_id null adds a template; otherwise replaces that one's name, trade and body (the whole form). The body comes
-- from exactly one of: an estimate's draft (p_from_estimate), one of its versions (p_from_version) or the body as
-- sent (p_body, the library's editor), and is checked and stored in the draft's form. From a draft, p_expected is the
-- draft stamp the screen shows (required; refused 40001 when someone saved since). Returns the template's id.
-- p_name has a default only because the arguments after p_id do; a missing name is refused by the name check.
create function public.save_estimate_template(
  p_id uuid default null, p_name text default null, p_trade text default null, p_from_estimate uuid default null,
  p_from_version uuid default null, p_body jsonb default null, p_expected timestamptz default null
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid := p_id;
  v_name text := coalesce(public.trim_whitespace(p_name), '');
  v_trade text := nullif(public.trim_whitespace(p_trade), '');
  v_body jsonb;
  v_current public.estimate_templates;
  v_lead uuid;
  v_stamp timestamptz;
begin
  perform public.require_estimate_staff();
  if (p_from_estimate is not null)::integer + (p_from_version is not null)::integer + (p_body is not null)::integer <> 1 then
    raise exception 'Save a template from one estimate, one version or one list of sections' using errcode = '22023';
  end if;
  if p_expected is not null and p_from_estimate is null then
    raise exception 'A draft stamp goes only with an estimate''s draft' using errcode = '22023';
  end if;
  if p_from_estimate is not null then
    -- The draft the screen showed (p_expected, required), held still until this commits: the lead shared, then the
    -- estimate shared (estimate_lock_for_change's order). A draft someone saved since is refused before anything is
    -- saved, so "Reload" always means nothing was saved (re-review of branch fix 1–6). A won or lost lead's estimate
    -- may be saved as a template on purpose: a template is a read-only copy and changes nothing on the estimate.
    select lead_id into v_lead from public.estimates where id = p_from_estimate;
    if v_lead is null then
      raise exception 'Estimate not found' using errcode = 'P0002';
    end if;
    perform 1 from public.leads where id = v_lead for share;
    select draft_saved_at into v_stamp from public.estimates where id = p_from_estimate for share;
    if not found then
      raise exception 'Estimate not found' using errcode = 'P0002';
    end if;
    if p_expected is null then
      raise exception 'Reload the estimate and try again.' using errcode = '22023';
    end if;
    if v_stamp is distinct from p_expected then
      raise exception 'Someone else changed this estimate. Reload to see it.' using errcode = '40001';
    end if;
    v_body := public.estimate_draft_body(p_from_estimate);
  elsif p_from_version is not null then
    if not exists (select 1 from public.estimate_versions where id = p_from_version) then
      raise exception 'Version not found' using errcode = 'P0002';
    end if;
    v_body := public.estimate_version_body(p_from_version);
  else
    v_body := p_body;
  end if;
  v_body := public.estimate_template_body(v_body);

  if v_id is not null then
    select * into v_current from public.estimate_templates where id = v_id for update;
    if not found then
      raise exception 'Template not found' using errcode = 'P0002';
    end if;
  end if;
  perform public.require_company_trade(v_trade, v_current.trade);
  if v_id is null then
    insert into public.estimate_templates (name, trade, body) values (v_name, v_trade, v_body) returning id into v_id;
  else
    update public.estimate_templates set name = v_name, trade = v_trade, body = v_body, updated_at = now() where id = v_id;
  end if;
  return v_id;
end;
$$;

-- Removes a template. Estimates started from it are not affected (they hold their own copy).
create function public.delete_estimate_template(p_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.require_estimate_staff();
  delete from public.estimate_templates where id = p_id;
  if not found then
    raise exception 'Template not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.save_estimate_template(uuid, text, text, uuid, uuid, jsonb, timestamptz), public.delete_estimate_template(uuid)
  from public, anon;
grant execute on function public.save_estimate_template(uuid, text, text, uuid, uuid, jsonb, timestamptz), public.delete_estimate_template(uuid)
  to authenticated;

-- ───────────────────────── 18 · Win carries the estimate ─────────────────────────
-- As in 0033, plus the lead's estimate: locked after the lead (the order estimate_lock_for_change takes), its draft
-- saved as a version first when it has a line and differs from the latest version or has none
-- (estimate_has_unsaved_changes), then linked to the new job. A draft emptied of every line after a version saves
-- nothing, and the job is linked to the latest saved version (branch review M-9). A repeat Win returns the job before
-- any of this, so nothing more is saved. A lead with no estimate wins as before.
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
  v_estimate uuid;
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
  select id into v_estimate from public.estimates where lead_id = p_lead for update;

  insert into public.jobs (name, status, property_id, customer_id, lead_id, work_details)
    values (btrim(p_job_name), 'pre_construction', v.property_id, v.customer_id, p_lead, nullif(public.trim_whitespace(v.description), ''))
    returning id into v_job;
  if v_estimate is not null then
    if public.estimate_has_unsaved_changes(v_estimate) then
      perform public.estimate_freeze_version(v_estimate, 'Saved when the lead was won');
    end if;
    update public.estimates set job_id = v_job where id = v_estimate;
  end if;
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

-- ───────────────────────── 19 · Deleting a customer removes their estimates ─────────────────────────
-- As in 0031, plus their estimates with drafts and versions (spec §5.6), the notifications about those estimates
-- (their titles name the customer), every notification email about their leads and estimates, their leads locked
-- before their estimates, and the estimates' and versions' audit details (title, exclusions and notes
-- can hold personal details), wiped as the other rows are. The version lock (refuse_version_change) lets the
-- delete through only while app.erasing_customer is 'on': switched on here, local to this transaction
-- (set_config(..., true)), and off again straight after the one delete, so nothing later in the caller's
-- transaction can change a version. No other function sets it, and no app role can write a version table.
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
  delete from public.files where id = any (v_files) and derivative_of is not null;
  delete from public.files where id = any (v_files);
  delete from public.site_visits where id = any (v_visits);
  delete from public.lead_activities where id = any (v_activities);
  -- Drafts and versions go with their estimate (on delete cascade).
  perform set_config('app.erasing_customer', 'on', true);
  delete from public.estimates where id = any (v_estimates);
  perform set_config('app.erasing_customer', 'off', true);
  delete from public.leads where id = any (v_leads);
  delete from public.properties where id = any (v_properties);
  delete from public.customers where id = p_customer;

  -- Wipe their personal details from the audit history, the delete rows just written included (Chris). The rows stay
  -- with table, row, action, actor and time.
  update public.audit_log set
      before = case when before is null then null else v_erased end,
      after = case when after is null then null else v_erased end
    where (table_name = 'customers' and row_id = p_customer::text)
      or (table_name = 'properties' and row_id = any (select unnest(v_properties)::text))
      or (table_name = 'leads' and row_id = any (select unnest(v_leads)::text))
      or (table_name = 'lead_activities' and row_id = any (select unnest(v_activities)::text))
      or (table_name = 'site_visits' and row_id = any (select unnest(v_visits)::text))
      or (table_name = 'files' and row_id = any (select unnest(v_files)::text))
      or (table_name = 'estimates' and row_id = any (select unnest(v_estimates)::text))
      or (table_name = 'estimate_versions' and row_id = any (select unnest(v_versions)::text));
  return v_paths;
end;
$$;
