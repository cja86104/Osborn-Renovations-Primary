-- 0023 · Rules for the 'office' file audience (10 Dec 2026). Spec: 2026-12-10-phase-2-leads-crm-design.md §5.
-- Reading: owner and office only (everyone else is refused). Creating: can_create_file (0004) already lets only
-- owner and office use an audience outside job_team / job_shared_homeowner / staff, so it needs no change. The
-- public-site bucket already takes only 'staff' derivatives (0010), so an office file is always private.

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
    when 'office' then
      -- Owner and office only; they returned true above.
      return false;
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
