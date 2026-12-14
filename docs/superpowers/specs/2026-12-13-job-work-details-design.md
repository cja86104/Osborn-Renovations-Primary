# Job work details and crew notes — design

Date: 13 Dec 2026 · Approved approach: 2 (Chris, 13 Dec 2026) · Status: approved by Chris, 13 Dec 2026; built per plan `docs/superpowers/plans/2026-12-13-job-work-details.md` (migration 0033)

## Why

Testing the app, Chris found that a new job has nowhere to say what the homeowner wants done. The owner writes the
work details when the job is set up (never the money), and everyone who works on the job, plus the homeowner, needs
to read them: the crew so they know what they are doing when they arrive, trade partners for the same reason, the
homeowner so they see the same picture of the job. Separately, the people on site need notes the homeowner should
not read (lockbox code, the dog in the yard, "she's particular about dust").

## Goals

- **Work details**: a free-text description of the work on every job. Owner and office write and edit it; crew
  lead, crew, trade partners and the homeowner on the job read it.
- **Crew notes**: free-text site notes on every job. Owner and office write and edit them; crew lead, crew and trade
  partners on the job read them. The homeowner never can, enforced in Postgres.
- Both can be filled in on New job and edited on the job panel.
- Winning a lead fills the new job's work details from the lead's "What's the job", so nothing is retyped.
- Shown on the crew Today cards, the trade partner home cards and the homeowner portal home.

## Non-goals

- No prices, estimates or line items: the formal priced scope is Phase 3 (proposal) and stays there.
- No per-trade scope for subs (Phase 7 "subs see only their scope"). For now every trade partner on the job sees the
  whole work details and crew notes (Chris, 13 Dec 2026).
- No notification when either field is edited (they are not new items). Can be added later if Chris wants it.
- No rich text, attachments or photos in these fields (plain text, line breaks kept).

## Anti-goals

- The homeowner able to read crew notes by any route (screen, API, direct query) is a failure even if the screens
  look right.
- A job saved with its name or address but without the details the person typed (half-saved) is a failure.

## Who sees what

| | Owner / office | Crew lead / crew | Trade partners | Homeowner |
|---|---|---|---|---|
| Work details | write, read | read | read | read |
| Crew notes | write, read | read | read (Claude's call, Chris did not object) | none |

Trade partners and crew read only while they are an active member of the job; a removed trade partner company reads
nothing (existing `app_role()` rule).

## Approaches considered

1. **Both as columns on `jobs`.** Simplest, but `jobs_select` lets every job member read the whole row, so the
   homeowner could read crew notes through the API. Ruled out.
2. **Work details as a column on `jobs`; crew notes in their own table with their own row rule.** Work details have
   exactly the audience of the job row. Crew notes get a rule that leaves out the homeowner. `create_job`,
   `save_job` and `win_lead` write both in their one transaction. **Chosen (Chris, 13 Dec 2026).**
3. **Both in one notes table with a rule per kind.** Uniform, but adds a lookup to every job screen and separates
   work details from the job. Not chosen.

## Design

### Database (migration 0033)

- `jobs.work_details text`, null when empty; check: null or 1–4,000 characters after trimming. Stored trimmed;
  blank becomes null.
- New table `job_crew_notes`: `job_id uuid primary key references jobs on delete cascade`, `body text not null`
  (1–2,000 characters after trimming), `updated_at`, `updated_by` (set by the database). One row per job; no row
  means no notes. Clearing the notes deletes the row.
- Row rule on `job_crew_notes` (select): owner/office (`(select public.is_org_staff())`), or an active job member
  whose `job_role` is `crew_lead`, `crew` or `sub`. Needs a helper that answers per row, e.g.
  `is_job_worker(job_id)`, security definer, mirroring `is_job_member` but excluding `homeowner`. Follows the
  once-per-query rule for the no-argument helpers (0029/0032 pattern) so `row-rules-once-per-query.test.ts` passes.
- No direct write grants on `job_crew_notes`, and no column grant for `jobs.work_details`: both are written only by
  the security-definer functions below.
- `create_job(p_name, p_status, p_site, p_work_details default null, p_crew_notes default null)` and
  `save_job(p_job, p_name, p_status, p_site, p_work_details default null, p_crew_notes default null)`: set the
  column and insert/update/delete the notes row in the same transaction. Defaults `null` so generated types make
  them optional (standing rule). Since `save_job` is called with the whole form, an empty value clears the field.
  The old signatures are dropped and replaced (new migration; 0028/0029 are never edited).
- `win_lead`: the job is inserted with `work_details = lead.description`. Crew notes start empty.
- Audit: `jobs.work_details` added to `audit_field_policy` for `jobs`; `job_crew_notes` gets its policy row
  (`key_columns` = `job_id`) and the `audit.capture()` trigger. `audit-coverage.test.ts` must pass.
- `npm run db:types` after applying to Osborn Testing.

### Server (`app/lib/jobs.server.ts`, `leads.server.ts`)

- Zod: both fields optional strings, trimmed, max 4,000 / 2,000; blank → null. Same limits as Postgres.
- `createJob` / `saveJob` pass the two fields; the read-back check (standing rule) also compares `work_details`
  and the notes row against what was sent, and reports "Nothing was saved. Try again." on a mismatch.
- Reads: job panel loads both. Crew Today and trade partner home load `work_details` with the jobs query and the
  notes from `job_crew_notes` for those job ids in the same `Promise.all`. Homeowner portal loads `work_details`
  only and never queries `job_crew_notes`.

### Screens

- **New job** (New projects): two textareas after Status, before the address. Labels "Work details" and
  "Crew notes". Help text under work details: "What the homeowner wants done. No prices: crew, trade partners and
  the homeowner can read this." Under crew notes: "Lockbox, pets, access, anything the crew should know. Crew and
  trade partners can read this; the homeowner can't." Existing `Textarea`, character count near the limit.
- **Job panel**: the same two fields in the edit form, saved with name, status and address; shown read-only
  ("Not set yet" when empty) where the panel shows saved values.
- **Crew Today card** (daylight, navy card): under the status and crew lead line, "Work details" then "Crew notes",
  each shown in full with line breaks kept if short, otherwise the first few lines with a "Show all" toggle
  (48 px tap target, field design rules). Hidden when empty.
- **Trade partner home card**: replaces "Your company is on this job." (the placeholder comment there names this
  work) with work details and crew notes, same folding. When both are empty, the current line stays.
- **Homeowner portal home**: a "Work details" panel under the job name and status, hidden when empty. Never crew
  notes.
- Nothing installation-specific, no new colours; existing panels, `panel-cut` unchanged.

## Tests

- Isolated (throwaway Postgres): homeowner on the job reads `work_details` but zero `job_crew_notes` rows; crew,
  crew lead and sub on the job read both; a removed member and a sub at a removed company read neither; non-staff
  cannot write either; `create_job`/`save_job` set and clear both in one transaction; `win_lead` copies the lead's
  description; audit captures both; length limits refused in Postgres.
- Unit: Zod limits and blank → null.
- E2E (only the touched specs): New job with both fields shows them on the job panel; the homeowner portal shows
  work details and not crew notes; crew Today and trade partner home show both.

## Docs

- Blueprint decision-history row; Phase 7 Jobs bullet notes that work details and crew notes exist from 13 Dec.
- `CLAUDE.md` standing rule for the two fields and who reads them.
- Locked mockups get new elements on the crew, trade partner and homeowner homes: recorded as Chris's approved
  change in the decision history.

## Left to the builder

Exact fold length on the cards, textarea heights, where the read-only values sit in the job panel layout, and the
helper's name.
