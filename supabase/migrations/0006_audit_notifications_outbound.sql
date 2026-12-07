-- 0006 · Audit log, notifications, outbound queue
-- Append-only audit of every business table (allowed columns only), in-app notifications with
-- per-user preferences, and a durable queue for every external send (email now, SMS later).

-- ───────────────────────── Audit ─────────────────────────
create schema if not exists audit;
revoke all on schema audit from public, anon, authenticated;

create table public.audit_field_policy (
  table_name text primary key,
  columns text[] not null
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_type text not null check (actor_type in ('user', 'system', 'integration', 'ai')),
  actor_id uuid,
  table_name text not null,
  row_id text,
  action text not null check (action in ('insert', 'update', 'delete')),
  before jsonb,
  after jsonb,
  ai_model text,
  ai_tool text
);
create index audit_log_table_row_idx on public.audit_log (table_name, row_id, occurred_at desc);
create index audit_log_occurred_idx on public.audit_log (occurred_at desc);

-- Captures only the columns listed in audit_field_policy for the table (none when unlisted).
create function audit.capture() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_cols text[];
  v_old jsonb;
  v_new jsonb;
  v_before jsonb;
  v_after jsonb;
  v_uid uuid := auth.uid();
begin
  select columns into v_cols from public.audit_field_policy where table_name = tg_table_name;
  v_cols := coalesce(v_cols, '{}');
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := to_jsonb(old);
    select jsonb_object_agg(key, value) into v_before from jsonb_each(v_old) where key = any (v_cols);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := to_jsonb(new);
    select jsonb_object_agg(key, value) into v_after from jsonb_each(v_new) where key = any (v_cols);
  end if;
  insert into public.audit_log (actor_type, actor_id, table_name, row_id, action, before, after)
  values (
    case when v_uid is null then 'system' else 'user' end,
    v_uid,
    tg_table_name,
    coalesce(v_new ->> 'id', v_old ->> 'id', v_new ->> 'profile_id', v_old ->> 'profile_id'),
    lower(tg_op),
    v_before,
    v_after
  );
  return coalesce(new, old);
end;
$$;
revoke execute on function audit.capture() from public, anon, authenticated;

-- Every column of every Phase 1 business table except secrets (invitations.token_hash).
insert into public.audit_field_policy (table_name, columns)
select c.table_name, array_agg(c.column_name::text order by c.ordinal_position)
from information_schema.columns c
where c.table_schema = 'public'
  and c.table_name in ('sub_companies', 'profiles', 'profile_contacts', 'company_settings', 'company_identifiers',
    'company_financial_settings', 'labor_rates', 'jobs', 'job_members', 'invitations', 'files', 'file_grants')
  and not (c.table_name = 'invitations' and c.column_name = 'token_hash')
group by c.table_name;

do $$
declare
  t text;
begin
  foreach t in array array['sub_companies', 'profiles', 'profile_contacts', 'company_settings', 'company_identifiers',
    'company_financial_settings', 'labor_rates', 'jobs', 'job_members', 'invitations', 'files', 'file_grants']
  loop
    execute format(
      'create trigger audit_capture after insert or update or delete on public.%I for each row execute function audit.capture()', t);
  end loop;
end;
$$;

alter table public.audit_log enable row level security;
alter table public.audit_log force row level security;
alter table public.audit_field_policy enable row level security;
alter table public.audit_field_policy force row level security;

create policy audit_log_select on public.audit_log for select to authenticated
  using (public.app_role() = 'owner');
create policy audit_field_policy_select on public.audit_field_policy for select to authenticated
  using (public.app_role() = 'owner');

revoke all on public.audit_log, public.audit_field_policy from anon, authenticated, service_role;
grant select on public.audit_log, public.audit_field_policy to authenticated;
grant select, insert on public.audit_log to service_role;
grant select on public.audit_field_policy to service_role;

-- ───────────────────────── Notifications ─────────────────────────
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind ~ '^[a-z][a-z_]{1,48}$'),
  title text not null check (char_length(title) between 1 and 160),
  body text check (body is null or char_length(body) <= 1000),
  link_path text check (link_path is null or (link_path like '/%' and link_path not like '//%')),
  entity_type text,
  entity_id uuid,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_recipient_unread_idx on public.notifications (recipient_id, created_at desc) where read_at is null;
create index notifications_recipient_idx on public.notifications (recipient_id, created_at desc);

create table public.notification_prefs (
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind ~ '^[a-z][a-z_]{1,48}$'),
  in_app boolean not null default true,
  email boolean not null default true,
  sms boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind)
);
create trigger notification_prefs_updated_at before update on public.notification_prefs
  for each row execute function public.set_updated_at();

-- Server-side only: triggers and security-definer functions call this; signed-in users cannot.
create function public.notify(
  p_recipient uuid, p_kind text, p_title text, p_body text, p_link text, p_entity_type text, p_entity_id uuid
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if exists (select 1 from public.notification_prefs where user_id = p_recipient and kind = p_kind and not in_app) then
    return null;
  end if;
  insert into public.notifications (recipient_id, kind, title, body, link_path, entity_type, entity_id)
    values (p_recipient, p_kind, p_title, p_body, p_link, p_entity_type, p_entity_id)
    returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.notify(uuid, text, text, text, text, text, uuid) from public, anon, authenticated;

create function public.notify_invitation_accepted() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if old.redeemed_at is null and new.redeemed_at is not null
     and exists (select 1 from public.profiles where id = new.invited_by) then
    perform public.notify(new.invited_by, 'invitation_accepted', new.display_name || ' accepted your invitation',
      null, '/office/people', 'invitation', new.id);
  end if;
  return new;
end;
$$;
create trigger invitations_notify_accepted after update of redeemed_at on public.invitations
  for each row execute function public.notify_invitation_accepted();

create function public.notify_job_member_added() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_job text;
begin
  select name into v_job from public.jobs where id = new.job_id;
  perform public.notify(new.user_id, 'job_assigned', 'You were added to ' || coalesce(v_job, 'a job'),
    null, '/office', 'job', new.job_id);
  return new;
end;
$$;
create trigger job_members_notify_added after insert on public.job_members
  for each row execute function public.notify_job_member_added();
revoke execute on function public.notify_invitation_accepted(), public.notify_job_member_added()
  from public, anon, authenticated;

alter table public.notifications enable row level security;
alter table public.notifications force row level security;
alter table public.notification_prefs enable row level security;
alter table public.notification_prefs force row level security;

create policy notifications_select on public.notifications for select to authenticated
  using (public.app_role() is not null and recipient_id = auth.uid());
create policy notifications_mark_read on public.notifications for update to authenticated
  using (public.app_role() is not null and recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

create policy notification_prefs_select on public.notification_prefs for select to authenticated
  using (public.app_role() is not null and user_id = auth.uid());
create policy notification_prefs_insert on public.notification_prefs for insert to authenticated
  with check (public.app_role() is not null and user_id = auth.uid());
create policy notification_prefs_update on public.notification_prefs for update to authenticated
  using (public.app_role() is not null and user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.notifications, public.notification_prefs from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant select, insert on public.notification_prefs to authenticated;
grant update (in_app, email, sms) on public.notification_prefs to authenticated;

-- ───────────────────────── Outbound queue ─────────────────────────
-- Written only with the secret key (server). The payload can hold a one-time link, so it is never
-- readable by signed-in users and is erased once the send succeeds or finally fails.
create table public.outbound_operations (
  id uuid primary key default gen_random_uuid(),
  operation_key text not null unique check (char_length(operation_key) between 3 and 200),
  channel text not null check (channel in ('email')),
  recipient text not null,
  template text not null check (template in ('invitation')),
  payload jsonb,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  lease_until timestamptz,
  last_error text,
  provider_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz
);
create index outbound_due_idx on public.outbound_operations (next_attempt_at) where status in ('pending', 'sending');
create trigger outbound_operations_updated_at before update on public.outbound_operations
  for each row execute function public.set_updated_at();

-- Atomically leases up to p_limit due operations. A 'sending' row whose lease expired is due again.
-- p_key_prefix limits the claim to one operation family or key (used for immediate sends and tests).
create function public.claim_outbound(p_limit integer, p_lease_seconds integer, p_key_prefix text default null)
returns setof public.outbound_operations
language sql
set search_path = ''
as $$
  update public.outbound_operations o
     set status = 'sending', attempts = o.attempts + 1,
         lease_until = now() + make_interval(secs => p_lease_seconds)
   where o.id in (
     select id from public.outbound_operations
      where next_attempt_at <= now()
        and (status = 'pending' or (status = 'sending' and lease_until < now()))
        and (p_key_prefix is null or starts_with(operation_key, p_key_prefix))
      order by next_attempt_at
      limit p_limit
      for update skip locked)
  returning o.*
$$;
revoke execute on function public.claim_outbound(integer, integer, text) from public, anon, authenticated;
grant execute on function public.claim_outbound(integer, integer, text) to service_role;

alter table public.outbound_operations enable row level security;
alter table public.outbound_operations force row level security;
create policy outbound_operations_owner_select on public.outbound_operations for select to authenticated
  using (public.app_role() = 'owner');
revoke all on public.outbound_operations from anon, authenticated;
grant select (id, operation_key, channel, recipient, template, status, attempts, next_attempt_at, last_error,
  provider_id, created_at, updated_at, sent_at) on public.outbound_operations to authenticated;
