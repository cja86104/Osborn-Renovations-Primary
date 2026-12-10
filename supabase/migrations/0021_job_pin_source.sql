-- 0021 · How a job's map pin was set (10 Dec 2026).
-- Spec: docs/superpowers/specs/2026-12-10-job-address-pin-design.md §5.
-- 'address': looked up from the job's address; 'hand': placed by moving the map. Null: no pin, or a pin saved
-- before this migration (those are looked up again the next time the job is saved).

alter table public.jobs
  add column site_pin_source text,
  add constraint jobs_site_pin_source_valid check (site_pin_source is null or site_pin_source in ('address', 'hand')),
  add constraint jobs_site_pin_source_matches_pin check (site_pin_source is null or site_lat is not null);

-- 0002 grants UPDATE on jobs column by column (jobs_update RLS still limits writes to owner and office).
grant update (site_pin_source) on public.jobs to authenticated;

update public.audit_field_policy
  set columns = columns || array['site_pin_source']
  where table_name = 'jobs';
