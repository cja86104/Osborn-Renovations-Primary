-- 0057 · The inbox, each person's conversations, a conversation's page, and private channels (Chris, 1 Jan 2027;
-- Phase 6A Task 2). Spec: docs/superpowers/specs/2027-01-01-phase-6a-messaging-design.md §5–§8, §10, §11.
--
-- Everything here is worked out for the signed-in person and asks conversation_readers (0056) who is in what. A
-- conversation someone isn't in gets the same answer as one that doesn't exist. Words on the screen (titles, "2 photos")
-- are made in the app; this gives the facts.

-- ───────────────────────── 1 · Pieces (internal) ─────────────────────────
-- Messages from others this person hasn't read. What was said before they had a login isn't news to them.
create function public.unread_messages(p_conversation uuid, p_user uuid) returns integer
language sql stable security definer
set search_path = ''
as $$
  select count(*)::int
  from public.messages t join public.profiles p on p.id = p_user
  where t.conversation_id = p_conversation and t.author_id is distinct from p_user and t.unsent_at is null and t.sent_at >= p.created_at
    and t.seq > coalesce((select r.read_seq from public.conversation_reads r where r.conversation_id = p_conversation and r.user_id = p_user), 0);
$$;

-- A quick first cut of the conversations someone may be in, so a list never asks about every one in the company. It may
-- hold too many, never too few; conversation_reader decides.
create function public.conversation_candidates(p_user uuid) returns table (conversation_id uuid)
language sql stable security definer
set search_path = ''
as $$
  select c.id from public.profiles p join public.conversations c on c.kind <> 'private' and (
      p.role in ('owner', 'office') or c.person_id = p.id or c.job_id in (
        select m.job_id from public.job_members m where m.removed_at is null and (m.user_id = p.id or m.sub_company_id = p.sub_company_id)))
    where p.id = p_user
  union all
  select m.conversation_id from public.conversation_members m where m.user_id = p_user and m.removed_at is null;
$$;

-- What a conversation is about and who is in it, started or not. People are everyone but the office; in a private
-- channel, everyone.
create function public.conversation_head(p_conversation uuid, p_kind text, p_job uuid, p_company uuid, p_person uuid) returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_conversation,
    'kind', p_kind,
    'job', (select jsonb_build_object('id', j.id, 'name', j.name) from public.jobs j where j.id = p_job),
    'company', (select jsonb_build_object('id', s.id, 'name', s.name) from public.sub_companies s where s.id = p_company),
    'person', (select jsonb_build_object('id', p.id, 'name', p.display_name) from public.profiles p where p.id = p_person),
    'name', (select c.name from public.conversations c where c.id = p_conversation),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'role', p.role) order by p.display_name, p.id)
      from public.conversation_readers(p_conversation, p_kind, p_job, p_company, p_person) r join public.profiles p on p.id = r.user_id
      where p_kind = 'private' or not r.is_office), '[]'::jsonb),
    'closed', public.conversation_closed(p_conversation));
$$;

-- One line of a list: the head, the last message, and what it asks of whoever is looking.
create function public.conversation_row(p_conversation uuid) returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select public.conversation_head(c.id, c.kind, c.job_id, c.sub_company_id, c.person_id) || jsonb_build_object(
    'last', (
      select jsonb_build_object(
        'seq', t.seq, 'author', t.author_name, 'mine', t.author_id is not distinct from auth.uid(), 'from_office', t.from_office, 'body', left(t.body, 200),
        'photos', (select count(*) from public.message_files x join public.files f on f.id = x.file_id where x.message_id = t.id and f.mime_type <> 'application/pdf'),
        'pdfs', (select count(*) from public.message_files x join public.files f on f.id = x.file_id where x.message_id = t.id and f.mime_type = 'application/pdf'),
        'at', t.sent_at, 'unsent', t.unsent_at is not null)
      from public.messages t where t.conversation_id = c.id order by t.seq desc limit 1),
    'needs_answer', w.since is not null,
    'waiting_since', w.since,
    'for_owners', w.owners,
    'unread', public.unread_messages(c.id, auth.uid()))
  from public.conversations c
  cross join lateral (
    select min(t.sent_at) as since,
      coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name) order by p.display_name, p.id)
        from public.profiles p where p.id = any (array_agg(t.for_owner))), '[]'::jsonb) as owners
    from public.messages t
    where t.conversation_id = c.id and c.kind <> 'private' and not t.from_office and t.unsent_at is null
      and t.seq > public.conversation_answered_to(c.id)) w
  where c.id = p_conversation;
$$;

-- ───────────────────────── 2 · Lists ─────────────────────────
-- Owner and office. With nothing asked: everything that needs an answer (waiting longest first), the private channels
-- they are in, and the 100 newest of the rest. p_before gives the 100 before that time; p_find the first 100 whose job,
-- company, people or channel has those words in its name. `older` says there are more.
create function public.inbox_list(p_find text default null, p_before timestamptz default null) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_find text := lower(nullif(public.trim_whitespace(p_find), ''));
begin
  if not public.is_org_staff() then
    raise exception 'The inbox is for owner and office' using errcode = '42501';
  end if;
  return (
    with base as materialized (
      select c.id, c.kind, last.sent_at as at,
        -- The newest message still standing came from outside, and No reply needed hasn't covered it: the same as
        -- conversation_needs_answer, without asking it of every conversation there is.
        c.kind <> 'private' and coalesce(not standing.from_office and standing.seq > c.cleared_seq, false) as waiting
      from public.conversation_candidates(auth.uid()) k join public.conversations c on c.id = k.conversation_id
      left join public.messages last on last.conversation_id = c.id and last.seq = c.last_seq
      left join lateral (select t.seq, t.from_office from public.messages t where t.conversation_id = c.id and t.unsent_at is null order by t.seq desc limit 1) standing on true
      where v_find is null or exists (
        select 1 from (
          select c.name as word
          union all select j.name from public.jobs j where j.id = c.job_id
          union all select s.name from public.sub_companies s where s.id = c.sub_company_id
          union all select p.display_name from public.conversation_readers(c.id, c.kind, c.job_id, c.sub_company_id, c.person_id) r join public.profiles p on p.id = r.user_id
            where c.kind = 'private' or not r.is_office) w
        where strpos(lower(w.word), v_find) > 0)
    ), rest as materialized (
      select b.id from base b
      where v_find is not null or (not b.waiting and b.kind <> 'private' and (p_before is null or b.at < p_before))
      order by b.at desc nulls last, b.id limit 101
    ), picked as materialized (
      (select r.id from rest r join base b on b.id = r.id order by b.at desc nulls last, b.id limit 100)
      union
      select b.id from base b where v_find is null and p_before is null and (b.waiting or b.kind = 'private')
    ), lines as materialized (
      select p.id, public.conversation_row(p.id) as line from picked p where public.conversation_reader(p.id, auth.uid())
    )
    select jsonb_build_object(
      'rows', coalesce(jsonb_agg(l.line order by (l.line ->> 'needs_answer')::boolean desc, (l.line ->> 'waiting_since')::timestamptz, (l.line #>> '{last,at}')::timestamptz desc nulls last, l.id), '[]'::jsonb),
      'older', (select count(*) from rest) > 100)
    from lines l);
end;
$$;

-- Everyone else: what they are in, newest first, then what they could start (no id): the office, and their jobs. A
-- finished job isn't offered to crew or trade partners, only to its homeowner, who may have a warranty question.
create function public.my_conversations() returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role public.app_role := public.app_role();
  v_company uuid := public.current_sub_company();
begin
  if v_role is null or public.is_org_staff() then
    raise exception 'That list isn''t yours' using errcode = '42501';
  end if;
  return coalesce((
    with x as materialized (
      select true as started, 0 as place, public.conversation_row(k.conversation_id) as line
        from public.conversation_candidates(v_uid) k where public.conversation_reader(k.conversation_id, v_uid)
      union all
      select false, case s.kind when 'direct' then 0 else 1 end,
        public.conversation_head(null, s.kind, s.job, s.company, s.person)
          || jsonb_build_object('last', null, 'needs_answer', false, 'waiting_since', null, 'for_owners', '[]'::jsonb, 'unread', 0)
      from (
        select 'direct' as kind, null::uuid as job, null::uuid as company, v_uid as person where v_role in ('crew_lead', 'crew')
        union all
        select distinct case when v_role in ('crew_lead', 'crew') then 'team' when v_role = 'sub' then 'company' else 'homeowner' end, j.id, v_company, null::uuid
        from public.job_members m join public.jobs j on j.id = m.job_id
        where m.removed_at is null and (m.user_id = v_uid or m.sub_company_id = v_company) and (v_role = 'homeowner' or j.status <> 'complete')) s
      where not exists (
          select 1 from public.conversations c where c.kind = s.kind and c.job_id is not distinct from s.job
            and c.sub_company_id is not distinct from s.company and c.person_id is not distinct from s.person)
        and exists (select 1 from public.conversation_readers(null, s.kind, s.job, s.company, s.person) r where r.user_id = v_uid))
    select jsonb_agg(x.line order by x.started desc, (x.line #>> '{last,at}')::timestamptz desc nulls last, x.place, x.line #>> '{job,name}', x.line #>> '{job,id}')
    from x), '[]'::jsonb);
end;
$$;

-- Owner and office: a job's conversations, for its card.
create function public.job_conversations(p_job uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.is_org_staff() then
    raise exception 'A job''s messages are for owner and office' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(public.conversation_row(c.id) order by array_position(array['team', 'company', 'homeowner'], c.kind), s.name, c.id)
    from public.conversations c left join public.sub_companies s on s.id = c.sub_company_id where c.job_id = p_job), '[]'::jsonb);
end;
$$;

-- Owner and office: who on a job can be written to. Nobody is offered who couldn't read it.
create function public.message_targets(p_job uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.is_org_staff() then
    raise exception 'Only owner or office can choose who to write to' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('kind', x.kind, 'company', x.head -> 'company', 'people', x.head -> 'people', 'conversation', x.conversation)
      order by x.place, x.head #>> '{company,name}', x.company)
    from (
      select t.kind, t.place, t.company, public.conversation_head(null, t.kind, p_job, t.company, null) as head, (
          select c.id from public.conversations c where c.job_id = p_job and c.kind = t.kind and c.sub_company_id is not distinct from t.company) as conversation
      from (
        select 'team' as kind, 1 as place, null::uuid as company
        union all
        select distinct 'company', 2, m.sub_company_id from public.job_members m where m.job_id = p_job and m.removed_at is null and m.sub_company_id is not null
        union all
        select 'homeowner', 3, null::uuid) t) x
    where jsonb_array_length(x.head -> 'people') > 0), '[]'::jsonb);
end;
$$;

-- ───────────────────────── 3 · A conversation ─────────────────────────
-- Where a message could go, as send_message takes it: the conversation's id once it has started, else what its screen
-- shows before the first message. Asking starts nothing.
create function public.conversation_for(p_to jsonb) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_kind text := p_to ->> 'kind';
  v_job uuid := (p_to ->> 'job')::uuid;
  v_company uuid := (p_to ->> 'company')::uuid;
  v_person uuid := (p_to ->> 'person')::uuid;
  v_id uuid;
  v_staff boolean := public.is_org_staff();
  v_people boolean;
begin
  if public.app_role() is null or v_kind is null or v_kind not in ('team', 'company', 'homeowner', 'direct')
    or (v_kind = 'direct') is distinct from (v_person is not null) or (v_kind = 'company') is distinct from (v_company is not null)
    or (v_kind <> 'direct' and not exists (select 1 from public.jobs where id = v_job)) or (v_kind = 'direct' and v_job is not null)
    or not exists (select 1 from public.conversation_readers(null, v_kind, v_job, v_company, v_person) r where r.user_id = auth.uid())
  then
    raise exception 'That conversation isn''t yours' using errcode = '42501';
  end if;
  select id into v_id from public.conversations
    where kind = v_kind and job_id is not distinct from v_job and sub_company_id is not distinct from v_company and person_id is not distinct from v_person;
  if v_id is not null then
    return jsonb_build_object('id', v_id);
  end if;
  v_people := exists (select 1 from public.conversation_readers(null, v_kind, v_job, v_company, v_person) r where not r.is_office);
  return public.conversation_head(null, v_kind, v_job, v_company, v_person) || public.conversation_rights(v_kind, v_staff, false, v_people)
    || jsonb_build_object('version', 0, 'older', false, 'messages', '[]'::jsonb);
end;
$$;

-- What the person looking can do there: write, and to which owner; and whether the homeowners will get an email.
create function public.conversation_rights(p_kind text, p_staff boolean, p_closed boolean, p_has_people boolean) returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'can_write', not p_closed and (p_kind = 'private' or not p_staff or p_has_people),
    'owners', case when p_staff or p_kind not in ('company', 'homeowner', 'direct') then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name) order by p.created_at, p.id) from public.profiles p where p.role = 'owner' and p.status = 'active'), '[]'::jsonb) end,
    'homeowner_emails_off', p_kind = 'homeowner' and p_staff and not coalesce((select s.homeowner_messages_enabled from public.company_lead_settings s), false));
$$;

-- A conversation as the person looking sees it: its latest 50 messages, or the 50 before p_before. When nothing has
-- changed since p_known it says only that, so a screen can ask every few seconds.
create function public.conversation_page(p_conversation uuid, p_known bigint default null, p_before bigint default null) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  c public.conversations;
  v_head jsonb;
  v_messages jsonb;
  v_first bigint;
begin
  if not public.can_read_conversation(p_conversation) then
    raise exception 'That conversation isn''t yours' using errcode = '42501';
  end if;
  select * into c from public.conversations where id = p_conversation;
  if p_before is null and p_known = c.version then
    return jsonb_build_object('unchanged', true);
  end if;
  v_head := public.conversation_head(c.id, c.kind, c.job_id, c.sub_company_id, c.person_id);
  select min(t.seq), coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id,
      'seq', t.seq,
      'author', t.author_name,
      'role', p.role,
      'mine', t.author_id is not distinct from auth.uid(),
      'from_office', t.from_office,
      'for_owner', o.display_name,
      'body', t.body,
      'files', coalesce((
        select jsonb_agg(jsonb_build_object('id', f.id, 'name', x.name, 'mime', f.mime_type,
          'small', (select d.id from public.files d where d.derivative_of = f.id and d.variant = 'w400' and d.status = 'ready'),
          'large', (select d.id from public.files d where d.derivative_of = f.id and d.variant = 'w1600' and d.status = 'ready')) order by x.place)
        from public.message_files x join public.files f on f.id = x.file_id where x.message_id = t.id), '[]'::jsonb),
      'sent_at', t.sent_at,
      'edited', t.edited_at is not null and t.unsent_at is null,
      'unsent', t.unsent_at is not null,
      'seconds_left', case when t.author_id = auth.uid() and t.unsent_at is null
        then greatest(0, floor(60 - extract(epoch from clock_timestamp() - t.sent_at)))::int else 0 end) order by t.seq), '[]'::jsonb)
    into v_first, v_messages
  from (
    select * from public.messages where conversation_id = c.id and (p_before is null or seq < p_before) order by seq desc limit 50) t
  left join public.profiles p on p.id = t.author_id
  left join public.profiles o on o.id = t.for_owner;
  return v_head || public.conversation_rights(c.kind, public.is_org_staff(), (v_head ->> 'closed')::boolean, jsonb_array_length(v_head -> 'people') > 0)
    || jsonb_build_object('version', c.version, 'messages', v_messages,
         'older', exists (select 1 from public.messages where conversation_id = c.id and seq < v_first));
end;
$$;

-- ───────────────────────── 4 · Private channels ─────────────────────────
-- Holds a channel for a change by an owner who is in it. Anyone else gets what they would for one that isn't there.
create function public.require_channel_owner(p_conversation uuid) returns public.conversations
language plpgsql security definer
set search_path = ''
as $$
declare
  c public.conversations;
begin
  -- Held before it is checked: two owners taking each other out can't both pass.
  select * into c from public.conversations where id = p_conversation and kind = 'private' for update;
  if not found or public.app_role() is distinct from 'owner' or not public.can_read_conversation(p_conversation) then
    raise exception 'That conversation isn''t yours' using errcode = '42501';
  end if;
  return c;
end;
$$;

create function public.create_channel(p_name text, p_people uuid[]) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_name text := coalesce(public.trim_whitespace(p_name), '');
  v_people uuid[] := array(select distinct x from unnest(coalesce(p_people, '{}') || auth.uid()) x);
  v_id uuid;
begin
  if public.app_role() is distinct from 'owner' then
    raise exception 'Only an owner can make a private channel' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 60 then
    raise exception 'Give the channel a name, up to 60 characters.' using errcode = '22023';
  end if;
  insert into public.conversations (kind, name) values ('private', v_name) returning id into v_id;
  insert into public.conversation_members (conversation_id, user_id) select v_id, p.id from public.profiles p where p.id = any (v_people);
  -- Each one picked must now be able to read it: active, and not from a removed company.
  if (select count(*) from public.conversation_readers(v_id, 'private', null, null, null)) <> cardinality(v_people) then
    raise exception 'Someone you picked can''t sign in any more. Pick again.' using errcode = '22023';
  end if;
  return v_id;
end;
$$;

create function public.add_to_channel(p_conversation uuid, p_user uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  c public.conversations := public.require_channel_owner(p_conversation);
begin
  if c.closed_at is not null then
    raise exception 'This channel is closed.' using errcode = '22023';
  end if;
  if public.conversation_reader(c.id, p_user) then
    return;
  end if;
  insert into public.conversation_members (conversation_id, user_id) select c.id, p.id from public.profiles p where p.id = p_user on conflict do nothing;
  if not public.conversation_reader(c.id, p_user) then
    raise exception 'That person can''t sign in any more.' using errcode = '22023';
  end if;
  update public.conversations set version = version + 1 where id = c.id;
end;
$$;

create function public.remove_from_channel(p_conversation uuid, p_user uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  c public.conversations := public.require_channel_owner(p_conversation);
begin
  if not exists (
    select 1 from public.conversation_members m join public.profiles p on p.id = m.user_id
    where m.conversation_id = c.id and m.removed_at is null and p.role = 'owner' and p.status = 'active' and p.id <> p_user)
  then
    raise exception 'A channel always keeps an owner.' using errcode = '22023';
  end if;
  update public.conversation_members set removed_at = now(), removed_by = auth.uid() where conversation_id = c.id and user_id = p_user and removed_at is null;
  if found then
    update public.conversations set version = version + 1 where id = c.id;
  end if;
end;
$$;

-- Read, not written, from now on. There is no way back: a new one can be made.
create function public.close_channel(p_conversation uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  c public.conversations := public.require_channel_owner(p_conversation);
begin
  if c.closed_at is null then
    update public.conversations set closed_at = now(), closed_by = auth.uid(), version = version + 1 where id = c.id;
  end if;
end;
$$;

-- Who is in it, for the owner running it. Someone disabled is still listed, so they can be taken out.
create function public.channel_people(p_conversation uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_owners integer;
begin
  if public.app_role() is distinct from 'owner' or not public.can_read_conversation(p_conversation)
    or not exists (select 1 from public.conversations where id = p_conversation and kind = 'private')
  then
    raise exception 'That conversation isn''t yours' using errcode = '42501';
  end if;
  select count(*) into v_owners from public.conversation_members m join public.profiles p on p.id = m.user_id
    where m.conversation_id = p_conversation and m.removed_at is null and p.role = 'owner' and p.status = 'active';
  return (
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'role', p.role, 'company', s.name, 'active', p.status = 'active',
        'removable', not (p.role = 'owner' and p.status = 'active') or v_owners > 1) order by p.id <> auth.uid(), p.display_name, p.id)
    from public.conversation_members m join public.profiles p on p.id = m.user_id left join public.sub_companies s on s.id = p.sub_company_id
    where m.conversation_id = p_conversation and m.removed_at is null);
end;
$$;

-- ───────────────────────── 5 · The New tags ─────────────────────────
-- As 0030, and whether any message is unread. It now runs as its owner, since nobody reads the message tables directly;
-- it answers only about the person asking, and nothing to someone with no access.
drop function public.my_unread_flags();
create function public.my_unread_flags() returns table (any_unread boolean, lead_unread boolean, message_unread boolean)
language sql stable security definer
set search_path = ''
as $$
  select
    me.ok and exists (select 1 from public.notifications n where n.recipient_id = auth.uid() and n.read_at is null),
    me.ok and exists (select 1 from public.notifications n where n.recipient_id = auth.uid() and n.read_at is null and n.kind like 'lead\_%'),
    me.ok and exists (
      -- The cheap questions first, of every conversation they may be in; the careful ones only of what is left.
      with news as materialized (
        select c.id
        from public.conversation_candidates(auth.uid()) k join public.conversations c on c.id = k.conversation_id
        join public.messages last on last.conversation_id = c.id and last.seq = c.last_seq
        left join public.conversation_reads r on r.conversation_id = c.id and r.user_id = auth.uid()
        where c.last_seq > coalesce(r.read_seq, 0) and last.sent_at >= (select p.created_at from public.profiles p where p.id = auth.uid()))
      select 1 from news n where public.unread_messages(n.id, auth.uid()) > 0 and public.conversation_reader(n.id, auth.uid()))
  from (select public.app_role() is not null as ok) me;
$$;

-- ───────────────────────── 6 · Who may run what ─────────────────────────
revoke execute on function public.unread_messages(uuid, uuid), public.conversation_head(uuid, text, uuid, uuid, uuid), public.conversation_row(uuid),
  public.conversation_rights(text, boolean, boolean, boolean), public.conversation_candidates(uuid), public.require_channel_owner(uuid) from public, anon, authenticated;
revoke execute on function public.inbox_list(text, timestamptz), public.my_conversations(), public.job_conversations(uuid), public.message_targets(uuid),
  public.conversation_for(jsonb), public.conversation_page(uuid, bigint, bigint), public.create_channel(text, uuid[]), public.add_to_channel(uuid, uuid),
  public.remove_from_channel(uuid, uuid), public.close_channel(uuid), public.channel_people(uuid), public.my_unread_flags() from public, anon;
grant execute on function public.inbox_list(text, timestamptz), public.my_conversations(), public.job_conversations(uuid), public.message_targets(uuid),
  public.conversation_for(jsonb), public.conversation_page(uuid, bigint, bigint), public.create_channel(text, uuid[]), public.add_to_channel(uuid, uuid),
  public.remove_from_channel(uuid, uuid), public.close_channel(uuid), public.channel_people(uuid), public.my_unread_flags() to authenticated;
