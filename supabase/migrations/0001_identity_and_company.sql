-- 0001 · Identity and company
-- Roles, profiles, private contacts, sub companies, company settings (public, financial, identifiers),
-- labor rates, helper functions and the owner/office-only administration functions.
-- Every table: RLS enabled and forced. Every policy first requires an active profile.

-- The security-definer helpers below read RLS-protected tables. They rely on their owner (the migration
-- role) bypassing row security; without that, policies would call the helpers recursively. Fail loudly.
do $$
begin
  if not (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user) then
    raise exception 'Migration role % lacks BYPASSRLS; security-definer helpers would recurse. Run as postgres.', current_user;
  end if;
end;
$$;

-- ───────────────────────── Types ─────────────────────────
create type public.app_role as enum ('owner', 'office', 'crew_lead', 'crew', 'sub', 'homeowner');
create type public.user_status as enum ('active', 'disabled');

-- ───────────────────────── Shared trigger: updated_at ─────────────────────────
create function public.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ───────────────────────── Sub companies ─────────────────────────
create table public.sub_companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 160),
  trade text check (trade is null or char_length(btrim(trade)) between 1 and 80),
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create trigger sub_companies_updated_at before update on public.sub_companies
  for each row execute function public.set_updated_at();

-- ───────────────────────── Profiles ─────────────────────────
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.app_role not null,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 120),
  status public.user_status not null default 'active',
  sub_company_id uuid references public.sub_companies (id) on delete restrict,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint profiles_sub_company_matches_role check ((role = 'sub') = (sub_company_id is not null))
);
create index profiles_sub_company_id_idx on public.profiles (sub_company_id) where sub_company_id is not null;
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create table public.profile_contacts (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and position('@' in email) > 1),
  phone text check (phone is null or char_length(btrim(phone)) between 7 and 32),
  updated_at timestamptz not null default now()
);
create trigger profile_contacts_updated_at before update on public.profile_contacts
  for each row execute function public.set_updated_at();

-- ───────────────────────── Helper functions (used by every policy) ─────────────────────────
-- Role of the signed-in user, or null when there is no active profile.
create function public.app_role() returns public.app_role
language sql stable security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.status = 'active'
$$;

create function public.is_staff() returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(public.app_role() in ('owner', 'office', 'crew_lead', 'crew'), false)
$$;

create function public.is_org_staff() returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(public.app_role() in ('owner', 'office'), false)
$$;

create function public.current_sub_company() returns uuid
language sql stable security definer
set search_path = ''
as $$
  select p.sub_company_id from public.profiles p where p.id = auth.uid() and p.status = 'active'
$$;

-- ───────────────────────── Company settings ─────────────────────────
create function public.check_timezone() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown timezone: %', new.timezone using errcode = '22023';
  end if;
  return new;
end;
$$;

create table public.company_settings (
  id boolean primary key default true check (id),
  legal_name text not null check (char_length(btrim(legal_name)) between 1 and 200),
  dba text,
  phone text,
  email text check (email is null or position('@' in email) > 1),
  address_line1 text,
  address_line2 text,
  city text,
  region text,
  postal_code text,
  timezone text not null,
  logo_file_id uuid,
  brand_primary text not null check (brand_primary ~ '^#[0-9A-F]{6}$'),
  brand_secondary text not null check (brand_secondary ~ '^#[0-9A-F]{6}$'),
  trades text[] not null default '{}',
  insurer_name text,
  insurer_policy_number text,
  notification_defaults jsonb not null default '{}'::jsonb check (jsonb_typeof(notification_defaults) = 'object'),
  contract_boilerplate text,
  warranty_terms text,
  payment_terms text,
  deposit_rules text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create trigger company_settings_timezone before insert or update of timezone on public.company_settings
  for each row execute function public.check_timezone();
create trigger company_settings_updated_at before update on public.company_settings
  for each row execute function public.set_updated_at();

-- Public projection: the only company fields anonymous visitors and every signed-in role may read.
create view public.company_public as
  select legal_name, dba, phone, email, address_line1, address_line2, city, region, postal_code,
         timezone, logo_file_id, brand_primary, brand_secondary, trades
  from public.company_settings;

create table public.company_identifiers (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(btrim(label)) between 1 and 80),
  value text not null check (char_length(btrim(value)) between 1 and 120),
  show_on_documents boolean not null default false,
  show_on_website boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create trigger company_identifiers_updated_at before update on public.company_identifiers
  for each row execute function public.set_updated_at();

create table public.company_financial_settings (
  id boolean primary key default true check (id),
  default_markup_bps integer check (default_markup_bps between 0 and 10000),
  overhead_bps integer check (overhead_bps between 0 and 10000),
  sales_tax_bps integer check (sales_tax_bps between 0 and 10000),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create trigger company_financial_settings_updated_at before update on public.company_financial_settings
  for each row execute function public.set_updated_at();

create table public.labor_rates (
  id uuid primary key default gen_random_uuid(),
  role public.app_role not null check (role in ('owner', 'office', 'crew_lead', 'crew')),
  rate_cents_per_hour integer not null check (rate_cents_per_hour >= 0),
  effective_from date not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  unique (role, effective_from)
);

-- ───────────────────────── Administration functions ─────────────────────────
-- Owner changes a staff member's role among staff roles. Sub and homeowner roles are fixed at invitation.
create function public.set_user_role(p_user uuid, p_role public.app_role) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_current public.app_role;
begin
  if public.app_role() is distinct from 'owner' then
    raise exception 'Only the owner can change roles' using errcode = '42501';
  end if;
  if p_role not in ('owner', 'office', 'crew_lead', 'crew') then
    raise exception 'Roles can only be changed among staff roles' using errcode = '22023';
  end if;
  select role into v_current from public.profiles where id = p_user for update;
  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  if v_current not in ('owner', 'office', 'crew_lead', 'crew') then
    raise exception 'Sub and homeowner roles cannot be changed' using errcode = '22023';
  end if;
  if v_current = 'owner' and p_role <> 'owner' and not exists (
    select 1 from public.profiles where role = 'owner' and status = 'active' and id <> p_user
  ) then
    raise exception 'The company must keep at least one active owner' using errcode = '22023';
  end if;
  update public.profiles set role = p_role where id = p_user;
end;
$$;

-- Owner may enable or disable anyone except leaving no active owner;
-- office may enable or disable crew leads, crew, subs and homeowners.
create function public.set_user_status(p_user uuid, p_status public.user_status) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_actor public.app_role := public.app_role();
  v_target public.app_role;
begin
  if v_actor is null or v_actor not in ('owner', 'office') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select role into v_target from public.profiles where id = p_user for update;
  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  if v_actor = 'office' and v_target in ('owner', 'office') then
    raise exception 'Office cannot change owner or office accounts' using errcode = '42501';
  end if;
  if v_target = 'owner' and p_status = 'disabled' and not exists (
    select 1 from public.profiles where role = 'owner' and status = 'active' and id <> p_user
  ) then
    raise exception 'The company must keep at least one active owner' using errcode = '22023';
  end if;
  update public.profiles set status = p_status where id = p_user;
end;
$$;

-- ───────────────────────── Row-level security ─────────────────────────
alter table public.sub_companies enable row level security;
alter table public.sub_companies force row level security;
alter table public.profiles enable row level security;
alter table public.profiles force row level security;
alter table public.profile_contacts enable row level security;
alter table public.profile_contacts force row level security;
alter table public.company_settings enable row level security;
alter table public.company_settings force row level security;
alter table public.company_identifiers enable row level security;
alter table public.company_identifiers force row level security;
alter table public.company_financial_settings enable row level security;
alter table public.company_financial_settings force row level security;
alter table public.labor_rates enable row level security;
alter table public.labor_rates force row level security;

-- sub_companies
create policy sub_companies_select on public.sub_companies for select to authenticated
  using (public.is_org_staff() or id = public.current_sub_company());
create policy sub_companies_insert on public.sub_companies for insert to authenticated
  with check (public.is_org_staff());
create policy sub_companies_update on public.sub_companies for update to authenticated
  using (public.is_org_staff()) with check (public.is_org_staff());

-- profiles: self; org staff see everyone; staff see staff; a sub sees their own company's users.
-- (Task 5 adds job co-members.) No insert/delete for signed-in users: profiles are created by
-- redeem_invitation or the bootstrap script; role/status change only through the functions above.
create policy profiles_select on public.profiles for select to authenticated
  using (
    public.app_role() is not null and (
      id = auth.uid()
      or public.is_org_staff()
      or (public.is_staff() and role in ('owner', 'office', 'crew_lead', 'crew'))
      or (sub_company_id is not null and sub_company_id = public.current_sub_company())
    )
  );
create policy profiles_update_self on public.profiles for update to authenticated
  using (public.app_role() is not null and id = auth.uid())
  with check (id = auth.uid());

-- profile_contacts: self and org staff only.
create policy profile_contacts_select on public.profile_contacts for select to authenticated
  using (public.app_role() is not null and (profile_id = auth.uid() or public.is_org_staff()));
create policy profile_contacts_update on public.profile_contacts for update to authenticated
  using (public.app_role() is not null and (profile_id = auth.uid() or public.is_org_staff()))
  with check (profile_id = auth.uid() or public.is_org_staff());

-- company_settings: full row for org staff; owner writes. Others use company_public.
create policy company_settings_select on public.company_settings for select to authenticated
  using (public.is_org_staff());
create policy company_settings_update on public.company_settings for update to authenticated
  using (public.app_role() = 'owner') with check (public.app_role() = 'owner');

-- company_identifiers
create policy company_identifiers_select_public on public.company_identifiers for select to anon
  using (show_on_website);
create policy company_identifiers_select on public.company_identifiers for select to authenticated
  using (
    public.app_role() is not null
    and (public.is_org_staff() or show_on_website or show_on_documents)
  );
create policy company_identifiers_insert on public.company_identifiers for insert to authenticated
  with check (public.app_role() = 'owner');
create policy company_identifiers_update on public.company_identifiers for update to authenticated
  using (public.app_role() = 'owner') with check (public.app_role() = 'owner');
create policy company_identifiers_delete on public.company_identifiers for delete to authenticated
  using (public.app_role() = 'owner');

-- company_financial_settings: org staff read, owner writes (row created by the bootstrap script).
create policy company_financial_settings_select on public.company_financial_settings for select to authenticated
  using (public.is_org_staff());
create policy company_financial_settings_update on public.company_financial_settings for update to authenticated
  using (public.app_role() = 'owner') with check (public.app_role() = 'owner');

-- labor_rates: org staff read, owner writes.
create policy labor_rates_select on public.labor_rates for select to authenticated
  using (public.is_org_staff());
create policy labor_rates_insert on public.labor_rates for insert to authenticated
  with check (public.app_role() = 'owner');
create policy labor_rates_delete on public.labor_rates for delete to authenticated
  using (public.app_role() = 'owner');

-- ───────────────────────── Privileges ─────────────────────────
-- Table privileges are narrowed below Supabase's defaults; RLS then limits rows.
revoke all on public.sub_companies, public.profiles, public.profile_contacts, public.company_settings,
  public.company_identifiers, public.company_financial_settings, public.labor_rates from anon, authenticated;

grant select, insert on public.sub_companies to authenticated;
grant update (name, trade, status) on public.sub_companies to authenticated;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant select on public.profile_contacts to authenticated;
grant update (phone) on public.profile_contacts to authenticated;
grant select on public.company_settings to authenticated;
grant update (legal_name, dba, phone, email, address_line1, address_line2, city, region, postal_code, timezone,
  logo_file_id, brand_primary, brand_secondary, trades, insurer_name, insurer_policy_number, notification_defaults,
  contract_boilerplate, warranty_terms, payment_terms, deposit_rules, updated_by) on public.company_settings to authenticated;
grant select on public.company_identifiers to anon, authenticated;
grant insert, update, delete on public.company_identifiers to authenticated;
grant select on public.company_financial_settings to authenticated;
grant update (default_markup_bps, overhead_bps, sales_tax_bps, updated_by) on public.company_financial_settings to authenticated;
grant select, insert, delete on public.labor_rates to authenticated;

revoke all on public.company_public from anon, authenticated;
grant select on public.company_public to anon, authenticated;

revoke execute on function public.app_role(), public.is_staff(), public.is_org_staff(), public.current_sub_company(),
  public.set_user_role(uuid, public.app_role), public.set_user_status(uuid, public.user_status) from public, anon;
grant execute on function public.app_role(), public.is_staff(), public.is_org_staff(), public.current_sub_company(),
  public.set_user_role(uuid, public.app_role), public.set_user_status(uuid, public.user_status) to authenticated;
revoke execute on function public.set_updated_at(), public.check_timezone() from public, anon, authenticated;
