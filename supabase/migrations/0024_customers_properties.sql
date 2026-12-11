-- 0024 · Customers and properties; a job's address and pin move to its property (10 Dec 2026).
-- Spec: docs/superpowers/specs/2026-12-10-phase-2-leads-crm-design.md §3 (approach A) and §5.
-- A property is one house: one address, one pin, shared by every lead and job there. Owner and office only:
-- no crew, sub or homeowner screen shows a job's address, and a later phase that does adds a narrow read.

-- ───────────────────────── 1 · Address key ─────────────────────────
-- Mirrors addressKey() in app/lib/job-site.ts exactly: the lookup line ("street, town, ST ZIP") lowercased with
-- spacing collapsed; '' when there is no street, or neither a ZIP nor both a town and a state. The unit line never counts.
create function public.address_key(p_line1 text, p_city text, p_region text, p_postal text) returns text
language sql immutable
set search_path = ''
as $$
  select case
    when nullif(btrim(p_line1), '') is null then ''
    when nullif(btrim(p_postal), '') is null and (nullif(btrim(p_city), '') is null or nullif(btrim(p_region), '') is null) then ''
    else lower(regexp_replace(btrim(concat_ws(', ',
      btrim(p_line1),
      nullif(btrim(p_city), ''),
      nullif(concat_ws(' ', nullif(btrim(p_region), ''), nullif(btrim(p_postal), '')), '')
    )), '\s+', ' ', 'g'))
  end
$$;

-- ───────────────────────── 2 · Customers ─────────────────────────
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 120),
  phone text check (phone is null or phone ~ '^[0-9]{10,15}$'),
  email text check (email is null or (email = lower(btrim(email)) and position('@' in email) > 1 and char_length(email) <= 254)),
  notes text check (notes is null or char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint customers_reachable check (phone is not null or email is not null)
);
create index customers_phone_idx on public.customers (phone) where phone is not null;
create index customers_email_idx on public.customers (email) where email is not null;
create trigger customers_updated_at before update on public.customers
  for each row execute function public.set_updated_at();
create trigger customers_created_by before insert on public.customers
  for each row execute function public.stamp_created_by();

-- ───────────────────────── 3 · Properties ─────────────────────────
create table public.properties (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers (id) on delete restrict,
  address_line1 text check (address_line1 is null or char_length(btrim(address_line1)) between 1 and 120),
  address_line2 text check (address_line2 is null or char_length(btrim(address_line2)) between 1 and 120),
  city text check (city is null or char_length(btrim(city)) between 1 and 120),
  region text check (region is null or char_length(btrim(region)) between 1 and 120),
  postal_code text check (postal_code is null or char_length(btrim(postal_code)) between 1 and 20),
  site_lat numeric(8, 6) check (site_lat between -90 and 90),
  site_lng numeric(9, 6) check (site_lng between -180 and 180),
  site_pin_source text,
  address_key text not null generated always as (public.address_key(address_line1, city, region, postal_code)) stored,
  notes text check (notes is null or char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint properties_site_complete check ((site_lat is null) = (site_lng is null)),
  constraint properties_site_pin_source_valid check (site_pin_source is null or site_pin_source in ('address', 'hand')),
  constraint properties_site_pin_source_matches_pin check (site_pin_source is null or site_lat is not null)
);
create index properties_customer_idx on public.properties (customer_id) where customer_id is not null;
create index properties_address_key_idx on public.properties (address_key) where address_key <> '';
create trigger properties_updated_at before update on public.properties
  for each row execute function public.set_updated_at();
create trigger properties_created_by before insert on public.properties
  for each row execute function public.stamp_created_by();

-- ───────────────────────── 4 · Jobs point to a property ─────────────────────────
alter table public.jobs
  add column property_id uuid references public.properties (id) on delete restrict,
  add column customer_id uuid references public.customers (id) on delete restrict,
  add column lead_id uuid;
-- The conversion key: one job per lead (the foreign key to leads arrives with the leads table).
create unique index jobs_lead_id_unique on public.jobs (lead_id) where lead_id is not null;
create index jobs_property_idx on public.jobs (property_id) where property_id is not null;
create index jobs_customer_idx on public.jobs (customer_id) where customer_id is not null;
-- Office links a job to its property when it saves the job's site (RLS jobs_update: owner and office only).
-- customer_id and lead_id are set only by win_lead.
grant update (property_id) on public.jobs to authenticated;

-- The move: one property per job that has any address or pin; jobs with neither get none.
do $$
declare
  j record;
  v_property uuid;
begin
  for j in
    select id, address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source, created_by
    from public.jobs
    where coalesce(address_line1, address_line2, city, region, postal_code) is not null or site_lat is not null
  loop
    insert into public.properties (address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source)
      values (j.address_line1, j.address_line2, j.city, j.region, j.postal_code, j.site_lat, j.site_lng, j.site_pin_source)
      returning id into v_property;
    update public.properties set created_by = j.created_by where id = v_property;
    update public.jobs set property_id = v_property where id = j.id;
  end loop;
end;
$$;

alter table public.jobs
  drop constraint jobs_site_complete,
  drop constraint jobs_site_pin_source_valid,
  drop constraint jobs_site_pin_source_matches_pin,
  drop column address_line1,
  drop column address_line2,
  drop column city,
  drop column region,
  drop column postal_code,
  drop column site_lat,
  drop column site_lng,
  drop column site_pin_source;

-- ───────────────────────── 5 · Access ─────────────────────────
alter table public.customers enable row level security;
alter table public.customers force row level security;
alter table public.properties enable row level security;
alter table public.properties force row level security;

create policy customers_select on public.customers for select to authenticated using (public.is_org_staff());
create policy customers_insert on public.customers for insert to authenticated with check (public.is_org_staff());
create policy customers_update on public.customers for update to authenticated
  using (public.is_org_staff()) with check (public.is_org_staff());
create policy properties_select on public.properties for select to authenticated using (public.is_org_staff());
create policy properties_insert on public.properties for insert to authenticated with check (public.is_org_staff());
create policy properties_update on public.properties for update to authenticated
  using (public.is_org_staff()) with check (public.is_org_staff());

grant select on public.customers, public.properties to authenticated;
grant insert (display_name, phone, email, notes) on public.customers to authenticated;
grant update (display_name, phone, email, notes) on public.customers to authenticated;
grant insert (customer_id, address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source, notes)
  on public.properties to authenticated;
grant update (customer_id, address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source, notes)
  on public.properties to authenticated;

-- ───────────────────────── 6 · Audit ─────────────────────────
update public.audit_field_policy
  set columns = array(
    select c from unnest(columns) as c
    where c not in ('address_line1', 'address_line2', 'city', 'region', 'postal_code', 'site_lat', 'site_lng', 'site_pin_source')
  ) || array['property_id', 'customer_id', 'lead_id']
  where table_name = 'jobs';
insert into public.audit_field_policy (table_name, columns) values
  ('customers', array['id', 'display_name', 'phone', 'email', 'notes', 'created_at', 'created_by', 'updated_at']),
  ('properties', array['id', 'customer_id', 'address_line1', 'address_line2', 'city', 'region', 'postal_code', 'site_lat',
    'site_lng', 'site_pin_source', 'address_key', 'notes', 'created_at', 'created_by', 'updated_at']);
create trigger audit_capture after insert or update or delete on public.customers
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.properties
  for each row execute function audit.capture();
