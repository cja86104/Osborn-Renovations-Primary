-- 0004 · Files and storage
-- File records with an audience, per-user / per-sub-company grants, the can_read_file decision used
-- by both table and storage policies, and the two buckets. A file becomes visible only once its
-- upload finishes (status 'ready'); a failed upload leaves a harmless 'pending' row nobody can read.

create type public.file_audience as enum ('staff', 'job_team', 'job_shared_homeowner', 'named_users');

create table public.files (
  id uuid primary key default gen_random_uuid(),
  bucket text not null check (bucket in ('private-files', 'public-site')),
  path text not null unique,
  job_id uuid references public.jobs (id) on delete restrict,
  derivative_of uuid references public.files (id) on delete cascade,
  variant text not null default 'original' check (variant in ('original', 'w1600', 'w400')),
  audience public.file_audience not null,
  status text not null default 'pending' check (status in ('pending', 'ready')),
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  byte_size bigint not null check (byte_size > 0 and byte_size <= 26214400),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  width integer check (width is null or width > 0),
  height integer check (height is null or height > 0),
  original_name text check (original_name is null or char_length(original_name) <= 255),
  uploaded_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint files_job_audiences_need_job check (audience not in ('job_team', 'job_shared_homeowner') or job_id is not null),
  constraint files_derivative_variant check ((derivative_of is null) = (variant = 'original')),
  constraint files_path_matches_id check (path like id::text || '/%')
);
create index files_job_idx on public.files (job_id) where job_id is not null;
create index files_derivative_of_idx on public.files (derivative_of) where derivative_of is not null;

create table public.file_grants (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references public.files (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete cascade,
  sub_company_id uuid references public.sub_companies (id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  constraint file_grants_one_grantee check ((user_id is null) <> (sub_company_id is null))
);
create unique index file_grants_user_unique on public.file_grants (file_id, user_id) where user_id is not null;
create unique index file_grants_sub_unique on public.file_grants (file_id, sub_company_id) where sub_company_id is not null;

-- ───────────────────────── The read decision ─────────────────────────
-- Grants on an original also cover its derivatives.
create function public.can_read_file(p_file uuid) returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_role public.app_role := public.app_role();
  f public.files%rowtype;
  v_grant_target uuid;
begin
  if v_role is null then
    return false;
  end if;
  select * into f from public.files where id = p_file;
  if not found or f.status <> 'ready' then
    return false;
  end if;
  if v_role in ('owner', 'office') then
    return true;
  end if;
  case f.audience
    when 'staff' then
      return v_role in ('crew_lead', 'crew') and (f.job_id is null or public.is_job_member(f.job_id));
    when 'job_team' then
      return v_role <> 'homeowner' and public.is_job_member(f.job_id);
    when 'job_shared_homeowner' then
      return public.is_job_member(f.job_id)
        and (v_role <> 'homeowner' or f.mime_type = 'application/pdf' or f.derivative_of is not null);
    when 'named_users' then
      v_grant_target := coalesce(f.derivative_of, f.id);
      return exists (
        select 1 from public.file_grants g
        where g.file_id = v_grant_target
          and (g.user_id = auth.uid()
               or (g.sub_company_id is not null and g.sub_company_id = public.current_sub_company()))
      );
  end case;
  return false;
end;
$$;

-- Storage object names are '<file id>/<variant>'. Parse safely: any other shape is simply not readable/writable.
create function public.file_id_from_object_name(p_name text) returns uuid
language sql immutable
set search_path = ''
as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(original|w1600|w400)$'
              then split_part(p_name, '/', 1)::uuid end
$$;

create function public.can_read_object(p_bucket text, p_name text) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.files f
    where f.id = public.file_id_from_object_name(p_name) and f.bucket = p_bucket and f.path = p_name
  ) and public.can_read_file(public.file_id_from_object_name(p_name))
$$;

-- The uploader may write the object for their own still-pending file record, once.
create function public.can_write_object(p_bucket text, p_name text) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.app_role() is not null and exists (
    select 1 from public.files f
    where f.id = public.file_id_from_object_name(p_name)
      and f.bucket = p_bucket and f.path = p_name
      and f.status = 'pending' and f.uploaded_by = auth.uid()
  )
$$;

-- Who may create a file record: org staff anywhere; crew leads, crew and subs on their own jobs,
-- for the job team or (staff only) shared-with-homeowner audiences. Homeowner uploads arrive in later phases.
create function public.can_create_file(p_bucket text, p_job uuid, p_audience public.file_audience) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case
    when public.is_org_staff() then true
    when p_bucket <> 'private-files' or p_job is null or not public.is_job_member(p_job) then false
    when public.app_role() in ('crew_lead', 'crew') then p_audience in ('job_team', 'job_shared_homeowner', 'staff')
    when public.app_role() = 'sub' then p_audience = 'job_team'
    else false
  end
$$;

-- ───────────────────────── Row-level security ─────────────────────────
alter table public.files enable row level security;
alter table public.files force row level security;
alter table public.file_grants enable row level security;
alter table public.file_grants force row level security;

create policy files_select on public.files for select to authenticated
  using (public.can_read_file(id) or (uploaded_by = auth.uid() and public.app_role() is not null));
create policy files_insert on public.files for insert to authenticated
  with check (
    uploaded_by = auth.uid() and status = 'pending'
    and public.can_create_file(bucket, job_id, audience)
    and (derivative_of is null or exists (
      select 1 from public.files o where o.id = derivative_of and o.uploaded_by = auth.uid()
        and o.audience = files.audience and o.job_id is not distinct from files.job_id))
  );
-- The uploader flips their own record to ready once the object is stored.
create policy files_mark_ready on public.files for update to authenticated
  using (uploaded_by = auth.uid() and status = 'pending' and public.app_role() is not null)
  with check (uploaded_by = auth.uid() and status = 'ready');

create policy file_grants_select on public.file_grants for select to authenticated
  using (
    public.is_org_staff()
    or (public.app_role() is not null and (user_id = auth.uid()
        or (sub_company_id is not null and sub_company_id = public.current_sub_company())))
  );
create policy file_grants_insert on public.file_grants for insert to authenticated
  with check (public.is_org_staff());
create policy file_grants_delete on public.file_grants for delete to authenticated
  using (public.is_org_staff());

revoke all on public.files, public.file_grants from anon, authenticated;
grant select on public.files to authenticated;
grant insert (id, bucket, path, job_id, derivative_of, variant, audience, status, mime_type, byte_size, sha256,
  width, height, original_name, uploaded_by) on public.files to authenticated;
grant update (status) on public.files to authenticated;
grant select, insert, delete on public.file_grants to authenticated;

revoke execute on function public.can_read_file(uuid), public.can_read_object(text, text),
  public.can_write_object(text, text), public.can_create_file(text, uuid, public.file_audience),
  public.file_id_from_object_name(text) from public, anon;
grant execute on function public.can_read_file(uuid), public.can_read_object(text, text),
  public.can_write_object(text, text), public.can_create_file(text, uuid, public.file_audience),
  public.file_id_from_object_name(text) to authenticated;

-- company_settings.logo_file_id now has a table to point at.
alter table public.company_settings
  add constraint company_settings_logo_file_fk foreign key (logo_file_id) references public.files (id) on delete set null;

-- ───────────────────────── Storage ─────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('private-files', 'private-files', false, 26214400,
   array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('public-site', 'public-site', true, 10485760, array['image/jpeg', 'image/png', 'image/webp']);

create policy private_files_read on storage.objects for select to authenticated
  using (bucket_id = 'private-files' and public.can_read_object(bucket_id, name));
create policy private_files_write on storage.objects for insert to authenticated
  with check (bucket_id = 'private-files' and public.can_write_object(bucket_id, name));
create policy public_site_write on storage.objects for insert to authenticated
  with check (bucket_id = 'public-site' and public.is_org_staff() and public.can_write_object(bucket_id, name));
