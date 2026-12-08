-- 0013 · Sub company access (fresh review of sections 1–3, 8 Dec 2026)
-- 1. current_sub_company() follows the same rule as app_role(): a sub's password session gets no company, so
--    it can no longer read its sub_companies row (0012 enforced the sign-in method in app_role() only).
-- 2. Owner and office can remove a sub company and add it back (Chris, 8 Dec 2026). 'inactive' only means
--    "not used for a project" and changes nothing. 'removed' cuts off everyone at that company — no data, no new
--    invitations, no accepting old ones — while keeping their job memberships, so adding it back restores them.

-- ───────────────────────── 2a · The 'removed' status ─────────────────────────
alter table public.sub_companies drop constraint sub_companies_status_check;
alter table public.sub_companies
  add constraint sub_companies_status_check check (status in ('active', 'inactive', 'removed'));

-- ───────────────────────── 1 + 2b · Who the signed-in person is ─────────────────────────
create or replace function public.app_role() returns public.app_role
language sql stable security definer
set search_path = ''
as $$
  select p.role from public.profiles p
  where p.id = auth.uid() and p.status = 'active' and public.session_method_permitted(p.role)
    and (p.sub_company_id is null or exists (
      select 1 from public.sub_companies s where s.id = p.sub_company_id and s.status <> 'removed'))
$$;

-- The signed-in sub's company, only when app_role() lets them in at all.
create or replace function public.current_sub_company() returns uuid
language sql stable security definer
set search_path = ''
as $$
  select p.sub_company_id from public.profiles p
  where p.id = auth.uid() and public.app_role() = 'sub'
$$;

-- my_account() gains sub_company_removed so the app can sign such a person out as inactive.
drop function public.my_account();
create function public.my_account()
returns table (
  id uuid, role public.app_role, status public.user_status, display_name text, sub_company_id uuid,
  sub_company_removed boolean
)
language sql stable security definer
set search_path = ''
as $$
  select p.id, p.role, p.status, p.display_name, p.sub_company_id,
         coalesce(s.status = 'removed', false)
  from public.profiles p
  left join public.sub_companies s on s.id = p.sub_company_id
  where p.id = auth.uid()
$$;
revoke execute on function public.my_account() from public, anon;
grant execute on function public.my_account() to authenticated;

-- ───────────────────────── 2c · Invitations ─────────────────────────
-- create_invitation (as in 0009) refusing a removed sub company.
create or replace function public.create_invitation(
  p_email text, p_display_name text, p_role public.app_role, p_token_hash text, p_expires_at timestamptz,
  p_job uuid default null, p_sub_company uuid default null
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_actor public.app_role := public.app_role();
  v_email text := lower(btrim(p_email));
  v_existing_role public.app_role;
  v_id uuid;
begin
  if v_actor is null or not (
    v_actor = 'owner' or (v_actor = 'office' and p_role in ('crew_lead', 'crew', 'sub', 'homeowner'))
  ) then
    raise exception 'You cannot invite this role' using errcode = '42501';
  end if;
  if p_expires_at <= now() or p_expires_at > now() + interval '30 days' then
    raise exception 'Expiry must be within the next 30 days' using errcode = '22023';
  end if;
  if p_sub_company is not null and exists (
    select 1 from public.sub_companies s where s.id = p_sub_company and s.status = 'removed'
  ) then
    raise exception 'This company has been removed. Add it back before inviting its people' using errcode = '22023';
  end if;
  select p.role into v_existing_role
    from auth.users u join public.profiles p on p.id = u.id
    where lower(u.email) = v_email;
  if found and v_existing_role <> p_role then
    raise exception 'This email already belongs to an account with a different role' using errcode = '22023';
  end if;
  if found and p_job is null then
    raise exception 'This person already has an account' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('invitation:' || v_email || ':' || coalesce(p_job::text, 'staff'), 0));
  -- A newer invitation supersedes any open one for the same person and job.
  update public.invitations set revoked_at = now(), revoked_by = auth.uid()
    where email = v_email and job_id is not distinct from p_job and redeemed_at is null and revoked_at is null;
  insert into public.invitations
    (email, display_name, intended_role, job_id, sub_company_id, token_hash, expires_at, invited_by)
    values (v_email, btrim(p_display_name), p_role, p_job, p_sub_company, p_token_hash, p_expires_at, auth.uid())
    returning id into v_id;
  return v_id;
end;
$$;

-- redeem_invitation (as in 0002) refusing an invitation whose sub company was removed since it was sent.
create or replace function public.redeem_invitation(p_token_hash text) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.invitations%rowtype;
  v_email text;
  v_profile public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to accept this invitation' using errcode = '42501';
  end if;
  select * into v_inv from public.invitations where token_hash = p_token_hash for update;
  if not found or v_inv.revoked_at is not null or v_inv.redeemed_at is not null or v_inv.expires_at <= now() then
    raise exception 'This invitation is no longer valid' using errcode = '22023';
  end if;
  if v_inv.sub_company_id is not null and exists (
    select 1 from public.sub_companies s where s.id = v_inv.sub_company_id and s.status = 'removed'
  ) then
    raise exception 'This invitation is no longer valid' using errcode = '22023';
  end if;
  select lower(email) into v_email from auth.users where id = v_uid;
  if v_email is distinct from v_inv.email then
    raise exception 'This invitation was sent to a different email address' using errcode = '42501';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    insert into public.profiles (id, role, display_name, sub_company_id, created_by)
      values (v_uid, v_inv.intended_role, v_inv.display_name, v_inv.sub_company_id, v_inv.invited_by);
    insert into public.profile_contacts (profile_id, email) values (v_uid, v_inv.email);
  elsif v_profile.status <> 'active' then
    raise exception 'This account is disabled' using errcode = '42501';
  elsif v_profile.role <> v_inv.intended_role
        or v_profile.sub_company_id is distinct from v_inv.sub_company_id then
    raise exception 'This invitation does not match your account' using errcode = '22023';
  end if;

  if v_inv.job_id is not null and not exists (
    select 1 from public.job_members where job_id = v_inv.job_id and user_id = v_uid and removed_at is null
  ) then
    insert into public.job_members (job_id, user_id, job_role, added_by)
      values (v_inv.job_id, v_uid, 'crew', v_inv.invited_by); -- job_role replaced by the derive trigger
  end if;

  update public.invitations set redeemed_at = now(), redeemed_by = v_uid where id = v_inv.id;
  return v_inv.job_id;
end;
$$;
