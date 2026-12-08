-- 0012 · Third-party recheck of sections 1–3 (8 Dec 2026)
-- 1. Homeowners and subs sign in by email link only, and the database enforces it: app_role() is null for
--    their sessions unless every sign-in method in the JWT's amr claim is an email-link method.
-- 2. Invitation emails are built from trusted data only. The caller passes the raw token; the database hashes
--    it, reads the company and inviter itself, and queues a payload with no link. The server builds the link
--    from its own PUBLIC_ORIGIN when it sends.
-- 3. labor_rates and company_identifiers record who added each row (set by the database, not the caller).
-- 4. Priced documents (contract, estimate, change order, invoice, bid) can only be shared with named people.

-- ───────────────────────── 1 · Sign-in method at the data boundary ─────────────────────────
-- Supabase amr methods (JWT claims reference): email links arrive as otp, magiclink, invite or email/signup;
-- token_refresh can accompany them. Anything else (password, recovery, oauth, sso/saml, unknown) is refused.
create function public.session_method_permitted(p_role public.app_role) returns boolean
language sql stable
set search_path = ''
as $$
  select case
    when p_role in ('owner', 'office', 'crew_lead', 'crew') then true
    else coalesce((
      select bool_or(m.method in ('otp', 'magiclink', 'invite', 'email/signup'))
         and bool_and(m.method in ('otp', 'magiclink', 'invite', 'email/signup', 'token_refresh'))
      from (
        select coalesce(case jsonb_typeof(e) when 'string' then e #>> '{}' when 'object' then e ->> 'method' end, '') as method
        from jsonb_array_elements(
          case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end
        ) as e
      ) as m
    ), false)
  end
$$;
revoke execute on function public.session_method_permitted(public.app_role) from public, anon;
grant execute on function public.session_method_permitted(public.app_role) to authenticated;

create or replace function public.app_role() returns public.app_role
language sql stable security definer
set search_path = ''
as $$
  select p.role from public.profiles p
  where p.id = auth.uid() and p.status = 'active' and public.session_method_permitted(p.role)
$$;

-- The caller's own account state, whatever their sign-in method: lets the app tell "wrong sign-in method"
-- (sign out this device) apart from "disabled or no account" (sign out everywhere).
create function public.my_account()
returns table (id uuid, role public.app_role, status public.user_status, display_name text, sub_company_id uuid)
language sql stable security definer
set search_path = ''
as $$
  select p.id, p.role, p.status, p.display_name, p.sub_company_id from public.profiles p where p.id = auth.uid()
$$;
revoke execute on function public.my_account() from public, anon;
grant execute on function public.my_account() to authenticated;

-- ───────────────────────── 2 · Invitation email from trusted data ─────────────────────────
drop function public.create_invitation_with_email(text, text, public.app_role, text, timestamptz, jsonb, uuid, uuid);

create function public.create_invitation_with_email(
  p_email text, p_display_name text, p_role public.app_role, p_token text, p_expires_at timestamptz,
  p_job uuid default null, p_sub_company uuid default null
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_company text;
  v_timezone text;
  v_inviter text;
begin
  -- Same shape as createInvitationToken(): 32 random bytes, base64url.
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'Invalid invitation token' using errcode = '22023';
  end if;
  select coalesce(nullif(btrim(c.dba), ''), c.legal_name), c.timezone into v_company, v_timezone
    from public.company_settings c where c.id;
  if not found then
    raise exception 'Set up the company before inviting people' using errcode = '22023';
  end if;
  v_id := public.create_invitation(
    p_email, p_display_name, p_role, encode(sha256(convert_to(p_token, 'UTF8')), 'hex'), p_expires_at, p_job, p_sub_company);
  select p.display_name into v_inviter from public.profiles p where p.id = auth.uid();
  insert into public.outbound_operations (operation_key, channel, recipient, template, payload)
    values ('invitation:' || v_id, 'email', lower(btrim(p_email)), 'invitation', jsonb_build_object(
      'token', p_token,
      'role', p_role,
      'companyName', v_company,
      'inviterName', v_inviter,
      'recipientName', btrim(p_display_name),
      'expiresAt', to_char(p_expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'timezone', v_timezone));
  return v_id;
end;
$$;
revoke execute on function public.create_invitation_with_email(text, text, public.app_role, text, timestamptz, uuid, uuid)
  from public, anon;
grant execute on function public.create_invitation_with_email(text, text, public.app_role, text, timestamptz, uuid, uuid)
  to authenticated;

-- ───────────────────────── 3 · Who added a row ─────────────────────────
create function public.stamp_created_by() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_by := auth.uid();
  return new;
end;
$$;
create trigger labor_rates_created_by before insert on public.labor_rates
  for each row execute function public.stamp_created_by();
create trigger company_identifiers_created_by before insert on public.company_identifiers
  for each row execute function public.stamp_created_by();

-- ───────────────────────── 4 · Priced documents ─────────────────────────
create type public.document_kind as enum ('contract', 'estimate', 'change_order', 'invoice', 'bid');
alter table public.files add column document_kind public.document_kind;
alter table public.files
  add constraint files_priced_documents_named_only check (document_kind is null or audience = 'named_users');
grant insert (document_kind) on public.files to authenticated;
update public.audit_field_policy set columns = array_append(columns, 'document_kind')
  where table_name = 'files' and not ('document_kind' = any (columns));
