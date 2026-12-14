-- 0034 · Trade partner contact details and office notes (Chris, 14 Dec 2026; spec
-- docs/superpowers/specs/2026-12-14-trade-partner-details-design.md).
-- A trade partner company gets its main contact, phone, email and address. They live on sub_companies, which the
-- company's own people can already read (their own details). Office notes are owner and office only, so they live in
-- their own table. save_trade_partner adds or edits a company and writes both in one transaction; nothing else writes
-- the new columns or the notes.

-- ───────────────────────── 1 · Contact details on the company ─────────────────────────
alter table public.sub_companies
  add column contact_name text constraint sub_companies_contact_name_length
    check (contact_name is null or char_length(public.trim_whitespace(contact_name)) between 1 and 120),
  -- Digits only, as customers.phone (0024): the app stores a 10-digit US number.
  add column phone text constraint sub_companies_phone_digits check (phone is null or phone ~ '^[0-9]{10,15}$'),
  -- As customers.email (0024).
  add column email text constraint sub_companies_email_shape
    check (email is null or (email = lower(btrim(email)) and position('@' in email) > 1 and char_length(email) <= 254)),
  add column address_line1 text constraint sub_companies_address_line1_length
    check (address_line1 is null or char_length(public.trim_whitespace(address_line1)) between 1 and 120),
  add column address_line2 text constraint sub_companies_address_line2_length
    check (address_line2 is null or char_length(public.trim_whitespace(address_line2)) between 1 and 120),
  add column city text constraint sub_companies_city_length
    check (city is null or char_length(public.trim_whitespace(city)) between 1 and 120),
  add column region text constraint sub_companies_region_length
    check (region is null or char_length(public.trim_whitespace(region)) between 1 and 120),
  add column postal_code text constraint sub_companies_postal_code_length
    check (postal_code is null or char_length(public.trim_whitespace(postal_code)) between 1 and 20);
-- Only save_trade_partner adds a company or changes its name, trade or details: the direct insert (0001, every column)
-- and the name and trade update grants go. Status keeps its direct update (remove, add back, not on a project).
revoke insert on public.sub_companies from authenticated;
revoke update (name, trade) on public.sub_companies from authenticated;

-- ───────────────────────── 2 · Office notes ─────────────────────────
create table public.sub_company_notes (
  sub_company_id uuid primary key references public.sub_companies (id) on delete cascade,
  body text not null constraint sub_company_notes_length check (char_length(public.trim_whitespace(body)) between 1 and 2000),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null
);
alter table public.sub_company_notes enable row level security;
revoke all on public.sub_company_notes from anon, authenticated;
grant select on public.sub_company_notes to authenticated;

-- Owner and office only; is_org_staff() in a sub-select (once per query, 0029/0032).
create policy sub_company_notes_select on public.sub_company_notes for select to authenticated
  using ((select public.is_org_staff()));

-- ───────────────────────── 3 · Add or edit a company ─────────────────────────
-- p_company null adds a company (the 0018 trigger tells the other owners and office); otherwise edits that one.
-- Name, trade, every detail and the notes are set from the arguments: the whole form is sent, so an empty or missing
-- value clears it. Status is never touched here. Returns the company id.
create function public.save_trade_partner(p_company uuid default null, p_name text default null, p_trade text default null,
  p_details jsonb default null, p_notes text default null) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_company uuid := p_company;
  v_details jsonb := coalesce(p_details, '{}'::jsonb);
  v_name text := public.trim_whitespace(p_name);
  v_trade text := nullif(public.trim_whitespace(p_trade), '');
  v_contact text := nullif(public.trim_whitespace(v_details ->> 'contact_name'), '');
  v_phone text := nullif(public.trim_whitespace(v_details ->> 'phone'), '');
  v_email text := nullif(public.trim_whitespace(v_details ->> 'email'), '');
  v_line1 text := nullif(public.trim_whitespace(v_details ->> 'address_line1'), '');
  v_line2 text := nullif(public.trim_whitespace(v_details ->> 'address_line2'), '');
  v_city text := nullif(public.trim_whitespace(v_details ->> 'city'), '');
  v_region text := nullif(public.trim_whitespace(v_details ->> 'region'), '');
  v_postal text := nullif(public.trim_whitespace(v_details ->> 'postal_code'), '');
  v_notes text := nullif(public.trim_whitespace(p_notes), '');
begin
  perform public.require_org_staff();
  if v_company is null then
    insert into public.sub_companies (name, trade, created_by, contact_name, phone, email, address_line1, address_line2, city,
        region, postal_code)
      values (v_name, v_trade, auth.uid(), v_contact, v_phone, v_email, v_line1, v_line2, v_city, v_region, v_postal)
      returning id into v_company;
  else
    update public.sub_companies
      set name = v_name, trade = v_trade, contact_name = v_contact, phone = v_phone, email = v_email,
        address_line1 = v_line1, address_line2 = v_line2, city = v_city, region = v_region, postal_code = v_postal
      where id = v_company;
    if not found then
      raise exception 'Trade partner not found' using errcode = 'P0002';
    end if;
  end if;
  if v_notes is null then
    delete from public.sub_company_notes where sub_company_id = v_company;
  else
    insert into public.sub_company_notes (sub_company_id, body, updated_at, updated_by) values (v_company, v_notes, now(), auth.uid())
      on conflict (sub_company_id) do update set body = excluded.body, updated_at = excluded.updated_at, updated_by = excluded.updated_by
      where public.sub_company_notes.body is distinct from excluded.body;
  end if;
  return v_company;
end;
$$;
revoke execute on function public.save_trade_partner(uuid, text, text, jsonb, text) from public, anon;
grant execute on function public.save_trade_partner(uuid, text, text, jsonb, text) to authenticated;

-- ───────────────────────── 4 · Audit ─────────────────────────
update public.audit_field_policy
  set columns = columns || array['contact_name', 'phone', 'email', 'address_line1', 'address_line2', 'city', 'region', 'postal_code']
  where table_name = 'sub_companies';
insert into public.audit_field_policy (table_name, columns, key_columns)
  values ('sub_company_notes', array['sub_company_id', 'body', 'updated_at', 'updated_by'], array['sub_company_id']);
create trigger audit_capture after insert or update or delete on public.sub_company_notes
  for each row execute function audit.capture();
