-- 0003 · create_invitation: optional job and sub company
-- Staff invitations have no job and only sub invitations have a sub company. Giving those parameters
-- defaults (and moving them last, as Postgres requires) lets callers omit them, which the generated
-- TypeScript types then express as optional instead of non-null.

drop function public.create_invitation(text, text, public.app_role, uuid, uuid, text, timestamptz);

create function public.create_invitation(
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

revoke execute on function public.create_invitation(text, text, public.app_role, text, timestamptz, uuid, uuid)
  from public, anon;
grant execute on function public.create_invitation(text, text, public.app_role, text, timestamptz, uuid, uuid)
  to authenticated;
