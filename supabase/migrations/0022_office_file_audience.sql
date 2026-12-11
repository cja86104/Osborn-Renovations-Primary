-- 0022 · A file audience for owner and office only (10 Dec 2026).
-- Spec: docs/superpowers/specs/2026-12-10-phase-2-leads-crm-design.md §5. Lead photos use it: the 'staff'
-- audience is not private enough, because a 'staff' file with no job is readable by every crew lead and crew member.
-- On its own because Postgres cannot use an enum value in the transaction that adds it; 0023 sets its rules.

alter type public.file_audience add value 'office';
