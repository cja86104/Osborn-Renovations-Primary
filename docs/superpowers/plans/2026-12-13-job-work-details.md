# Job work details and crew notes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every job carries owner-written work details (read by crew, trade partners and the homeowner) and crew notes (read by crew and trade partners, never the homeowner), set on New job, edited on the job panel, carried from a won lead and shown on the crew, trade partner and homeowner homes.

**Architecture:** `jobs.work_details` column (same audience as the job row) plus a `job_crew_notes` table (one row per job) behind a row rule that leaves out the homeowner. Only `create_job`, `save_job` and `win_lead` (security definer) write either, in their existing single transaction. Screens read through `app/lib/jobs.server.ts`; one shared folding text block shows both on the cards.

**Tech Stack:** Postgres migrations (Supabase), React Router v7, TypeScript strict, Zod, Tailwind, Vitest (unit + isolated Postgres), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-13-job-work-details-design.md`

## Global Constraints

- Work details: null or 1–4,000 characters after trimming. Crew notes: 1–2,000 characters after trimming; empty means no row.
- Lengths are counted in characters (code points) on both sides: Postgres `char_length`, JavaScript `[...s].length` (never `s.length`, which counts UTF-16 units).
- Blank or whitespace-only input is stored as null / no row.
- Homeowner never reads `job_crew_notes`, enforced in Postgres.
- No direct write grants on `job_crew_notes` and no column grant on `jobs.work_details`.
- Row rules: no-argument helpers in a sub-select (`(select public.is_org_staff())`); per-row helpers bare.
- Optional function arguments `default null`. Never edit an applied migration; this is `0033`.
- Copy, exact: labels "Work details" and "Crew notes". Help under work details: "What the homeowner wants done. No prices: crew, trade partners and the homeowner can read this." Help under crew notes: "Lockbox, pets, access, anything the crew should know. Crew and trade partners can read this; the homeowner can't." Empty read-only value on the job panel: "Not set yet". Fold toggle: "Show all" / "Show less".
- No `@ts-ignore`, `as any`, `eslint-disable`. No new colours; `panel-cut` untouched. Field tap targets ≥ 48 px.
- Never create a branch, commit or push: each task ends with "stop for Chris to commit".

## Review Focus

1. Whitespace-only or blank-line-only text in either box: saved as empty (null / no row), shown as "Not set yet", hidden on cards; never a refused save.
2. Text with emoji or accented letters at the limit: a 4,000-character value accepted by the form is accepted by Postgres (code-point counting on both sides).
3. Clearing crew notes on the job panel deletes the row; the cards stop showing them.
4. A long unbroken string (pasted link, lockbox code run) wraps on a 375 px phone instead of widening the card (`[overflow-wrap:anywhere]`).
5. A crew member removed from the job, or a sub whose company is removed, reads no crew notes and no job.

---

### Task 1: Database — column, notes table, rule, functions, audit (migration 0033)

**Files:**
- Create: `supabase/migrations/0033_job_work_details.sql`
- Create: `tests/isolated/job-work-details.test.ts`
- Modify: `app/lib/database.types.ts` (by hand in the generated shape; Chris regenerates with `npm run db:types` after applying and the diff must be empty)

**Interfaces:**
- Produces: `jobs.work_details text null`; table `job_crew_notes(job_id uuid pk, body text, updated_at timestamptz, updated_by uuid)`; `is_job_worker(p_job uuid) returns boolean`; `create_job(p_name text, p_status text, p_site jsonb, p_work_details text default null, p_crew_notes text default null) returns uuid`; `save_job(p_job uuid, p_name text, p_status text, p_site jsonb, p_work_details text default null, p_crew_notes text default null) returns uuid`; `win_lead` (signature unchanged) copies `leads.description` into `work_details`.

- [ ] **Step 1: Write the failing isolated tests** in `tests/isolated/job-work-details.test.ts`, same harness as `win-lead.test.ts` (`startIsolatedDatabase`, `fixtures`, `fx.as`, `sqlState`):
  - `create_job and save_job set and clear both fields in one call`: office `create_job(..., p_work_details => '  Gut the hall bath  ', p_crew_notes => 'Lockbox 4417')` → `work_details = 'Gut the hall bath'`, one notes row `'Lockbox 4417'`; `save_job(..., p_work_details => '   ', p_crew_notes => null)` → `work_details is null`, zero notes rows.
  - `the homeowner reads work details but never crew notes`: homeowner member reads the job's `work_details`; `select count(*) from job_crew_notes` as homeowner = 0.
  - `crew lead, crew and trade partner on the job read crew notes`: each reads exactly 1 row; a crew member taken off the job (`removed_at`) reads 0; a sub after their company's status is `removed` reads 0.
  - `only owner and office write`: crew calling `save_job` → `42501`; crew `insert into job_crew_notes` → `42501`; homeowner `update jobs set work_details` → `42501`.
  - `limits are counted in characters`: 4,000 × "é" accepted; 4,001 "a" refused (`23514`); crew notes 2,001 refused.
  - `win_lead copies the lead's description`: lead with `p_description => 'Kitchen remodel'` → job `work_details = 'Kitchen remodel'`, no notes row.
  - `audit records both`: after a `save_job` change, `audit_log` has a `jobs` entry whose `after` holds `work_details`, and a `job_crew_notes` entry keyed by `job_id`.
- [ ] **Step 2: Run** `npx vitest run tests/isolated/job-work-details.test.ts` (in the cloud workspace: `runuser -u <user> -- npx vitest run …`). Expected: FAIL (column/table/function missing).
- [ ] **Step 3: Write `0033_job_work_details.sql`:** add the column with check `work_details is null or char_length(btrim(work_details)) between 1 and 4000`; create the table with check `char_length(btrim(body)) between 1 and 2000`, `updated_at default now()`, `updated_by default auth.uid()`; enable RLS; `grant select on public.job_crew_notes to authenticated` only; `is_job_worker` = `is_job_member` with `m.job_role in ('crew_lead','crew','sub')`, security definer, `search_path = ''`; policy `job_crew_notes_select using ((select public.is_org_staff()) or public.is_job_worker(job_id))`; `drop function` the old `create_job(text,text,jsonb)` and `save_job(uuid,text,text,jsonb)` and create the new ones (same bodies plus: `work_details = nullif(btrim(p_work_details), '')`; notes: delete the row when `nullif(btrim(p_crew_notes), '')` is null, else upsert with `updated_at = now()`, `updated_by = auth.uid()`); revoke/grant execute as before; `create or replace function public.win_lead` from 0029 with `work_details` added to the jobs insert from the locked lead row; audit: `update audit_field_policy set columns = columns || array['work_details'] where table_name = 'jobs'`, insert the `job_crew_notes` policy row with `key_columns = array['job_id']`, and the `audit_capture` trigger.
- [ ] **Step 4: Run** the new test file, then `tests/isolated/audit-coverage.test.ts`, `row-rules-once-per-query.test.ts`, `win-lead.test.ts`, `deep-review-fixes.test.ts`. Expected: all PASS.
- [ ] **Step 5: Update `database.types.ts`** by hand: `jobs` Row/Insert/Update gain `work_details: string | null`; add `job_crew_notes` Tables entry; `create_job`/`save_job` Args gain `p_work_details?: string`, `p_crew_notes?: string`; add `is_job_worker`. Run `npm run typecheck` → exit 0.
- [ ] **Step 6: Stop for Chris** to run `npm run db:push:test`, `npm run db:types` (expect no diff) and commit.

### Task 2: Server — validation, saves with read-back, reads

**Files:**
- Modify: `app/lib/jobs.ts`, `app/lib/jobs.server.ts`, `app/lib/leads.server.ts` (only if the win read-back needs it; otherwise untouched)
- Create: `tests/unit/job-details.test.ts`

**Interfaces:**
- Consumes: Task 1 functions and types.
- Produces (`app/lib/jobs.ts`, client-safe): `WORK_DETAILS_MAX = 4000`, `CREW_NOTES_MAX = 2000`, `charCount(s: string): number`.
- Produces (`app/lib/jobs.server.ts`): `jobDetailsSchema` (Zod object `{ workDetails, crewNotes }`, each optional string, trimmed, blank → null, max by `charCount`, errors "Use 4,000 characters or fewer." / "Use 2,000 characters or fewer."); `type JobDetailsText = { workDetails: string | null; crewNotes: string | null }`; `createJob(ctx, input & JobDetailsText)`; `updateJob(ctx, jobId, input & JobDetailsText)`; `JobDetail` gains `workDetails: string | null; crewNotes: string | null`; `jobTexts(ctx: ServerCtx, jobIds: string[]): Promise<Map<string, JobDetailsText>>` (one query on `jobs` for `work_details`, one on `job_crew_notes`, run together; RLS decides what comes back); `workDetailsOf(ctx, jobId): Promise<string | null>` for the portal (never touches `job_crew_notes`).

- [ ] **Step 1: Write failing unit tests** in `tests/unit/job-details.test.ts`: `jobDetailsSchema` turns `"  \n "` into null for both; keeps inner line breaks; accepts 4,000 × "😀" (`charCount` 4,000, `length` 8,000); refuses 4,001 "a" with "Use 4,000 characters or fewer."; refuses crew notes of 2,001 with "Use 2,000 characters or fewer."; missing keys parse to null.
- [ ] **Step 2: Run** `npx vitest run tests/unit/job-details.test.ts` → FAIL.
- [ ] **Step 3: Implement** the constants, `charCount` (`[...s].length`), and the schema; pass `p_work_details`/`p_crew_notes` in `createJob` and `updateJob`; extend `updateJob`'s read-back to compare `work_details` and the notes row (`body` or absent) with what was sent, else `JobActionError("refused", "Nothing was saved. Try again.")`; load both in `getJobDetail` inside its existing `Promise.all`; add `jobTexts` and `workDetailsOf`.
- [ ] **Step 4: Run** the unit test, `npm run typecheck`, `npm run lint` → PASS / exit 0.
- [ ] **Step 5: Stop for Chris** to commit.

### Task 3: Office screens — New job and job panel

**Files:**
- Modify: `app/routes/office.projects.tsx`, `app/routes/office.jobs.$jobId.tsx`
- Create: `app/components/command/JobTextFields.tsx`
- Test: `tests/e2e/new-projects.spec.ts`, `tests/e2e/job-panel.spec.ts`

**Interfaces:**
- Consumes: `jobDetailsSchema`, `WORK_DETAILS_MAX`, `CREW_NOTES_MAX`, `createJob`, `updateJob`, `JobDetail.workDetails/crewNotes`.
- Produces: `JobTextFields({ workDetails, crewNotes }: { workDetails: string | null; crewNotes: string | null })` — two `SettingField` + `Textarea` (names `workDetails`, `crewNotes`, `maxLength` = the constants, rows 5 / 3) with the exact help copy from Global Constraints, and a count "3,650 of 4,000" (`charCount`, `aria-live="polite"`) shown once a box passes 90% of its limit.

- [ ] **Step 1: Write failing e2e tests:** `new-projects.spec.ts` — fill Work details "Gut and retile the hall bath" and Crew notes "Lockbox 4417", Create job, the job panel shows both. `job-panel.spec.ts` — clear Crew notes, save, panel shows "Not set yet" under Crew notes and "Job saved.".
- [ ] **Step 2: Run** `npx playwright test tests/e2e/new-projects.spec.ts tests/e2e/job-panel.spec.ts` → FAIL (Chris runs e2e; in the workspace, record "not run").
- [ ] **Step 3: Implement:** `JobTextFields` after Status and before `JobSiteFields` on both forms; both actions parse `jobDetailsSchema` from the same form data and pass the result; the job panel's saved-values view shows both, `whitespace-pre-line [overflow-wrap:anywhere]`, "Not set yet" when null.
- [ ] **Step 4: Run** `npm run typecheck && npm run lint && npm test && npm run build` → all exit 0.
- [ ] **Step 5: Stop for Chris** to run the two specs and commit.

### Task 4: Crew, trade partner and homeowner homes

**Files:**
- Create: `app/components/jobs/JobTextBlock.tsx`
- Modify: `app/routes/field._index.tsx`, `app/routes/sub._index.tsx`, `app/routes/portal._index.tsx`
- Test: `tests/e2e/field-today.spec.ts`, `tests/e2e/sub-home.spec.ts`, `tests/e2e/portal-home.spec.ts`

**Interfaces:**
- Consumes: `jobTexts`, `workDetailsOf`.
- Produces: `JobTextBlock({ label, text, foldLines = 4 }: { label: string; text: string; foldLines?: number })` — heading, text with line breaks kept and `[overflow-wrap:anywhere]`, clamped to `foldLines` with a "Show all" / "Show less" button (min-h-12, `aria-expanded`) only when the text overflows the clamp. Inherits colour from its card.

- [ ] **Step 1: Write failing e2e tests** (fixture job with both fields set through the admin client, removed in teardown): `field-today.spec.ts` — the crew card shows "Work details" and "Crew notes" text; `sub-home.spec.ts` — same, and "Your company is on this job." is gone for that job; `portal-home.spec.ts` — work details text visible, crew notes text absent from the page.
- [ ] **Step 2: Run** the three specs → FAIL (Chris runs).
- [ ] **Step 3: Implement:** field and sub loaders call `jobTexts(session, ids)` in their existing `Promise.all` after the jobs query (or chained once ids are known) and attach `{ workDetails, crewNotes }` per job; render a `JobTextBlock` for each non-null value under the status / crew lead line (field) and in place of the placeholder line (sub, which keeps "Your company is on this job." when both are null); portal loader adds `workDetails` for the picked job via `workDetailsOf` and renders a `Panel` titled "Work details" containing the text under the name and status, hidden when null.
- [ ] **Step 4: Run** `npm run typecheck && npm run lint && npm test && npm run build` → all exit 0.
- [ ] **Step 5: Stop for Chris** to run the three specs and commit.

### Task 5: Docs

**Files:**
- Modify: `CONTRACTOR-OS-BLUEPRINT.md`, `CLAUDE.md`, `docs/superpowers/specs/2026-12-13-job-work-details-design.md`

- [ ] **Step 1:** Blueprint: decision-history row dated 13 Dec 2026 (work details and crew notes, who reads what, new elements on the crew, trade partner and homeowner homes, approved by Chris); Phase 7 · Jobs bullet: "Work details and crew notes exist from 13 Dec 2026 (spec 2026-12-13)". Data model section: `jobs.work_details`, `job_crew_notes`.
- [ ] **Step 2:** `CLAUDE.md` standing rule: the two fields, who reads them, written only by `create_job`/`save_job`/`win_lead`, homeowner kept out in Postgres (`is_job_worker`), character counting. "Read first": next migration 0034.
- [ ] **Step 3:** Spec status line → "Approved by Chris, 13 Dec 2026; built per plan 2026-12-13-job-work-details".
- [ ] **Step 4: Stop for Chris** to commit.
