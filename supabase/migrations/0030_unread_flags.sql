-- 0030 · One question for the shell's "New" tags (Phase 2 deep review, 10 Dec 2026). Every owner and office page
-- asked twice (anything unread, anything unread about leads); this answers both in one call. Runs as the caller, so
-- the notifications rules decide what is seen, as before. Test: tests/isolated/unread-flags.test.ts.

create function public.my_unread_flags() returns table (any_unread boolean, lead_unread boolean)
language sql stable
set search_path = ''
as $$
  select
    exists (select 1 from public.notifications n where n.recipient_id = auth.uid() and n.read_at is null),
    exists (select 1 from public.notifications n where n.recipient_id = auth.uid() and n.read_at is null and n.kind like 'lead\_%')
$$;
revoke execute on function public.my_unread_flags() from public, anon;
grant execute on function public.my_unread_flags() to authenticated;
