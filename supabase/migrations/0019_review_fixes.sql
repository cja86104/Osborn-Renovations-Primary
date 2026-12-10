-- 0019 · Fixes from the Task 11 final review (9 Dec 2026).
--   1. Notification titles are capped at 160 characters (0006) but names may be 160 themselves, so
--      "Trade partner added back: <name>" could fail the check and refuse the job or company change. Titles now
--      shorten the name with an ellipsis to fit.
--   2. add_job_member reads the person's status and their company's status under a share lock, so a disable or
--      removal committed at the same moment can't slip a membership through.

-- ───────────────────────── 1 · Titles that always fit ─────────────────────────
-- "<prefix><name>", at most 160 characters; a name that doesn't fit ends in "…".
create function public.notification_title(p_prefix text, p_name text) returns text
language sql immutable
set search_path = ''
as $$
  select case
    when char_length(p_prefix || p_name) <= 160 then p_prefix || p_name
    else p_prefix || left(p_name, 159 - char_length(p_prefix)) || '…'
  end
$$;
revoke execute on function public.notification_title(text, text) from public, anon, authenticated;

create or replace function public.notify_job_created() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.notify_org_staff('job_created', public.notification_title('New job: ', new.name), '/office/jobs/' || new.id,
    'job', new.id);
  return new;
end;
$$;

create or replace function public.notify_trade_partner_change() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_org_staff('trade_partner_added', public.notification_title('Trade partner added: ', new.name),
      '/office/trade-partners', 'sub_company', new.id);
  elsif new.status = 'removed' and old.status <> 'removed' then
    perform public.notify_org_staff('trade_partner_removed', public.notification_title('Trade partner removed: ', new.name),
      '/office/trade-partners', 'sub_company', new.id);
  elsif old.status = 'removed' and new.status <> 'removed' then
    perform public.notify_org_staff('trade_partner_restored', public.notification_title('Trade partner added back: ', new.name),
      '/office/trade-partners', 'sub_company', new.id);
  end if;
  return new;
end;
$$;

-- ───────────────────────── 2 · add_job_member under a share lock ─────────────────────────
create or replace function public.add_job_member(p_job uuid, p_user uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_status public.user_status;
  v_company uuid;
  v_company_status text;
begin
  if not public.is_org_staff() then
    raise exception 'Only owner or office can add job members' using errcode = '42501';
  end if;
  if not exists (select 1 from public.jobs where id = p_job) then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  -- Share locks: a concurrent disable or company removal waits for this, or this sees its result.
  select p.status, p.sub_company_id into v_status, v_company from public.profiles p where p.id = p_user for share;
  if not found then
    raise exception 'Person not found' using errcode = 'P0002';
  end if;
  if v_status <> 'active' then
    raise exception 'This person is disabled' using errcode = '22023';
  end if;
  if v_company is not null then
    select s.status into v_company_status from public.sub_companies s where s.id = v_company for share;
    if v_company_status = 'removed' then
      raise exception 'This person''s company has been removed' using errcode = '22023';
    end if;
  end if;
  if exists (select 1 from public.job_members where job_id = p_job and user_id = p_user and removed_at is null) then
    return;
  end if;
  insert into public.job_members (job_id, user_id, job_role, added_by)
    values (p_job, p_user, 'crew', auth.uid()); -- job_role is replaced by the derive trigger
end;
$$;
