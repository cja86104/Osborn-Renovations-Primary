-- 0020 · "You were added to <job>" opens that job (9 Dec 2026). Since 0016 the link was the member's area home,
-- which is the page they are usually already on, so tapping it did nothing. It now carries ?job=<id>: the
-- homeowner portal switches to that job; the trade partner and field homes scroll to its card and mark it.
create or replace function public.notify_job_member_added() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_job text;
  v_home text;
begin
  select name into v_job from public.jobs where id = new.job_id;
  v_home := coalesce(public.home_path_for(new.user_id), '/office');
  perform public.notify(new.user_id, 'job_assigned', public.notification_title('You were added to ', coalesce(v_job, 'a job')),
    null, v_home || '?job=' || new.job_id, 'job', new.job_id);
  return new;
end;
$$;
