-- 0056 · Conversations, messages and their files (Chris, 1 Jan 2027; Phase 6A Task 1).
-- Spec: docs/superpowers/specs/2027-01-01-phase-6a-messaging-design.md §5, §8, §10–§12.
--
-- Who is in a conversation has one definition, conversation_readers: everything that shows, writes or opens something
-- asks it. Every kind but a private channel works it out from the job, the company or the person, so nobody keeps
-- access they have lost. Owner and office are in every conversation except a private channel they weren't invited to,
-- and for that reason a message's files are decided before the line that opens every other file to them.
-- Nobody reads or writes these tables directly. Lock order: the writer's own turn, the conversation, the file.

-- ───────────────────────── 1 · Tables ─────────────────────────
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null constraint conversations_kind check (kind in ('team', 'company', 'homeowner', 'direct', 'private')),
  job_id uuid references public.jobs (id) on delete restrict,
  sub_company_id uuid references public.sub_companies (id) on delete restrict,
  person_id uuid references public.profiles (id) on delete restrict,
  name text constraint conversations_name check (name is null or char_length(public.trim_whitespace(name)) between 1 and 60),
  -- Goes up with anything a screen that is open must show again.
  version bigint not null default 0,
  last_seq bigint not null default 0,
  -- No reply needed, up to this message. A reply from the office is read from the messages themselves.
  cleared_seq bigint not null default 0,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references auth.users (id) on delete set null,
  constraint conversations_about check (
    (kind in ('team', 'homeowner') and job_id is not null and sub_company_id is null and person_id is null and name is null)
    or (kind = 'company' and job_id is not null and sub_company_id is not null and person_id is null and name is null)
    or (kind = 'direct' and job_id is null and sub_company_id is null and person_id is not null and name is null)
    or (kind = 'private' and job_id is null and sub_company_id is null and person_id is null and name is not null)),
  constraint conversations_only_channels_close check (closed_at is null or kind = 'private')
);
create unique index conversations_one_per_job on public.conversations (job_id, kind) where kind in ('team', 'homeowner');
create unique index conversations_one_per_company on public.conversations (job_id, sub_company_id) where kind = 'company';
create unique index conversations_one_per_person on public.conversations (person_id) where kind = 'direct';

-- Who is in a private channel. Rows are kept: they are the only record of who was let in, by whom and when.
create table public.conversation_members (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  added_by uuid default auth.uid() references auth.users (id) on delete set null,
  added_at timestamptz not null default now(),
  removed_by uuid references auth.users (id) on delete set null,
  removed_at timestamptz
);
create unique index conversation_members_active on public.conversation_members (conversation_id, user_id) where removed_at is null;
create index conversation_members_person on public.conversation_members (user_id) where removed_at is null;

create table public.messages (
  -- Made by the writer's own screen, so sending again after a lost answer is the same message.
  id uuid primary key,
  conversation_id uuid not null references public.conversations (id) on delete restrict,
  seq bigint not null,
  author_id uuid references public.profiles (id) on delete set null,
  author_name text not null,
  from_office boolean not null,
  for_owner uuid references public.profiles (id) on delete set null,
  body text constraint messages_body check (body is null or char_length(body) between 1 and 4000),
  sent_at timestamptz not null default clock_timestamp(),
  edited_at timestamptz,
  unsent_at timestamptz,
  constraint messages_in_order unique (conversation_id, seq),
  constraint messages_unsent_has_no_words check (unsent_at is null or body is null)
);
create index messages_by_writer on public.messages (author_id, sent_at);

-- A file's name lives here and not on `files`, whose names the audit log keeps.
create table public.message_files (
  file_id uuid primary key references public.files (id) on delete cascade,
  uploaded_by uuid references public.profiles (id) on delete set null,
  name text not null constraint message_files_name check (char_length(name) between 1 and 255),
  message_id uuid references public.messages (id) on delete restrict,
  place smallint,
  constraint message_files_placed check ((message_id is null) = (place is null))
);
create unique index message_files_order on public.message_files (message_id, place) where message_id is not null;
create index message_files_waiting on public.message_files (uploaded_by) where message_id is null;

create table public.conversation_reads (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  read_seq bigint not null default 0,
  -- The newest message this person was considered for an email about (0058).
  alerted_seq bigint not null default 0,
  primary key (conversation_id, user_id)
);

do $$
declare
  t text;
begin
  foreach t in array array['conversations', 'conversation_members', 'messages', 'message_files', 'conversation_reads'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('revoke insert, update, truncate on public.%I from service_role', t);
  end loop;
end $$;

-- Every owner reads the audit log, so it never holds a channel's name or kind, a message's words or a file's name.
insert into public.audit_field_policy (table_name, columns) values
  ('conversations', array['id', 'job_id', 'sub_company_id', 'person_id', 'created_by', 'created_at', 'closed_at', 'closed_by']),
  ('messages', array['id', 'conversation_id', 'seq', 'author_id', 'author_name', 'from_office', 'for_owner', 'sent_at', 'edited_at', 'unsent_at']);
-- Not on every message: a conversation's counters move with each one, and the message is its own entry.
create trigger audit_capture after insert or delete or update of closed_at, closed_by on public.conversations
  for each row execute function audit.capture();
create trigger audit_capture after insert or update or delete on public.messages
  for each row execute function audit.capture();

-- A message's words change or go within its first minute, and nothing else about it ever does. The functions below
-- hold to 60 seconds; the extra one here keeps an answer they have already given true.
create function public.refuse_message_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id or new.conversation_id is distinct from old.conversation_id or new.seq is distinct from old.seq
    or new.author_name is distinct from old.author_name or new.from_office is distinct from old.from_office or new.sent_at is distinct from old.sent_at
    or (new.author_id is distinct from old.author_id and new.author_id is not null)
    or (new.for_owner is distinct from old.for_owner and new.for_owner is not null)
    or ((new.body is distinct from old.body or new.edited_at is distinct from old.edited_at or new.unsent_at is distinct from old.unsent_at)
        and (old.unsent_at is not null or clock_timestamp() > old.sent_at + interval '61 seconds'
             or (new.edited_at is not distinct from old.edited_at and new.unsent_at is null)))
  then
    raise exception 'A message can''t be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger refuse_message_change before update on public.messages for each row execute function public.refuse_message_change();

-- ───────────────────────── 2 · Who is in a conversation ─────────────────────────
-- The one definition. Active people only, and nobody whose company was removed.
create function public.conversation_readers(p_conversation uuid, p_kind text, p_job uuid, p_company uuid, p_person uuid)
returns table (user_id uuid, is_office boolean)
language sql stable security definer
set search_path = ''
as $$
  select p.id, p.role in ('owner', 'office')
  from public.profiles p
  where p.status = 'active'
    and (p.sub_company_id is null or exists (select 1 from public.sub_companies s where s.id = p.sub_company_id and s.status <> 'removed'))
    and case p_kind
      when 'private' then exists (
        select 1 from public.conversation_members m where m.conversation_id = p_conversation and m.user_id = p.id and m.removed_at is null)
      when 'team' then p.role in ('owner', 'office') or (p.role in ('crew_lead', 'crew') and exists (
        select 1 from public.job_members m where m.job_id = p_job and m.user_id = p.id and m.removed_at is null and m.job_role in ('crew_lead', 'crew')))
      when 'company' then p.role in ('owner', 'office') or (p.role = 'sub' and p.sub_company_id = p_company and exists (
        select 1 from public.job_members m where m.job_id = p_job and m.sub_company_id = p_company and m.removed_at is null))
      when 'homeowner' then p.role in ('owner', 'office') or (p.role = 'homeowner' and exists (
        select 1 from public.job_members m where m.job_id = p_job and m.user_id = p.id and m.removed_at is null and m.job_role = 'homeowner'))
      when 'direct' then p.role in ('owner', 'office') or (p.role in ('crew_lead', 'crew') and p.id = p_person)
      else false
    end;
$$;

create function public.conversation_reader(p_conversation uuid, p_user uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversations c
    cross join lateral public.conversation_readers(c.id, c.kind, c.job_id, c.sub_company_id, c.person_id) r
    where c.id = p_conversation and r.user_id = p_user);
$$;

-- The signed-in person, by a sign-in their role is allowed (app_role). False, never null.
create function public.can_read_conversation(p_conversation uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.app_role() is not null and public.conversation_reader(p_conversation, auth.uid());
$$;

-- Read, not written: a closed channel, or one whose owners have all gone.
create function public.conversation_closed(p_conversation uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversations c
    where c.id = p_conversation and c.kind = 'private' and (c.closed_at is not null or not exists (
      select 1 from public.conversation_members m join public.profiles p on p.id = m.user_id
      where m.conversation_id = c.id and m.removed_at is null and p.role = 'owner' and p.status = 'active')));
$$;

-- The office has answered up to here: its last message that still stands, or No reply needed.
create function public.conversation_answered_to(p_conversation uuid) returns bigint
language sql stable security definer
set search_path = ''
as $$
  select greatest(c.cleared_seq, coalesce((
      select max(t.seq) from public.messages t where t.conversation_id = c.id and t.from_office and t.unsent_at is null), 0))
  from public.conversations c where c.id = p_conversation;
$$;

create function public.conversation_needs_answer(p_conversation uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversations c join public.messages t on t.conversation_id = c.id
    where c.id = p_conversation and c.kind <> 'private' and not t.from_office and t.unsent_at is null
      and t.seq > public.conversation_answered_to(c.id));
$$;

-- ───────────────────────── 3 · Writing ─────────────────────────
create function public.message_body(p_body text, p_has_files boolean) returns text
language plpgsql immutable
set search_path = ''
as $$
declare
  v_body text := nullif(public.trim_whitespace(p_body), '');
begin
  if v_body is null and not p_has_files then
    raise exception 'Write something or add a file.' using errcode = '22023';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'A message can be up to 4,000 characters.' using errcode = '22023';
  end if;
  return v_body;
end;
$$;

-- Sends a message, and makes the conversation with its first one. p_to is {conversation} or {kind, job, company, person}.
create function public.send_message(
  p_id uuid, p_to jsonb, p_body text default null, p_files uuid[] default '{}', p_for_owner uuid default null
) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role public.app_role := public.app_role();
  v_staff boolean := public.is_org_staff();
  v_files uuid[] := coalesce(p_files, '{}');
  v_body text;
  v_conversation uuid := (p_to ->> 'conversation')::uuid;
  v_kind text := p_to ->> 'kind';
  v_job uuid := (p_to ->> 'job')::uuid;
  v_company uuid := (p_to ->> 'company')::uuid;
  v_person uuid := (p_to ->> 'person')::uuid;
  v_sent public.messages;
  v_seq bigint;
begin
  if v_role is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_id is null or p_to is null then
    raise exception 'A message needs an id and somewhere to go' using errcode = '22023';
  end if;
  if cardinality(v_files) > 10 then
    raise exception 'A message can have up to 10 files.' using errcode = '22023';
  end if;
  v_body := public.message_body(p_body, cardinality(v_files) > 0);

  -- One message at a time from each person: the same one sent twice at once waits here and finds itself below.
  perform pg_advisory_xact_lock(hashtextextended('message-writer:' || v_uid, 0));
  select * into v_sent from public.messages where id = p_id;
  if found then
    if v_sent.author_id is distinct from v_uid then
      raise exception 'That message isn''t yours' using errcode = '42501';
    end if;
    return jsonb_build_object('ok', true, 'conversation', v_sent.conversation_id, 'seq', v_sent.seq);
  end if;

  if v_conversation is not null then
    select kind, job_id, sub_company_id, person_id into v_kind, v_job, v_company, v_person from public.conversations where id = v_conversation;
  elsif v_kind is null or v_kind not in ('team', 'company', 'homeowner', 'direct')
    or (v_kind = 'direct') is distinct from (v_person is not null) or (v_kind = 'direct') is not distinct from (v_job is not null)
    or (v_kind = 'company') is distinct from (v_company is not null)
  then
    raise exception 'That isn''t somewhere a message can go' using errcode = '22023';
  end if;
  if not exists (select 1 from public.conversation_readers(v_conversation, v_kind, v_job, v_company, v_person) r where r.user_id = v_uid) then
    raise exception 'That conversation isn''t yours' using errcode = '42501';
  end if;
  if p_for_owner is not null and (v_staff or v_kind not in ('company', 'homeowner', 'direct') or not exists (
    select 1 from public.profiles where id = p_for_owner and role = 'owner' and status = 'active'))
  then
    raise exception 'That person can''t be written to here' using errcode = '22023';
  end if;
  if public.conversation_closed(v_conversation) then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  if v_staff and v_kind <> 'private' and not exists (
    select 1 from public.conversation_readers(v_conversation, v_kind, v_job, v_company, v_person) r where not r.is_office)
  then
    return jsonb_build_object('ok', false, 'reason', 'nobody');
  end if;
  if (select count(*) from public.messages where author_id = v_uid and sent_at > clock_timestamp() - interval '1 minute') >= 30 then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  -- Their own uploads, checked by the server, in no message yet, each once. Their own turn above holds these still.
  if (select count(*) from public.message_files x join public.files f on f.id = x.file_id
      where x.file_id = any (v_files) and x.uploaded_by = v_uid and x.message_id is null and f.status = 'ready') <> cardinality(v_files)
  then
    return jsonb_build_object('ok', false, 'reason', 'files');
  end if;

  if v_conversation is null then
    insert into public.conversations (kind, job_id, sub_company_id, person_id) values (v_kind, v_job, v_company, v_person) on conflict do nothing;
    select id into strict v_conversation from public.conversations
      where kind = v_kind and job_id is not distinct from v_job and sub_company_id is not distinct from v_company and person_id is not distinct from v_person;
  end if;
  -- Numbered while the conversation is held, so a message is never seen before one with a lower number.
  update public.conversations set last_seq = last_seq + 1, version = version + 1 where id = v_conversation returning last_seq into v_seq;
  insert into public.messages (id, conversation_id, seq, author_id, author_name, from_office, for_owner, body)
    select p_id, v_conversation, v_seq, p.id, p.display_name, v_staff, p_for_owner, v_body from public.profiles p where p.id = v_uid;
  update public.message_files x set message_id = p_id, place = o.place
    from unnest(v_files) with ordinality as o (file_id, place) where x.file_id = o.file_id;
  insert into public.conversation_reads as r (conversation_id, user_id, read_seq) values (v_conversation, v_uid, v_seq)
    on conflict (conversation_id, user_id) do update set read_seq = greatest(r.read_seq, excluded.read_seq);
  return jsonb_build_object('ok', true, 'conversation', v_conversation, 'seq', v_seq);
end;
$$;

-- The caller's own message, its conversation held, for a change in its first minute.
create function public.lock_my_message(p_id uuid) returns public.messages
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.messages;
begin
  select * into v from public.messages where id = p_id;
  if not found or v.author_id is distinct from auth.uid() or not public.can_read_conversation(v.conversation_id) then
    raise exception 'That message isn''t yours' using errcode = '42501';
  end if;
  perform 1 from public.conversations where id = v.conversation_id for update;
  select * into v from public.messages where id = p_id;
  return v;
end;
$$;

create function public.edit_message(p_id uuid, p_body text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.messages := public.lock_my_message(p_id);
  v_body text := public.message_body(p_body, exists (select 1 from public.message_files where message_id = p_id));
begin
  if v.unsent_at is not null or clock_timestamp() > v.sent_at + interval '60 seconds' then
    return jsonb_build_object('ok', false, 'reason', 'too_late');
  end if;
  if public.conversation_closed(v.conversation_id) then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  if v_body is distinct from v.body then
    update public.messages set body = v_body, edited_at = clock_timestamp() where id = p_id;
    update public.conversations set version = version + 1 where id = v.conversation_id;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Takes a message back: its words go, and its files belong to nothing, so nobody can open them. The server then removes
-- the stored files; the cron removes any it couldn't.
create function public.unsend_message(p_id uuid) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.messages := public.lock_my_message(p_id);
begin
  if v.unsent_at is not null then
    return jsonb_build_object('ok', true);
  end if;
  if clock_timestamp() > v.sent_at + interval '60 seconds' then
    return jsonb_build_object('ok', false, 'reason', 'too_late');
  end if;
  update public.messages set body = null, unsent_at = clock_timestamp() where id = p_id;
  delete from public.message_files where message_id = p_id;
  update public.conversations set version = version + 1 where id = v.conversation_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- ───────────────────────── 4 · Read, and No reply needed ─────────────────────────
create function public.mark_conversation_read(p_conversation uuid, p_seq bigint) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_last bigint;
begin
  if not public.can_read_conversation(p_conversation) then
    raise exception 'That conversation isn''t yours' using errcode = '42501';
  end if;
  select last_seq into v_last from public.conversations where id = p_conversation;
  insert into public.conversation_reads as r (conversation_id, user_id, read_seq) values (p_conversation, auth.uid(), greatest(0, least(p_seq, v_last)))
    on conflict (conversation_id, user_id) do update set read_seq = greatest(r.read_seq, excluded.read_seq);
  if p_seq >= v_last then
    update public.notifications set read_at = now()
      where recipient_id = auth.uid() and kind = 'message' and entity_id = p_conversation and read_at is null;
  end if;
end;
$$;

-- Owner and office: this needs no reply, up to the message they were looking at.
create function public.clear_needs_answer(p_conversation uuid, p_seq bigint) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_org_staff() or not public.can_read_conversation(p_conversation)
    or exists (select 1 from public.conversations where id = p_conversation and kind = 'private')
  then
    raise exception 'That conversation isn''t yours to clear' using errcode = '42501';
  end if;
  update public.conversations set cleared_seq = least(p_seq, last_seq), version = version + 1
    where id = p_conversation and cleared_seq < least(p_seq, last_seq);
end;
$$;

-- ───────────────────────── 5 · Files ─────────────────────────
alter table public.files add constraint files_message_kept_apart
  check (audience <> 'message' or (bucket = 'private-files' and job_id is null and lead_id is null and document_kind is null and original_name is null));

-- Records an upload for a message and answers where to store it. Any signed-in person; only the server marks it ready.
create function public.start_message_upload(p_file uuid, p_mime text, p_bytes bigint, p_sha256 text, p_name text) returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_name text := left(public.trim_whitespace(p_name), 255);
  v_path text := p_file || '/original';
begin
  if public.app_role() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if coalesce(v_name, '') = '' then
    raise exception 'A file needs a name' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('message-writer:' || auth.uid(), 0));
  if (select count(*) from public.message_files where uploaded_by = auth.uid() and message_id is null) >= 60 then
    raise exception 'Too many files are waiting. Send or remove some first.' using errcode = '54000';
  end if;
  insert into public.files (id, bucket, path, audience, mime_type, byte_size, sha256, uploaded_by)
    values (p_file, 'private-files', v_path, 'message', p_mime, p_bytes, p_sha256, auth.uid());
  insert into public.message_files (file_id, uploaded_by, name) values (p_file, auth.uid(), v_name);
  return v_path;
end;
$$;

create or replace function public.can_read_file(p_file uuid) returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_role public.app_role := public.app_role();
  f public.files%rowtype;
  v_grant_target uuid;
  v_attached public.message_files%rowtype;
begin
  if v_role is null then
    return false;
  end if;
  select * into f from public.files where id = p_file;
  if not found or f.status <> 'ready' then
    return false;
  end if;
  -- Before owner and office: a private channel's files aren't theirs unless they are in it (0056).
  if f.audience = 'message' then
    if v_role = 'homeowner' and f.mime_type <> 'application/pdf' and f.derivative_of is null then
      return false;
    end if;
    select * into v_attached from public.message_files where file_id = coalesce(f.derivative_of, f.id);
    if not found then
      return false;
    end if;
    if v_attached.message_id is null then
      return v_attached.uploaded_by is not distinct from auth.uid();
    end if;
    return coalesce((select public.conversation_reader(t.conversation_id, auth.uid()) from public.messages t where t.id = v_attached.message_id), false);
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

-- A message file is made by start_message_upload, never directly, owner and office included.
create or replace function public.can_create_file(p_bucket text, p_job uuid, p_audience public.file_audience) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case
    when p_audience = 'message' then false
    when public.is_org_staff() then true
    when p_bucket <> 'private-files' or p_job is null or not public.is_job_member(p_job) then false
    when public.app_role() in ('crew_lead', 'crew') then p_audience in ('job_team', 'job_shared_homeowner', 'staff')
    when public.app_role() = 'sub' then p_audience = 'job_team'
    else false
  end
$$;

-- An uploader sees their own files whatever the audience, except in messages: there, being taken off the job counts for
-- them too. No sub-query here (0032).
alter policy files_select on public.files
  using (public.can_read_file(id) or (uploaded_by = auth.uid() and public.app_role() is not null and audience <> 'message'));
alter policy files_mark_ready on public.files
  using (uploaded_by = (select auth.uid()) and status = 'pending' and audience <> 'message' and (select public.app_role()) is not null)
  with check (uploaded_by = (select auth.uid()) and status = 'ready' and audience <> 'message');

-- ───────────────────────── 6 · A job with messages is a record to keep ─────────────────────────
create or replace function public.delete_job(p_job uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_status text;
  v_contract uuid;
begin
  if not public.is_org_staff() then
    raise exception 'Only owner or office can delete a job' using errcode = '42501';
  end if;
  select status into v_status from public.jobs where id = p_job for update;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  -- Said on its own (0056): the job may look empty, its people gone, and still hold what was said.
  if exists (select 1 from public.conversations where job_id = p_job) then
    raise exception 'This job has messages. Keep it.' using errcode = '22023';
  end if;
  if v_status <> 'pre_construction'
    or exists (select 1 from public.job_members where job_id = p_job)
    or exists (select 1 from public.files where job_id = p_job)
    or exists (select 1 from public.invitations where job_id = p_job)
    or exists (select 1 from public.contracts where job_id = p_job and status <> 'draft')
    or exists (select 1 from public.quick_jobs where job_id = p_job)
  then
    raise exception 'Only an empty pre-construction job can be deleted' using errcode = '22023';
  end if;
  delete from public.contracts where job_id = p_job returning id into v_contract;
  -- The draft held the homeowners' names and emails. It was never sent, so its history keeps only that it existed.
  if v_contract is not null then
    update public.audit_log set
        before = case when before is null then null else jsonb_build_object('erased', true) end,
        after = case when after is null then null else jsonb_build_object('erased', true) end
      where table_name = 'contracts' and row_id = v_contract::text;
  end if;
  delete from public.jobs where id = p_job;
end;
$$;

-- ───────────────────────── 7 · Who may run what ─────────────────────────
revoke execute on function public.refuse_message_change(), public.conversation_readers(uuid, text, uuid, uuid, uuid), public.conversation_reader(uuid, uuid),
  public.conversation_closed(uuid), public.conversation_answered_to(uuid), public.conversation_needs_answer(uuid), public.message_body(text, boolean),
  public.lock_my_message(uuid) from public, anon, authenticated;
revoke execute on function public.can_read_conversation(uuid), public.send_message(uuid, jsonb, text, uuid[], uuid), public.edit_message(uuid, text),
  public.unsend_message(uuid), public.mark_conversation_read(uuid, bigint), public.clear_needs_answer(uuid, bigint),
  public.start_message_upload(uuid, text, bigint, text, text) from public, anon;
grant execute on function public.can_read_conversation(uuid), public.send_message(uuid, jsonb, text, uuid[], uuid), public.edit_message(uuid, text),
  public.unsend_message(uuid), public.mark_conversation_read(uuid, bigint), public.clear_needs_answer(uuid, bigint),
  public.start_message_upload(uuid, text, bigint, text, text) to authenticated;
