-- 0059 · Marking a conversation read takes its turn with a message being sent (Chris's browser run, 1 Jan 2027; Phase
-- 6A). Found as a send answered with an error: someone who opened a conversation and wrote at once.
--
-- Sending holds the conversation, then the writer's notification, then how far they have read. Marking read took the
-- last two the other way round and the conversation not at all, so the two could wait on each other until Postgres
-- refused one. It also looked up the newest message without holding it there: one arriving at that moment had its
-- notification marked read with the older ones, and never said New.
--
-- Now it holds the conversation first, as everything else that changes one does. `for share` lets any number of people
-- mark it read at the same time; only a message being sent waits, and only for that moment.
create or replace function public.mark_conversation_read(p_conversation uuid, p_seq bigint) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_last bigint;
begin
  if not public.can_read_conversation(p_conversation) then
    raise exception 'That conversation isn''t yours' using errcode = '42501';
  end if;
  select last_seq into v_last from public.conversations where id = p_conversation for share;
  insert into public.conversation_reads as r (conversation_id, user_id, read_seq) values (p_conversation, auth.uid(), greatest(0, least(p_seq, v_last)))
    on conflict (conversation_id, user_id) do update set read_seq = greatest(r.read_seq, excluded.read_seq);
  if p_seq >= v_last then
    update public.notifications set read_at = now()
      where recipient_id = auth.uid() and kind = 'message' and entity_id = p_conversation and read_at is null;
  end if;
end;
$$;
