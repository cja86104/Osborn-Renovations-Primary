-- 0037 · Staff pay and Add staff (Chris, 15 Dec 2026; spec docs/superpowers/specs/2026-12-15-staff-pay-design.md).
-- The owner records each staff member's real pay; wherever the app needs what a person costs it asks staff_pay_now and
-- falls back to the role's labor rate when there is none. Pay is kept as dated entries (one per person per day) so a
-- raise never changes an earlier day's answer. Only owners see or change pay, at every layer. Add staff turns a login
-- the server has just created (secret key, as scripts/lib/bootstrap.ts does) into an active staff member, with no
-- email sent. Payroll records stay in QuickBooks.

-- ───────────────────────── 1 · Tables ─────────────────────────
create table public.staff_pay (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  starts_on date not null,
  pay_type text constraint staff_pay_type check (pay_type in ('hourly', 'daily', 'weekly', 'monthly', 'yearly', 'per_job')),
  amount_cents integer constraint staff_pay_amount check (amount_cents between 1 and 1000000000),
  -- A cleared entry has neither ("none from this day"); a pay entry has both.
  constraint staff_pay_whole check ((pay_type is null) = (amount_cents is null)),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  constraint staff_pay_one_per_day unique (profile_id, starts_on)
);
create trigger staff_pay_updated_at before update on public.staff_pay
  for each row execute function public.set_updated_at();

-- Pay entered with an invitation, kept apart from it because office can read invitations.
create table public.invitation_pay (
  invitation_id uuid primary key references public.invitations (id) on delete cascade,
  pay_type text not null constraint invitation_pay_type check (pay_type in ('hourly', 'daily', 'weekly', 'monthly', 'yearly', 'per_job')),
  amount_cents integer not null constraint invitation_pay_amount check (amount_cents between 1 and 1000000000)
);

alter table public.staff_pay enable row level security;
alter table public.invitation_pay enable row level security;
revoke all on public.staff_pay, public.invitation_pay from anon, authenticated;
grant select on public.staff_pay, public.invitation_pay to authenticated;

-- Owner only; app_role() in a sub-select (once per query, 0029/0032).
create policy staff_pay_select on public.staff_pay for select to authenticated
  using ((select public.app_role()) = 'owner');
create policy invitation_pay_select on public.invitation_pay for select to authenticated
  using ((select public.app_role()) = 'owner');

-- ───────────────────────── 2 · Checks shared by the writers ─────────────────────────
-- Refuses half-filled pay, an unknown type or an amount outside $0.01–$10,000,000 with a message people can read.
create function public.check_pay(p_type text, p_amount_cents integer) returns void
language plpgsql immutable
set search_path = ''
as $$
begin
  if (p_type is null) <> (p_amount_cents is null) then
    raise exception 'Enter both how they are paid and the amount' using errcode = '22023';
  end if;
  if p_type is not null and p_type not in ('hourly', 'daily', 'weekly', 'monthly', 'yearly', 'per_job') then
    raise exception 'Choose how they are paid' using errcode = '22023';
  end if;
  if p_amount_cents is not null and (p_amount_cents < 1 or p_amount_cents > 1000000000) then
    raise exception 'Enter an amount above $0 and up to $10,000,000' using errcode = '22023';
  end if;
end;
$$;
revoke execute on function public.check_pay(text, integer) from public, anon, authenticated;

-- ───────────────────────── 3 · Set, change or clear pay ─────────────────────────
-- Starts today in the company's time zone; a second save the same day replaces the first. A null type clears pay from
-- today (the person falls back to the role rate); clearing someone who never had pay adds nothing.
create function public.set_staff_pay(p_person uuid, p_type text default null, p_amount_cents integer default null) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_today date := public.company_today();
begin
  if public.app_role() is distinct from 'owner' then
    raise exception 'Only an owner can change pay' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_person and p.role in ('owner', 'office', 'crew_lead', 'crew')) then
    raise exception 'Pay is only for staff' using errcode = '22023';
  end if;
  perform public.check_pay(p_type, p_amount_cents);
  if v_today is null then
    raise exception 'Set up the company before recording pay' using errcode = '22023';
  end if;
  if p_type is null and not exists (select 1 from public.staff_pay s where s.profile_id = p_person) then
    return;
  end if;
  insert into public.staff_pay (profile_id, starts_on, pay_type, amount_cents)
    values (p_person, v_today, p_type, p_amount_cents)
    on conflict (profile_id, starts_on) do update
      set pay_type = excluded.pay_type, amount_cents = excluded.amount_cents, updated_by = auth.uid()
      where (public.staff_pay.pay_type, public.staff_pay.amount_cents) is distinct from (excluded.pay_type, excluded.amount_cents);
end;
$$;

-- The pay in force for a person on a day: the latest entry on or before it. No row when there is none or it was
-- cleared; callers then use the role's labor rate for that day. Owner only for now; Phase 10 decides how job costing
-- calls it.
create function public.staff_pay_now(p_person uuid, p_day date)
returns table (pay_type text, amount_cents integer)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if public.app_role() is distinct from 'owner' then
    raise exception 'Only an owner can see pay' using errcode = '42501';
  end if;
  return query
    select s.pay_type, s.amount_cents
    from (
      select e.pay_type, e.amount_cents from public.staff_pay e
      where e.profile_id = p_person and e.starts_on <= p_day
      order by e.starts_on desc limit 1
    ) s
    where s.pay_type is not null;
end;
$$;

-- ───────────────────────── 4 · Pay with an invitation ─────────────────────────
-- create_invitation_with_email (0012) plus the pay, in one transaction. Owner only, staff roles only. Without a pay
-- type it is the same as create_invitation_with_email.
create function public.invite_staff_with_pay(
  p_email text, p_display_name text, p_role public.app_role, p_token text, p_expires_at timestamptz,
  p_job uuid default null, p_pay_type text default null, p_amount_cents integer default null
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if public.app_role() is distinct from 'owner' then
    raise exception 'Only an owner can set pay' using errcode = '42501';
  end if;
  if p_role not in ('owner', 'office', 'crew_lead', 'crew') then
    raise exception 'Pay is only for staff' using errcode = '22023';
  end if;
  perform public.check_pay(p_pay_type, p_amount_cents);
  -- Someone who already has an account keeps the pay set on People › Staff; an invitation (to another job, say)
  -- never changes it (final review, 15 Dec 2026).
  if p_pay_type is not null and exists (
    select 1 from auth.users u join public.profiles p on p.id = u.id where lower(u.email) = lower(btrim(p_email))
  ) then
    raise exception 'This person already has an account. Set their pay on People › Staff.' using errcode = '22023';
  end if;
  v_id := public.create_invitation_with_email(p_email, p_display_name, p_role, p_token, p_expires_at, p_job, null);
  if p_pay_type is not null then
    insert into public.invitation_pay (invitation_id, pay_type, amount_cents) values (v_id, p_pay_type, p_amount_cents);
  end if;
  return v_id;
end;
$$;

-- A revoked (or replaced) invitation drops its pay; an accepted one moves it into staff pay from that day, recorded as
-- entered by the person who sent the invitation, unless the person already has pay recorded (a second invitation
-- never overwrites it).
create function public.invitation_pay_follow() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_pay public.invitation_pay%rowtype;
begin
  if old.revoked_at is null and new.revoked_at is not null then
    delete from public.invitation_pay where invitation_id = new.id;
  elsif old.redeemed_at is null and new.redeemed_at is not null then
    delete from public.invitation_pay where invitation_id = new.id returning * into v_pay;
    if found and new.redeemed_by is not null
       and not exists (select 1 from public.staff_pay s where s.profile_id = new.redeemed_by) then
      insert into public.staff_pay (profile_id, starts_on, pay_type, amount_cents, created_by, updated_by)
        values (new.redeemed_by, public.company_today(), v_pay.pay_type, v_pay.amount_cents, new.invited_by, new.invited_by);
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.invitation_pay_follow() from public, anon, authenticated;
create trigger invitations_pay_follow after update of redeemed_at, revoked_at on public.invitations
  for each row execute function public.invitation_pay_follow();

-- ───────────────────────── 5 · Add staff without an invitation ─────────────────────────
-- The server creates the login first (email confirmed, no password); this makes it an active staff member: profile,
-- contact, the job (crew lead and crew only) and pay, in one transaction. Only a login made in the last 10 minutes
-- that has no profile can be used, so this can't take over anyone's account. Refused while the email has an open
-- invitation. Tells the other active owners and office, never the person just added (no email goes to them).
create function public.add_staff_member(
  p_user uuid, p_email text, p_display_name text, p_role public.app_role,
  p_job uuid default null, p_pay_type text default null, p_amount_cents integer default null
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(p_email));
  v_name text := btrim(p_display_name);
  v_recipient uuid;
begin
  if public.app_role() is distinct from 'owner' then
    raise exception 'Only an owner can add staff' using errcode = '42501';
  end if;
  if p_role not in ('owner', 'office', 'crew_lead', 'crew') then
    raise exception 'Add staff is for owners, office, crew leads and crew' using errcode = '22023';
  end if;
  if v_name is null or char_length(v_name) not between 1 and 120 then
    raise exception 'Enter the person''s name' using errcode = '22023';
  end if;
  perform public.check_pay(p_pay_type, p_amount_cents);
  perform pg_advisory_xact_lock(hashtextextended('invitation:' || v_email || ':staff', 0));
  if not exists (
    select 1 from auth.users u
    where u.id = p_user and lower(u.email) = v_email and u.created_at > now() - interval '10 minutes'
  ) or exists (select 1 from public.profiles p where p.id = p_user) then
    raise exception 'This login can''t be used for a new staff member' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.invitations i
    where i.email = v_email and i.redeemed_at is null and i.revoked_at is null and i.expires_at > now()
  ) then
    raise exception 'There''s an open invitation for this email. Revoke it first.' using errcode = '22023';
  end if;

  insert into public.profiles (id, role, display_name, created_by) values (p_user, p_role, v_name, auth.uid());
  insert into public.profile_contacts (profile_id, email) values (p_user, v_email);
  if p_job is not null and p_role in ('crew_lead', 'crew') then
    if not exists (select 1 from public.jobs j where j.id = p_job and j.status <> 'complete') then
      raise exception 'Choose a job that isn''t complete' using errcode = '22023';
    end if;
    insert into public.job_members (job_id, user_id, job_role, added_by)
      values (p_job, p_user, 'crew', auth.uid()); -- job_role replaced by the derive trigger
  end if;
  if p_pay_type is not null then
    insert into public.staff_pay (profile_id, starts_on, pay_type, amount_cents)
      values (p_user, public.company_today(), p_pay_type, p_amount_cents);
  end if;
  -- notify_org_staff (0018) would include the new person once they are active owner or office staff.
  for v_recipient in
    select p.id from public.profiles p
    where p.role in ('owner', 'office') and p.status = 'active' and p.id is distinct from auth.uid() and p.id <> p_user
  loop
    perform public.notify(v_recipient, 'staff_added', public.notification_title('Staff added: ', v_name), null,
      '/office/people', 'profile', p_user);
  end loop;
end;
$$;

-- Staff whose login has never signed in (People shows them as NO SIGN-IN YET). Owner and office.
create function public.staff_never_signed_in() returns setof uuid
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not coalesce(public.is_org_staff(), false) then
    raise exception 'Only owners and office can see this' using errcode = '42501';
  end if;
  return query
    select p.id from public.profiles p join auth.users u on u.id = p.id
    where p.role in ('owner', 'office', 'crew_lead', 'crew') and u.last_sign_in_at is null;
end;
$$;

-- Pay on invitations that expired unused (revoked and accepted ones are handled by the trigger). Service role only;
-- run by the 5-minute cron (api.cron.outbound). Returns how many were removed.
create function public.sweep_expired_invitation_pay() returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.invitation_pay ip
    using public.invitations i
    where i.id = ip.invitation_id and i.redeemed_at is null and i.revoked_at is null and i.expires_at <= now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.sweep_expired_invitation_pay() from public, anon, authenticated;
grant execute on function public.sweep_expired_invitation_pay() to service_role;

revoke execute on function public.set_staff_pay(uuid, text, integer), public.staff_pay_now(uuid, date),
  public.invite_staff_with_pay(text, text, public.app_role, text, timestamptz, uuid, text, integer),
  public.add_staff_member(uuid, text, text, public.app_role, uuid, text, integer),
  public.staff_never_signed_in() from public, anon;
grant execute on function public.set_staff_pay(uuid, text, integer), public.staff_pay_now(uuid, date),
  public.invite_staff_with_pay(text, text, public.app_role, text, timestamptz, uuid, text, integer),
  public.add_staff_member(uuid, text, text, public.app_role, uuid, text, integer),
  public.staff_never_signed_in() to authenticated;

-- ───────────────────────── 6 · create_invitation checks for an account under its lock ─────────────────────────
-- As in 0013, with the existing-account check moved after the advisory lock.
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
  perform pg_advisory_xact_lock(hashtextextended('invitation:' || v_email || ':' || coalesce(p_job::text, 'staff'), 0));
  -- Checked under the lock, which Add staff (add_staff_member) takes for a no-job invitation's key, so the two can't
  -- both go ahead for one email (final review, 15 Dec 2026).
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

-- ───────────────────────── 7 · Audit ─────────────────────────
insert into public.audit_field_policy (table_name, columns, key_columns) values
  ('staff_pay', array['id', 'profile_id', 'starts_on', 'pay_type', 'amount_cents', 'created_at', 'created_by', 'updated_at',
    'updated_by'], array['id']),
  ('invitation_pay', array['invitation_id', 'pay_type', 'amount_cents'], array['invitation_id']);
create trigger audit_capture after insert or update or delete on public.staff_pay
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.invitation_pay
  for each row execute function audit.capture();
