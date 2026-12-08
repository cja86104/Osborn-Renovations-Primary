-- 0010 · Access that changes after it was granted (third-party review, section 2)
-- 1. A homeowner never receives an original photo, whatever the audience (named grants included).
-- 2. A named grant on a job's file needs current access to that job as well as the grant.
-- 3. The public-site bucket holds only metadata-stripped derivatives: no originals, no job files.
--    Run `npm run files:unpublish-originals` first; this migration stops if any public original remains.
-- 4. A staff role change updates the person's active job memberships in the same transaction.
-- 5. Every change that could lower the number of active owners takes one shared lock first.

-- ───────────────────────── 1 + 2 · The read decision ─────────────────────────
create or replace function public.can_read_file(p_file uuid) returns boolean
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
  -- Homeowners only ever receive EXIF-free derivatives of photos, under every audience.
  if v_role = 'homeowner' and f.mime_type <> 'application/pdf' and f.derivative_of is null then
    return false;
  end if;
  case f.audience
    when 'staff' then
      return v_role in ('crew_lead', 'crew') and (f.job_id is null or public.is_job_member(f.job_id));
    when 'job_team' then
      return v_role <> 'homeowner' and public.is_job_member(f.job_id);
    when 'job_shared_homeowner' then
      return public.is_job_member(f.job_id);
    when 'named_users' then
      if f.job_id is not null and not public.is_job_member(f.job_id) then
        return false;
      end if;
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

-- ───────────────────────── 3 · The public bucket ─────────────────────────
alter table public.files
  add constraint files_public_site_derivatives_only
  check (bucket = 'private-files' or (variant <> 'original' and job_id is null and audience = 'staff'));

drop policy public_site_write on storage.objects;
create policy public_site_write on storage.objects for insert to authenticated
  with check (
    bucket_id = 'public-site' and public.is_org_staff()
    and name !~ '/original$'
    and public.can_write_object(bucket_id, name)
  );

-- ───────────────────────── 4 + 5 · Role and status changes ─────────────────────────
create function public.lock_active_owners() returns void
language sql volatile
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('active-owners', 0))
$$;
revoke execute on function public.lock_active_owners() from public, anon, authenticated;

create or replace function public.set_user_role(p_user uuid, p_role public.app_role) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_current public.app_role;
begin
  -- Taken before any check, so a concurrent owner change has committed (or not started) by the time we look.
  perform public.lock_active_owners();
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
  if p_role in ('owner', 'office') then
    -- Owner and office see every job; they are never job members.
    update public.job_members set removed_at = now(), removed_by = auth.uid()
      where user_id = p_user and removed_at is null;
  else
    update public.job_members set job_role = p_role::text::public.job_role
      where user_id = p_user and removed_at is null and job_role is distinct from p_role::text::public.job_role;
  end if;
end;
$$;

create or replace function public.set_user_status(p_user uuid, p_status public.user_status) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_actor public.app_role;
  v_target public.app_role;
begin
  perform public.lock_active_owners();
  v_actor := public.app_role();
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

-- Memberships left behind by role changes made before this migration.
update public.job_members m set removed_at = now()
  from public.profiles p
  where p.id = m.user_id and m.removed_at is null and p.role in ('owner', 'office');
update public.job_members m set job_role = p.role::text::public.job_role
  from public.profiles p
  where p.id = m.user_id and m.removed_at is null and p.role in ('crew_lead', 'crew')
    and m.job_role is distinct from p.role::text::public.job_role;
