-- 0055 · A file audience for messages (Chris, 1 Jan 2027; Phase 6A Task 1).
-- Spec: docs/superpowers/specs/2027-01-01-phase-6a-messaging-design.md §11. On its own because Postgres cannot use an
-- enum value in the transaction that adds it; 0056 sets its rules.

alter type public.file_audience add value 'message';
