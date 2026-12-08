-- 0009 · Invitation replacement is serialized, one-open-per-person-and-job, and atomic with its email
-- (third-party review, 8 Dec 2026). 0002/0003 are applied and stay untouched.

-- 1. Duplicate open invitations could exist before this fix (two concurrent sends). Keep the newest of each
--    person-and-job group open; revoke the rest so the unique index below can be built.
update public.invitations i
   set revoked_at = now()
 where i.redeemed_at is null
   and i.revoked_at is null
   and exists (
     select 1 from public.invitations n
      where n.email = i.email
        and n.job_id is not distinct from i.job_id
        and n.redeemed_at is null
        and n.revoked_at is null
        and (n.created_at, n.id) > (i.created_at, i.id)
   );

-- 2. At most one open invitation per person and job. Staff invitations have no job; they share one slot.
create unique index invitations_one_open_idx on public.invitations
  (email, coalesce(job_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where redeemed_at is null and revoked_at is null;

-- 3. create_invitation (0003) with replacement serialized per person and job: concurrent sends queue on the
--    lock, each revokes the previous open invitation, and exactly one stays open.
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

-- 4. The invitation and its outbound email in one transaction. If queuing the email fails, the new invitation
--    is not created and the previous one is not revoked. Delivery itself stays asynchronous (outbound worker).
create function public.create_invitation_with_email(
  p_email text, p_display_name text, p_role public.app_role, p_token_hash text, p_expires_at timestamptz,
  p_email_payload jsonb, p_job uuid default null, p_sub_company uuid default null
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  v_id := public.create_invitation(p_email, p_display_name, p_role, p_token_hash, p_expires_at, p_job, p_sub_company);
  if p_email_payload is null or jsonb_typeof(p_email_payload) <> 'object' or not (p_email_payload ?& array[
    'companyName', 'inviterName', 'recipientName', 'roleLabel', 'acceptUrl', 'expiresAt', 'timezone'
  ]) then
    raise exception 'Invitation email details are incomplete' using errcode = '22023';
  end if;
  insert into public.outbound_operations (operation_key, channel, recipient, template, payload)
    values ('invitation:' || v_id, 'email', lower(btrim(p_email)), 'invitation', p_email_payload);
  return v_id;
end;
$$;

revoke execute on function public.create_invitation_with_email(text, text, public.app_role, text, timestamptz, jsonb, uuid, uuid)
  from public, anon;
grant execute on function public.create_invitation_with_email(text, text, public.app_role, text, timestamptz, jsonb, uuid, uuid)
  to authenticated;
