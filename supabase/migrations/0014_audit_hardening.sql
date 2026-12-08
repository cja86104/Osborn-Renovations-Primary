-- 0014 · Audit log (third-party review, section 4; fresh review, 8 Dec 2026)
-- 1. Audit history is written only by the capture triggers. The server key can no longer insert entries.
-- 2. Credential changes are recorded with identity and time only (blueprint): a password or login-email change in
--    Supabase Auth adds an entry naming the account and which credential changed, never the value. A login-email
--    change also updates the person's contact email (Chris, 8 Dec 2026).
-- 3. Notification preferences are audited. Rows are identified by the table's key columns (audit_field_policy
--    .key_columns), so composite keys such as notification_prefs (user_id, kind) get a real row id.
-- 4. An 'ai' audit entry must name its model and tool. Recording integration and AI actors is a requirement of
--    the integration phases and Phase 13 (spec §6.3).

-- ───────────────────────── 1 · Trigger-only writes ─────────────────────────
revoke insert on public.audit_log from service_role;

-- ───────────────────────── 3 · Row identity from key columns ─────────────────────────
alter table public.audit_field_policy add column key_columns text[] not null default array['id'];
update public.audit_field_policy set key_columns = array['profile_id'] where table_name = 'profile_contacts';

create or replace function audit.capture() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_cols text[];
  v_keys text[];
  v_old jsonb;
  v_new jsonb;
  v_before jsonb;
  v_after jsonb;
  v_row text;
  v_uid uuid := auth.uid();
begin
  select columns, key_columns into v_cols, v_keys from public.audit_field_policy where table_name = tg_table_name;
  v_cols := coalesce(v_cols, '{}');
  v_keys := coalesce(v_keys, array['id']);
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := to_jsonb(old);
    select jsonb_object_agg(key, value) into v_before from jsonb_each(v_old) where key = any (v_cols);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := to_jsonb(new);
    select jsonb_object_agg(key, value) into v_after from jsonb_each(v_new) where key = any (v_cols);
  end if;
  select string_agg(coalesce(v_new, v_old) ->> k.name, ':' order by k.position) into v_row
    from unnest(v_keys) with ordinality as k(name, position);
  insert into public.audit_log (actor_type, actor_id, table_name, row_id, action, before, after)
  values (
    case when v_uid is null then 'system' else 'user' end,
    v_uid,
    tg_table_name,
    v_row,
    lower(tg_op),
    v_before,
    v_after
  );
  return coalesce(new, old);
end;
$$;
revoke execute on function audit.capture() from public, anon, authenticated;

insert into public.audit_field_policy (table_name, columns, key_columns)
  values ('notification_prefs', array['user_id', 'kind', 'in_app', 'email', 'sms', 'updated_at'], array['user_id', 'kind']);
create trigger audit_capture after insert or update or delete on public.notification_prefs
  for each row execute function audit.capture();

-- ───────────────────────── 2 · Credential changes ─────────────────────────
create function audit.capture_credential_change() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_type text := case when auth.uid() is null then 'system' else 'user' end;
begin
  if new.encrypted_password is distinct from old.encrypted_password then
    insert into public.audit_log (actor_type, actor_id, table_name, row_id, action, after)
      values (v_type, v_uid, 'auth.users', new.id::text, 'update', jsonb_build_object('credential', 'password'));
  end if;
  if new.email is distinct from old.email and new.email is not null then
    insert into public.audit_log (actor_type, actor_id, table_name, row_id, action, after)
      values (v_type, v_uid, 'auth.users', new.id::text, 'update', jsonb_build_object('credential', 'email'));
    -- The contact email follows the login email (it was set from it at invitation).
    update public.profile_contacts set email = lower(btrim(new.email))
      where profile_id = new.id and email is distinct from lower(btrim(new.email));
  end if;
  return new;
end;
$$;
revoke execute on function audit.capture_credential_change() from public, anon, authenticated;
create trigger audit_credential_change after update of encrypted_password, email on auth.users
  for each row execute function audit.capture_credential_change();

-- ───────────────────────── 4 · AI entries ─────────────────────────
alter table public.audit_log
  add constraint audit_log_ai_names_model_and_tool check (actor_type <> 'ai' or (ai_model is not null and ai_tool is not null));
