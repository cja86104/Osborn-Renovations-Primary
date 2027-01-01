-- 0058 · Alerts about messages (Chris, 1 Jan 2027; Phase 6A Task 3).
-- Spec: docs/superpowers/specs/2027-01-01-phase-6a-messaging-design.md §9, §11.
--
-- In the app: one unread notification for a conversation, however many messages. By email: the cron looks once at each
-- message, when it is 10 minutes old, and tells whoever should have read it by then. Chris, 1 Jan 2027: what nobody in
-- the office has read goes to office staff; an owner gets the ones marked for them, and the rest only when no office
-- person takes these emails. notify() (0015) isn't used: it queues its email at once.
-- Every owner reads the email queue, so it holds no words, file or channel name, and about a private channel neither which
-- one nor who wrote. message_alerts keeps that, where nobody signed in can read it.

alter table public.outbound_operations drop constraint outbound_operations_template_check;
alter table public.outbound_operations
  add constraint outbound_operations_template_check
  check (template in ('invitation', 'notification', 'visit_confirmation', 'visit_reminder', 'proposal_nudge', 'proposal',
    'contract_signing', 'contract_executed', 'invoice', 'payment_received', 'payment_failed', 'refund', 'message_alert'));

-- How far the cron has looked. Each message is looked at once, so nothing missed while homeowner emails are off, or
-- someone's own are, goes out later. Who was emailed about what is message_alerts, so 0056's alerted_seq goes.
alter table public.conversations add column considered_seq bigint not null default 0;
update public.conversations set considered_seq = last_seq;
alter table public.conversation_reads drop column alerted_seq;

create table public.message_alerts (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  seq bigint not null,
  created_at timestamptz not null default now()
);
create index message_alerts_about on public.message_alerts (conversation_id, user_id, seq);
create index message_alerts_person on public.message_alerts (user_id);
alter table public.message_alerts enable row level security;
alter table public.message_alerts force row level security;
revoke all on public.message_alerts from anon, authenticated;
revoke insert, update, truncate on public.message_alerts from service_role;

-- ───────────────────────── 1 · Who should be emailed (internal) ─────────────────────────
-- Where to email this person about messages, or null: active, with an address, their email channel on, and for a
-- homeowner the homeowner messages switch on.
create function public.message_alert_address(p_user uuid) returns text
language sql stable security definer
set search_path = ''
as $$
  select k.email
  from public.profiles p join public.profile_contacts k on k.profile_id = p.id
  where p.id = p_user and p.status = 'active' and public.notification_channel_enabled(p.id, 'message', 'email')
    and (p.role <> 'homeowner' or coalesce((select s.homeowner_messages_enabled from public.company_lead_settings s), false));
$$;

-- Since when this person has been in the conversation: nobody is emailed about what was said before.
create function public.message_alert_since(p_conversation uuid, p_user uuid) returns timestamptz
language sql stable security definer
set search_path = ''
as $$
  select greatest(p.created_at, case
      when c.kind = 'private' then (select m.added_at from public.conversation_members m where m.conversation_id = c.id and m.user_id = p.id and m.removed_at is null)
      when p.role in ('owner', 'office') or c.job_id is null then null
      else (select min(m.created_at) from public.job_members m where m.job_id = c.job_id and m.removed_at is null and (m.user_id = p.id or m.sub_company_id = p.sub_company_id))
    end)
  from public.conversations c, public.profiles p where c.id = p_conversation and p.id = p_user;
$$;

-- The messages after p_after and up to p_upto this person should have read and hasn't, as one line, or no row.
create function public.message_alert_due(p_conversation uuid, p_user uuid, p_after bigint, p_upto bigint)
returns table (newest bigint, how_many integer, since timestamptz, author text)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  c public.conversations;
  v_role public.app_role;
  v_read bigint;
  v_office_read bigint := 0;
  v_answered bigint := 0;
  v_takes_all boolean := false;
  v_office boolean;
  v_since timestamptz;
begin
  if not public.conversation_reader(p_conversation, p_user) then
    return;
  end if;
  select * into c from public.conversations where id = p_conversation;
  select role into v_role from public.profiles where id = p_user;
  v_since := public.message_alert_since(p_conversation, p_user);
  select coalesce(max(r.read_seq), 0) into v_read from public.conversation_reads r where r.conversation_id = c.id and r.user_id = p_user;
  -- In a private channel everyone is there for themselves.
  v_office := v_role in ('owner', 'office') and c.kind <> 'private';
  if v_office then
    -- The office reads as one: a message any owner or office person has read has been seen.
    select coalesce(max(r.read_seq), 0) into v_office_read from public.conversation_reads r join public.profiles p on p.id = r.user_id
      where r.conversation_id = c.id and p.status = 'active' and p.role in ('owner', 'office');
    v_answered := public.conversation_answered_to(c.id);
    v_takes_all := v_role = 'office' or not exists (
      select 1 from public.profiles p where p.role = 'office' and p.status = 'active' and public.message_alert_address(p.id) is not null);
  end if;
  return query
    select max(t.seq), count(*)::int, min(t.sent_at),
      case when c.kind <> 'private' and count(distinct t.author_name) = 1 then min(t.author_name) end
    from public.messages t
    where t.conversation_id = c.id and t.unsent_at is null and t.author_id is distinct from p_user and t.seq > p_after and t.seq <= p_upto and t.sent_at >= v_since
      and case when v_office
        then not t.from_office and ((v_takes_all and t.seq > v_office_read) or (t.for_owner = p_user and t.seq > greatest(v_read, v_answered)))
        else t.seq > v_read and (t.from_office or c.kind in ('team', 'private')) end
    having count(*) > 0;
end;
$$;

-- Whether an earlier email still stands: it went out, or is about to, and something in it is still unread. One that was
-- withdrawn, or whose messages were since read, answered or unsent, doesn't hold back the next.
create function public.message_alert_stands(p_conversation uuid, p_user uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.message_alerts a join public.outbound_operations o on o.operation_key = 'message:' || a.id
    where a.conversation_id = p_conversation and a.user_id = p_user and o.status <> 'failed'
      and exists (select 1 from public.message_alert_due(a.conversation_id, a.user_id, 0, a.seq)));
$$;

-- ───────────────────────── 2 · The cron ─────────────────────────
-- Queues the emails for messages that have now waited 10 minutes; answers how many. p_now lets tests move the clock.
create function public.queue_message_alerts(p_now timestamptz default clock_timestamp()) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  c public.conversations;
  r record;
  d record;
  v_upto bigint;
  v_address text;
  v_alert uuid;
  v_company text;
  v_timezone text;
  v_count integer := 0;
begin
  select coalesce(nullif(btrim(s.dba), ''), s.legal_name), s.timezone into v_company, v_timezone from public.company_settings s where s.id;
  if v_company is null then
    return 0;
  end if;
  -- One being written to at this moment waits for the next run.
  for c in select * from public.conversations where last_seq > considered_seq order by id for update skip locked loop
    select max(t.seq) into v_upto from public.messages t where t.conversation_id = c.id and t.seq > c.considered_seq and t.sent_at <= p_now - interval '10 minutes';
    continue when v_upto is null;
    for r in
      select p.id, p.display_name, p.role from public.conversation_readers(c.id, c.kind, c.job_id, c.sub_company_id, c.person_id) x join public.profiles p on p.id = x.user_id order by p.id
    loop
      v_address := public.message_alert_address(r.id);
      continue when v_address is null;
      select * into d from public.message_alert_due(c.id, r.id, c.considered_seq, v_upto);
      -- One email until the last one was dealt with: read, or for the office seen or answered by anyone there.
      continue when d.newest is null or public.message_alert_stands(c.id, r.id);
      insert into public.message_alerts (conversation_id, user_id, seq) values (c.id, r.id, d.newest) returning id into v_alert;
      insert into public.outbound_operations (operation_key, channel, recipient, template, payload)
        values ('message:' || v_alert, 'email', v_address, 'message_alert', jsonb_build_object(
          'companyName', v_company, 'recipientName', r.display_name, 'author', d.author,
          'jobName', (select j.name from public.jobs j where j.id = c.job_id), 'count', d.how_many, 'since', d.since, 'timezone', v_timezone,
          -- A channel's email opens the list: its own address would tell whoever reads the queue that there is one.
          'linkPath', public.message_link(r.role, case when c.kind <> 'private' then c.id end)));
      v_count := v_count + 1;
    end loop;
    update public.conversations set considered_seq = v_upto where id = c.id;
  end loop;
  return v_count;
end;
$$;

-- Asked just before an alert goes out: is there still something in it this person hasn't read, and should they get it?
create function public.message_alert_still_due(p_key text) returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  a public.message_alerts;
begin
  if p_key is null or p_key !~ '^message:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    return false;
  end if;
  select * into a from public.message_alerts where id = split_part(p_key, ':', 2)::uuid;
  return found and public.message_alert_address(a.user_id) is not null
    and exists (select 1 from public.message_alert_due(a.conversation_id, a.user_id, 0, a.seq));
end;
$$;

-- ───────────────────────── 3 · In the app ─────────────────────────
-- A conversation's page in the person's own area; with no conversation, their list.
create function public.message_link(p_role public.app_role, p_conversation uuid) returns text
language sql immutable
set search_path = ''
as $$
  select case p_role when 'homeowner' then '/portal' when 'sub' then '/sub' when 'crew_lead' then '/field' when 'crew' then '/field' else '/office' end
    || '/messages' || coalesce('/' || p_conversation, '');
$$;

-- Brings each reader's one unread notification about a conversation up to date. With a writer, a message has just been
-- sent: everyone else is told, and the writer has plainly seen the rest. Without one, something was unsent: counts go
-- down, nobody is told anything new.
create function public.notify_conversation(p_conversation uuid, p_writer uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  c public.conversations;
  r record;
  v_unread integer;
  v_from text;
  v_title text;
  v_body text;
begin
  select * into c from public.conversations where id = p_conversation;
  v_body := case when c.kind = 'private' then 'Private channel' else (select j.name from public.jobs j where j.id = c.job_id) end;
  if p_writer is not null then
    update public.notifications set read_at = now() where recipient_id = p_writer and kind = 'message' and entity_id = c.id and read_at is null;
  end if;
  for r in
    select p.id, p.role, p.created_at, x.is_office, coalesce(k.read_seq, 0) as read_seq
    from public.conversation_readers(c.id, c.kind, c.job_id, c.sub_company_id, c.person_id) x
    join public.profiles p on p.id = x.user_id left join public.conversation_reads k on k.conversation_id = c.id and k.user_id = p.id
    where p.id is distinct from p_writer
  loop
    v_unread := public.unread_messages(c.id, r.id);
    if v_unread = 0 then
      delete from public.notifications where recipient_id = r.id and kind = 'message' and entity_id = c.id and read_at is null;
      continue;
    end if;
    -- From one person, or to the office from one company; otherwise only how many.
    select case when c.kind = 'company' and r.is_office and not bool_or(t.from_office) then (select s.name from public.sub_companies s where s.id = c.sub_company_id)
                when count(distinct t.author_name) = 1 then min(t.author_name) end into v_from
      from public.messages t
      where t.conversation_id = c.id and t.seq > r.read_seq and t.unsent_at is null and t.author_id is distinct from r.id and t.sent_at >= r.created_at;
    v_title := case when v_unread = 1 then 'New message' else v_unread || ' new messages' end;
    if v_from is not null then
      v_title := public.notification_title(v_title || ' from ', v_from);
    end if;
    update public.notifications set title = v_title, body = v_body, created_at = case when p_writer is null then created_at else now() end
      where recipient_id = r.id and kind = 'message' and entity_id = c.id and read_at is null;
    if not found and p_writer is not null and public.notification_channel_enabled(r.id, 'message', 'in_app') then
      insert into public.notifications (recipient_id, kind, title, body, link_path, entity_type, entity_id)
        values (r.id, 'message', v_title, v_body, public.message_link(r.role, c.id), 'conversation', c.id);
    end if;
  end loop;
end;
$$;

create function public.message_news() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_conversation(new.conversation_id, new.author_id);
  elsif new.unsent_at is not null and old.unsent_at is null then
    perform public.notify_conversation(new.conversation_id, null);
  end if;
  return null;
end;
$$;
create trigger message_news after insert or update of unsent_at on public.messages for each row execute function public.message_news();

-- Someone who can no longer open a conversation keeps no notification about it.
create function public.drop_message_notices(p_user uuid) returns void
language sql security definer
set search_path = ''
as $$
  delete from public.notifications n where n.recipient_id = p_user and n.kind = 'message' and not public.conversation_reader(n.entity_id, p_user);
$$;

create function public.drop_notices_off_job() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.removed_at is not null and old.removed_at is null then
    perform public.drop_message_notices(p.id) from public.profiles p where p.id = new.user_id or p.sub_company_id = new.sub_company_id;
  end if;
  return null;
end;
$$;
create trigger drop_message_notices after update of removed_at on public.job_members for each row execute function public.drop_notices_off_job();

create function public.drop_notices_out_of_channel() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.removed_at is not null and old.removed_at is null then
    perform public.drop_message_notices(new.user_id);
  end if;
  return null;
end;
$$;
create trigger drop_message_notices after update of removed_at on public.conversation_members for each row execute function public.drop_notices_out_of_channel();

-- ───────────────────────── 4 · Who may run what ─────────────────────────
revoke execute on function public.message_alert_address(uuid), public.message_alert_since(uuid, uuid), public.message_alert_due(uuid, uuid, bigint, bigint), public.message_alert_stands(uuid, uuid),
  public.message_link(public.app_role, uuid), public.notify_conversation(uuid, uuid), public.message_news(), public.drop_message_notices(uuid),
  public.drop_notices_off_job(), public.drop_notices_out_of_channel(), public.queue_message_alerts(timestamptz), public.message_alert_still_due(text)
  from public, anon, authenticated;
grant execute on function public.queue_message_alerts(timestamptz), public.message_alert_still_due(text) to service_role;
