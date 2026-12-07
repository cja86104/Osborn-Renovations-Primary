-- 0002 · Jobs, job membership, invitations
-- Minimal job identity (Phase 7 extends it), memberships that grant per-job access, and
-- recipient-bound invitations. All membership and invitation writes go through functions.

create type public.job_role as enum ('crew_lead', 'crew', 'sub', 'homeowner');

-- ───────────────────────── Jobs ─────────────────────────
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 160),
  status text not null default 'pre_construction' check (status in
    ('pre_construction', 'scheduled', 'in_progress', 'on_hold', 'punch_list', 'complete', 'warranty')),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create trigger jobs_updated_at before update on public.jobs
  for each row execute function public.set_updated_at();

-- ───────────────────────── Job members ─────────────────────────
create table public.job_members (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  job_role public.job_role not null,
  sub_company_id uuid references public.sub_companies (id) on delete restrict,
  added_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references auth.users (id) on delete set null,
  constraint job_members_sub_company_matches_role check ((job_role = 'sub') = (sub_company_id is not null))
);
create unique index job_members_active_unique on public.job_members (job_id, user_id) where removed_at is null;
create index job_members_user_active_idx on public.job_members (user_id) where removed_at is null;
create index job_members_sub_company_active_idx on public.job_members (sub_company_id, job_id)
  where removed_at is null and sub_company_id is not null;

-- Job role and sub company always come from the member's profile; owner/office are never members.
create function public.job_members_derive_role() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_role public.app_role;
  v_sub uuid;
begin
  select role, sub_company_id into v_role, v_sub from public.profiles where id = new.user_id;
  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  if v_role in ('owner', 'office') then
    raise exception 'Owner and office already see every job' using errcode = '22023';
  end if;
  new.job_role := v_role::text::public.job_role;
  new.sub_company_id := v_sub;
  return new;
end;
$$;
create trigger job_members_derive_role before insert on public.job_members
  for each row execute function public.job_members_derive_role();

-- ───────────────────────── Membership helpers ─────────────────────────
-- True when the signed-in active user is on the job, or belongs to a sub company that is.
create function public.is_job_member(p_job uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.app_role() is not null and exists (
    select 1 from public.job_members m
    where m.job_id = p_job and m.removed_at is null
      and (m.user_id = auth.uid()
           or (m.sub_company_id is not null and m.sub_company_id = public.current_sub_company()))
  )
$$;

-- True when the signed-in active user shares an active job with p_user.
create function public.shares_job_with(p_user uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.app_role() is not null and exists (
    select 1
    from public.job_members theirs
    where theirs.user_id = p_user and theirs.removed_at is null
      and public.is_job_member(theirs.job_id)
  )
$$;

-- Names and job roles of a job's members. Phones: everyone's to owner/office; a crew lead's to the crew.
create function public.job_contacts(p_job uuid)
returns table (user_id uuid, display_name text, job_role public.job_role, phone text)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_org boolean := public.is_org_staff();
  v_my_role public.job_role;
begin
  if not v_org and not public.is_job_member(p_job) then
    return;
  end if;
  select m.job_role into v_my_role from public.job_members m
    where m.job_id = p_job and m.user_id = auth.uid() and m.removed_at is null;
  return query
    select m.user_id, p.display_name, m.job_role,
           case when v_org or (m.job_role = 'crew_lead' and v_my_role = 'crew') then c.phone end
    from public.job_members m
    join public.profiles p on p.id = m.user_id and p.status = 'active'
    left join public.profile_contacts c on c.profile_id = m.user_id
    where m.job_id = p_job and m.removed_at is null
    order by m.job_role, p.display_name;
end;
$$;

create function public.add_job_member(p_job uuid, p_user uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_org_staff() then
    raise exception 'Only owner or office can add job members' using errcode = '42501';
  end if;
  if not exists (select 1 from public.jobs where id = p_job) then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.job_members where job_id = p_job and user_id = p_user and removed_at is null) then
    return;
  end if;
  insert into public.job_members (job_id, user_id, job_role, added_by)
    values (p_job, p_user, 'crew', auth.uid()); -- job_role is replaced by the derive trigger
end;
$$;

create function public.remove_job_member(p_job uuid, p_user uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_org_staff() then
    raise exception 'Only owner or office can remove job members' using errcode = '42501';
  end if;
  update public.job_members set removed_at = now(), removed_by = auth.uid()
    where job_id = p_job and user_id = p_user and removed_at is null;
end;
$$;

-- ───────────────────────── Invitations ─────────────────────────
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(btrim(email)) and position('@' in email) > 1),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 120),
  intended_role public.app_role not null,
  job_id uuid references public.jobs (id) on delete cascade,
  sub_company_id uuid references public.sub_companies (id) on delete restrict,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  invited_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  redeemed_at timestamptz,
  redeemed_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id) on delete set null,
  constraint invitations_sub_company_matches_role check ((intended_role = 'sub') = (sub_company_id is not null)),
  constraint invitations_job_required check (intended_role not in ('sub', 'homeowner') or job_id is not null),
  constraint invitations_org_roles_have_no_job check (intended_role not in ('owner', 'office') or job_id is null)
);
create index invitations_open_email_idx on public.invitations (email) where redeemed_at is null and revoked_at is null;

create function public.create_invitation(
  p_email text, p_display_name text, p_role public.app_role, p_job uuid, p_sub_company uuid,
  p_token_hash text, p_expires_at timestamptz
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
  select p.role into v_existing_role
    from auth.users u join public.profiles p on p.id = u.id
    where lower(u.email) = v_email;
  if found and v_existing_role <> p_role then
    raise exception 'This email already belongs to an account with a different role' using errcode = '22023';
  end if;
  if found and p_job is null then
    raise exception 'This person already has an account' using errcode = '22023';
  end if;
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

create function public.revoke_invitation(p_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_actor public.app_role := public.app_role();
  v_role public.app_role;
begin
  select intended_role into v_role from public.invitations where id = p_id for update;
  if not found then
    raise exception 'Invitation not found' using errcode = 'P0002';
  end if;
  if v_actor is null or not (
    v_actor = 'owner' or (v_actor = 'office' and v_role in ('crew_lead', 'crew', 'sub', 'homeowner'))
  ) then
    raise exception 'You cannot revoke this invitation' using errcode = '42501';
  end if;
  update public.invitations set revoked_at = now(), revoked_by = auth.uid()
    where id = p_id and redeemed_at is null and revoked_at is null;
end;
$$;

-- Called by the signed-in invitee. Creates their profile (first time) and job membership.
create function public.redeem_invitation(p_token_hash text) returns uuid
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

-- ───────────────────────── Row-level security ─────────────────────────
alter table public.jobs enable row level security;
alter table public.jobs force row level security;
alter table public.job_members enable row level security;
alter table public.job_members force row level security;
alter table public.invitations enable row level security;
alter table public.invitations force row level security;

create policy jobs_select on public.jobs for select to authenticated
  using (public.is_org_staff() or public.is_job_member(id));
create policy jobs_insert on public.jobs for insert to authenticated
  with check (public.is_org_staff());
create policy jobs_update on public.jobs for update to authenticated
  using (public.is_org_staff()) with check (public.is_org_staff());

create policy job_members_select on public.job_members for select to authenticated
  using (public.is_org_staff() or public.is_job_member(job_id));

create policy invitations_select on public.invitations for select to authenticated
  using (public.is_org_staff());

-- Job co-members can see each other's profile (names and roles; contacts stay private).
create policy profiles_select_job_co_members on public.profiles for select to authenticated
  using (public.shares_job_with(id));

-- ───────────────────────── Privileges ─────────────────────────
revoke all on public.jobs, public.job_members, public.invitations from anon, authenticated;
grant select, insert on public.jobs to authenticated;
grant update (name, status) on public.jobs to authenticated;
grant select on public.job_members to authenticated;
grant select (id, email, display_name, intended_role, job_id, sub_company_id, expires_at, invited_by, created_at,
  redeemed_at, redeemed_by, revoked_at, revoked_by) on public.invitations to authenticated;

revoke execute on function public.is_job_member(uuid), public.shares_job_with(uuid), public.job_contacts(uuid),
  public.add_job_member(uuid, uuid), public.remove_job_member(uuid, uuid),
  public.create_invitation(text, text, public.app_role, uuid, uuid, text, timestamptz),
  public.revoke_invitation(uuid), public.redeem_invitation(text) from public, anon;
grant execute on function public.is_job_member(uuid), public.shares_job_with(uuid), public.job_contacts(uuid),
  public.add_job_member(uuid, uuid), public.remove_job_member(uuid, uuid),
  public.create_invitation(text, text, public.app_role, uuid, uuid, text, timestamptz),
  public.revoke_invitation(uuid), public.redeem_invitation(text) to authenticated;
revoke execute on function public.job_members_derive_role() from public, anon, authenticated;
