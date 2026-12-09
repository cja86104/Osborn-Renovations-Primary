-- 0016 · Brand art and role areas (role screens redesign, approved 8 Dec 2026).
-- 1. Company settings hold three more pieces of brand art next to the logo: a logo for dark backgrounds, a
--    square icon, and the sign-in picture. Owner writes them (existing owner-only update policy).
-- 2. company_public shows each piece's public-site object path, so the signed-out sign-in page and every shell
--    can show them. Only a ready file in the public-site bucket is ever shown; a private file stays hidden.
-- 3. Brand art in any slot is protected from the failed-upload discard rule, like the logo.
-- 4. "You were added to a job" links to the recipient's own area (/portal, /sub, /field) instead of /office.

alter table public.company_settings
  add column logo_dark_file_id uuid references public.files (id) on delete set null,
  add column icon_file_id uuid references public.files (id) on delete set null,
  add column sign_in_image_file_id uuid references public.files (id) on delete set null;

-- 0001 grants UPDATE column by column; new columns need their own grant (0008 ruling).
grant update (logo_dark_file_id, icon_file_id, sign_in_image_file_id) on public.company_settings to authenticated;

-- New columns are not audited until listed (0006 ruling).
update public.audit_field_policy
  set columns = columns || array['logo_dark_file_id', 'icon_file_id', 'sign_in_image_file_id']
  where table_name = 'company_settings';

-- The public path of a ready, published file; null for anything else.
create function public.public_site_path(p_file uuid) returns text
language sql stable security definer
set search_path = ''
as $$
  select f.path from public.files f
  where f.id = p_file and f.bucket = 'public-site' and f.status = 'ready'
$$;
revoke execute on function public.public_site_path(uuid) from public, anon, authenticated;

-- Same columns as 0001, in the same order, with the four paths appended (create or replace keeps the grants).
create or replace view public.company_public as
  select legal_name, dba, phone, email, address_line1, address_line2, city, region, postal_code,
         timezone, logo_file_id, brand_primary, brand_secondary, trades,
         public.public_site_path(logo_file_id) as logo_path,
         public.public_site_path(logo_dark_file_id) as logo_dark_path,
         public.public_site_path(icon_file_id) as icon_path,
         public.public_site_path(sign_in_image_file_id) as sign_in_image_path
  from public.company_settings;

-- The signed-in home of a user's area, from their company role.
create function public.home_path_for(p_user uuid) returns text
language sql stable security definer
set search_path = ''
as $$
  select case p.role
    when 'homeowner' then '/portal'
    when 'sub' then '/sub'
    when 'crew_lead' then '/field'
    when 'crew' then '/field'
    else '/office'
  end
  from public.profiles p where p.id = p_user
$$;
revoke execute on function public.home_path_for(uuid) from public, anon, authenticated;

create or replace function public.notify_job_member_added() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_job text;
begin
  select name into v_job from public.jobs where id = new.job_id;
  perform public.notify(new.user_id, 'job_assigned', 'You were added to ' || coalesce(v_job, 'a job'),
    null, coalesce(public.home_path_for(new.user_id), '/office'), 'job', new.job_id);
  return new;
end;
$$;

-- A file adopted into any brand slot is protected from the failed-upload discard rule (0011), like the logo.
create or replace function public.can_discard_file(p_file uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.app_role() in ('owner', 'office') and exists (
    select 1 from public.files f
    where f.id = p_file
      and f.uploaded_by = auth.uid()
      and f.job_id is null and f.audience = 'staff'
      and f.created_at > now() - interval '15 minutes'
      and not exists (select 1 from public.file_grants g where g.file_id = coalesce(f.derivative_of, f.id))
      and not exists (
        select 1 from public.company_settings c
        join public.files l
          on l.id in (c.logo_file_id, c.logo_dark_file_id, c.icon_file_id, c.sign_in_image_file_id)
        where c.id and coalesce(l.derivative_of, l.id) = coalesce(f.derivative_of, f.id))
  )
$$;
