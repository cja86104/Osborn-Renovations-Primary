-- 0015 · Notifications and the office home (fresh review of sections 5–7, 8 Dec 2026)
-- 1. A notification is emailed when the person's email channel is on (spec §6.4; Chris chose to build it now).
--    notify() queues the email in the same transaction as the in-app item; each channel follows its own
--    preference. The payload holds the title, body, link path, company and recipient names — never a URL: the
--    server builds the link from its own PUBLIC_ORIGIN when it sends.
-- 2. Notification links can only be paths on this site (a backslash makes browsers leave the site).
-- 3. job_status_counts() gives the home screen every status count in one request, under row-level security.

-- ───────────────────────── 1 · Notification email ─────────────────────────
alter table public.outbound_operations drop constraint outbound_operations_template_check;
alter table public.outbound_operations
  add constraint outbound_operations_template_check check (template in ('invitation', 'notification'));

create or replace function public.notify(
  p_recipient uuid, p_kind text, p_title text, p_body text, p_link text, p_entity_type text, p_entity_id uuid
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_email text;
  v_name text;
  v_company text;
begin
  if public.notification_channel_enabled(p_recipient, p_kind, 'in_app') then
    insert into public.notifications (recipient_id, kind, title, body, link_path, entity_type, entity_id)
      values (p_recipient, p_kind, p_title, p_body, p_link, p_entity_type, p_entity_id)
      returning id into v_id;
  end if;
  if public.notification_channel_enabled(p_recipient, p_kind, 'email') then
    select c.email, p.display_name into v_email, v_name
      from public.profiles p join public.profile_contacts c on c.profile_id = p.id
      where p.id = p_recipient and p.status = 'active';
    select coalesce(nullif(btrim(s.dba), ''), s.legal_name) into v_company from public.company_settings s where s.id;
    if v_email is not null and v_company is not null then
      insert into public.outbound_operations (operation_key, channel, recipient, template, payload)
        values ('notification:' || coalesce(v_id, gen_random_uuid())::text, 'email', v_email, 'notification',
          jsonb_build_object('title', p_title, 'body', p_body, 'linkPath', p_link,
                             'companyName', v_company, 'recipientName', v_name));
    end if;
  end if;
  return v_id;
end;
$$;
revoke execute on function public.notify(uuid, text, text, text, text, text, uuid) from public, anon, authenticated;

-- ───────────────────────── 2 · Links stay on the site ─────────────────────────
alter table public.notifications drop constraint notifications_link_path_check;
alter table public.notifications
  add constraint notifications_link_path_check check (
    link_path is null or (link_path like '/%' and link_path not like '//%' and strpos(link_path, chr(92)) = 0)
  );

-- ───────────────────────── 3 · Job counts in one request ─────────────────────────
-- Security invoker: the caller's row-level security decides which jobs are counted.
create function public.job_status_counts() returns table (status text, count integer)
language sql stable
set search_path = ''
as $$
  select j.status, count(*)::integer from public.jobs j group by j.status
$$;
revoke execute on function public.job_status_counts() from public, anon;
grant execute on function public.job_status_counts() to authenticated;
