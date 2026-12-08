-- 0011 · Company settings (third-party review, section 3)
-- 1. Notification choices resolve the same way for display and delivery: the person's own choice first,
--    then the company default, then on. notify() and the account screen both use it.
-- 2. A labor rate that has started (by the company's date) cannot be deleted, whatever screen asks.
-- 3. The uploader may discard a company image that failed to become the logo, minutes after uploading it,
--    so a failed replacement leaves nothing behind in public-site or private-files.

-- ───────────────────────── 1 · Notification preferences ─────────────────────────
-- Server-side only (notify() and my_notification_prefs call it); signed-in users cannot ask about others.
create function public.notification_channel_enabled(p_user uuid, p_kind text, p_channel text) returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_personal boolean;
  v_default jsonb;
begin
  if p_channel not in ('in_app', 'email') then
    raise exception 'Unknown notification channel: %', p_channel using errcode = '22023';
  end if;
  select case p_channel when 'in_app' then p.in_app else p.email end into v_personal
    from public.notification_prefs p where p.user_id = p_user and p.kind = p_kind;
  if found then
    return v_personal;
  end if;
  select c.notification_defaults -> p_kind -> (case p_channel when 'in_app' then 'inApp' else 'email' end)
    into v_default from public.company_settings c where c.id;
  if v_default is not null and jsonb_typeof(v_default) = 'boolean' then
    return v_default::boolean;
  end if;
  return true;
end;
$$;
revoke execute on function public.notification_channel_enabled(uuid, text, text) from public, anon, authenticated;

-- The signed-in person's effective choice for each kind (their own, else the company default, else on).
create function public.my_notification_prefs(p_kinds text[])
returns table (kind text, in_app boolean, email boolean)
language sql stable security definer
set search_path = ''
as $$
  select k.kind,
         public.notification_channel_enabled(auth.uid(), k.kind, 'in_app'),
         public.notification_channel_enabled(auth.uid(), k.kind, 'email')
  from unnest(p_kinds) as k(kind)
  where public.app_role() is not null and k.kind ~ '^[a-z][a-z_]{1,48}$'
$$;
revoke execute on function public.my_notification_prefs(text[]) from public, anon;
grant execute on function public.my_notification_prefs(text[]) to authenticated;

create or replace function public.notify(
  p_recipient uuid, p_kind text, p_title text, p_body text, p_link text, p_entity_type text, p_entity_id uuid
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.notification_channel_enabled(p_recipient, p_kind, 'in_app') then
    return null;
  end if;
  insert into public.notifications (recipient_id, kind, title, body, link_path, entity_type, entity_id)
    values (p_recipient, p_kind, p_title, p_body, p_link, p_entity_type, p_entity_id)
    returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.notify(uuid, text, text, text, text, text, uuid) from public, anon, authenticated;

-- ───────────────────────── 2 · Labor rates ─────────────────────────
-- Today's date in the company timezone (null before the company is set up, which denies the delete).
create function public.company_today() returns date
language sql stable security definer
set search_path = ''
as $$
  select (now() at time zone c.timezone)::date from public.company_settings c where c.id
$$;
revoke execute on function public.company_today() from public, anon;
grant execute on function public.company_today() to authenticated;

drop policy labor_rates_delete on public.labor_rates;
create policy labor_rates_delete on public.labor_rates for delete to authenticated
  using (public.app_role() = 'owner' and effective_from > public.company_today());

-- ───────────────────────── 3 · Discarding a failed company upload ─────────────────────────
-- True for a company image (no job, staff audience, no grants) that the caller uploaded as owner or office
-- in the last 15 minutes, when neither it nor any copy of it is the company logo.
create function public.can_discard_file(p_file uuid) returns boolean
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
        join public.files l on l.id = c.logo_file_id
        where c.id and coalesce(l.derivative_of, l.id) = coalesce(f.derivative_of, f.id))
  )
$$;

create function public.can_discard_object(p_bucket text, p_name text) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.files f
    where f.id = public.file_id_from_object_name(p_name) and f.bucket = p_bucket and f.path = p_name
  ) and public.can_discard_file(public.file_id_from_object_name(p_name))
$$;
revoke execute on function public.can_discard_file(uuid), public.can_discard_object(text, text) from public, anon;
grant execute on function public.can_discard_file(uuid), public.can_discard_object(text, text) to authenticated;

create policy files_discard on public.files for delete to authenticated
  using (public.can_discard_file(id));
grant delete on public.files to authenticated;

-- Storage removes need the object to be visible as well as deletable.
create policy company_upload_discard_read on storage.objects for select to authenticated
  using (bucket_id in ('private-files', 'public-site') and public.can_discard_object(bucket_id, name));
create policy company_upload_discard on storage.objects for delete to authenticated
  using (bucket_id in ('private-files', 'public-site') and public.can_discard_object(bucket_id, name));
