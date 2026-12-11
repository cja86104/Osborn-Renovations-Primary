# Phase 2 · Leads and CRM Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every call becomes a lead with an owner and a next step; won leads become exactly one job carrying customer, property, pin, photos and notes.

**Architecture:** New Postgres tables (customers, properties, leads, lead_activities, site_visits, company_lead_settings) behind owner/office-only RLS, with every state change in security-definer functions. Job address and pin move from `jobs` to `properties`. Office screens under `/office/leads`, `/office/site-visits`, `/office/settings/leads`, matching the locked Phase 2 mockups.

**Tech Stack:** React Router v7 (framework mode), TypeScript strict, Tailwind, Supabase (Postgres RLS, Storage), Zod, Vitest (unit, isolated embedded Postgres, integration), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-phase-2-leads-crm-design.md` (approved by Chris 10 Dec 2026). Mockups: `docs/design/2026-12-10-phase-2-mockups/` (Task 0).

## Global Constraints

- Chris commits and pushes; never branch, commit or push. "Commit" steps below mean: stop, list the files, Chris commits.
- Chris runs every Supabase command (`npm run db:push:test`, `npm run db:types`) and every e2e run. Hand him exact commands in order.
- Production project `cggyplbjclillyggwuts` is never touched.
- No `@ts-ignore`, `as any`, `eslint-disable`, `ignoreBuildErrors`. No mock data, placeholders, "coming soon".
- Zod validates every action input, loader param and resource-route body. Zod never imported into `.client` modules.
- Migrations are new numbered files; never edit 0001–0021. Every new table/column gets an audit decision in the same migration (`audit_field_policy` or the reasoned list in `tests/isolated/audit-coverage.test.ts`).
- New columns users write get column-level `grant update`; `created_by` stamped by the database.
- Saves read rows back (`.select()`) and check the count.
- Money in integer cents; instants UTC; "today" and "the day before" in the company timezone (`company_settings.timezone`).
- Notification payloads hold paths, never URLs; queued emails never hold links or caller-chosen sender details.
- Every new item raises an in-app notification; changes with no signed-in person notify nobody.
- Screens match the locked mockups; cut corners (`panel-cut`) unchanged; brand colors via CSS variables only.
- Before hand-back: `npm run typecheck && npm run lint && npm test && npm run build` all exit 0.
- New enum values are added in their own migration (Postgres cannot use a value added in the same transaction).

## Review Focus

1. Two people press Win on the same lead within a second → one job, one invitation (or one hold), both screens land on it. Owned by Task 5 (`concurrent win_lead calls make one job`).
2. A Phase 1 job with an address but no pin, or a pin but no address line, survives the address move unchanged and still shows on the map. Task 2 (`moves partial job sites`).
3. A crew member asks storage directly for a lead photo by path, before and after Win → refused. Task 1 and Task 10 (`crew cannot read office photos by object path`).
4. The reminder sweep runs every 5 minutes for days → each lead gets one stall and one overdue reminder per stage/next step, never repeats. Task 6 (`sweep is idempotent across runs`).
5. A homeowner message is due while the switch is off, then the switch turns on → the old visit reminder is not sent late for a visit already past. Task 6 (`switching on does not send past reminders`).

---

### Task 0: Export the locked mockups

**Files:** Create `docs/design/2026-12-10-phase-2-mockups/` (artboard sources + README); modify `CLAUDE.md` (Design system section: list the folder as locked, 10 Dec 2026).

- [ ] **Step 1:** Screenshot each artboard of canvas https://claude.ai/artifact/PJZFF9dwXnhnmoQzyMJZc7 at its board size (phone 390×844, desktop 1440×900, dialogs 1040×640, settings 960×640) and save under the names above.
- [ ] **Step 2:** Add to CLAUDE.md after the 9 Dec additions: "**10 Dec 2026 additions:** `docs/design/2026-12-10-phase-2-mockups/` (Phase 2 leads) are locked references too; the desktop rail in them is abbreviated, the real rail keeps the locked order."
- [ ] **Step 3:** Commit (Chris).

### Task 1: `office` file audience (owner and office only)

**Files:**
- Create: `supabase/migrations/0022_office_file_audience.sql` (only `alter type public.file_audience add value 'office';`)
- Create: `supabase/migrations/0023_office_audience_rules.sql`
- Modify: `app/routes/api.files.upload.ts` (audience enum gains `"office"`)
- Test: `tests/isolated/office-audience.test.ts`

**Interfaces:** Produces audience value `'office'`: `can_read_file` returns false for every non-org role; `can_create_file` allows it only for `is_org_staff()`; `audience = 'office'` refused with any `job_id`-less `public-site` row (private bucket only).

- [ ] **Step 1: Write the failing tests** in `tests/isolated/office-audience.test.ts` (pattern: `tests/isolated/job-pin-source.test.ts`):
  - `office can read an office file` — as office, `select public.can_read_file(<id>)` → `true`.
  - `crew and crew lead cannot read an office file, with or without a job they belong to` → `false` for both, both cases.
  - `sub and homeowner cannot read an office file` → `false`.
  - `crew cannot create an office file` — insert into `files` as crew with audience `office` on their job → error code `42501`.
  - `office cannot put an office file in public-site` → check violation.
- [ ] **Step 2:** Run `npx vitest run tests/isolated/office-audience.test.ts` — Expected: FAIL (`invalid input value for enum`).
- [ ] **Step 3:** 0022 as above; 0023 `create or replace` `can_read_file` (copy the latest body from 0010 and add `when 'office' then return false;` — org staff already return true before the `case`), `can_create_file` (non-staff branch never lists `office`), and add constraint `files_office_private check (audience <> 'office' or bucket = 'private-files')`. Upload route: add `"office"` to the Zod enum.
- [ ] **Step 4:** Run the test — Expected: PASS. Run `npm test` — Expected: all pass (audit-coverage unchanged: no new column).
- [ ] **Step 5:** Commit (Chris). Chris: `npm run db:push:test`.

### Task 2: Customers and properties; job address moves to the property

**Files:**
- Create: `supabase/migrations/0024_customers_properties.sql`
- Test: `tests/isolated/customers-properties.test.ts`, `tests/isolated/audit-coverage.test.ts` (only if a column is listed with a reason)

**Interfaces:** Produces tables (spec §5):
- `customers(id, display_name, phone, email, notes, created_at, created_by, updated_at)`; check `phone is not null or email is not null`; `phone ~ '^[0-9]{10,15}$'`; `email = lower(btrim(email))`.
- `properties(id, customer_id null, address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source, address_key, notes, created_at, created_by, updated_at)` — address/pin columns and checks copied exactly from 0018 + 0021 (`properties_site_complete`, `properties_pin_source_valid`, `properties_pin_source_matches_pin`); index on `address_key`.
- `jobs.property_id`, `jobs.customer_id` (fks, null), `jobs.lead_id` (uuid, null, unique — fk added in Task 4).
- SQL `public.address_key(line1 text, city text, region text, postal_code text) returns text` — immutable, mirrors `addressKey` in `app/lib/job-site.ts` (lowercase, collapse whitespace, strip `.,#`, join with `|`).
- RLS: select/insert/update only `is_org_staff()`; no delete policy. Column grants for every user-editable column.

- [ ] **Step 1: Write the failing tests:**
  - `moves each job site into its own property` — start isolated DB at `0023`, insert jobs: full address+pin (`site_pin_source 'address'`), address only, pin only (hand), nothing; apply `0024` file; assert 3 properties with identical values, `jobs.property_id` set on those 3 and null on the empty one, and `jobs` has no `address_line1` column (`information_schema.columns`).
  - `moves partial job sites` (Review Focus 2) — covered by the address-only and pin-only rows above; assert each property's `site_lat` / `address_line1` exactly equal the job's old values.
  - `address_key matches the TypeScript addressKey` — for `('50 W. High St', 'Carlisle', 'PA', '17013')` SQL result equals the string asserted in `tests/unit/job-site.test.ts` for the same input.
  - `crew, sub and homeowner cannot select customers or properties` → zero rows / `42501` on insert.
  - `a customer needs a phone or an email` → check violation.
- [ ] **Step 2:** Run — Expected: FAIL.
- [ ] **Step 3:** Write 0024: create tables, insert properties from jobs where any address or pin column is non-null (carry `site_pin_source`, compute `address_key`), set `jobs.property_id`, drop job address/pin columns and their constraints, remove them from `audit_field_policy` for `jobs` and add `property_id, customer_id, lead_id`; add policies for `customers` and `properties`. `delete_job` (0018): `create or replace` so its "never had …" checks are unchanged (it does not read address columns — confirm by reading 0018/0019; if it does, update).
- [ ] **Step 4:** Run the isolated tests — Expected: PASS. `npm test` — Expected: all pass except `job-pin-source.test.ts`, which Step 5 fixes.
- [ ] **Step 5:** Update `tests/isolated/job-pin-source.test.ts` to assert the same rules on `properties` (rename describe to "property pin source"); rerun — PASS.
- [ ] **Step 6:** Commit (Chris). Chris: `npm run db:push:test`, then `npm run db:types`.

### Task 3: Job screens read and write the property

**Files:**
- Modify: `app/lib/jobs.server.ts` (`getJobPin`, `getJobDetail`, `updateJob`, `createJob`, `upcomingJobs`), `app/lib/job-site.server.ts` (`resolveJobPin` unchanged in rules; callers pass the property's stored pin), `app/routes/office._home.tsx` (map loader), `app/routes/office.projects.tsx`, `app/routes/office.jobs.$jobId.tsx`, `app/components/command/JobSiteForm.tsx`
- Create: `app/lib/properties.server.ts`
- Test: `tests/unit/job-site.test.ts`, `tests/integration/jobs.rls.test.ts`, e2e `new-projects.spec.ts`, `job-panel.spec.ts` (existing must still pass)

**Interfaces:**
- Produces `app/lib/properties.server.ts`:
  - `type PropertySite = JobSite & { site_pin_source: PinSource | null }`
  - `saveJobSite(ctx: ServerCtx, jobId: string, site: PropertySite): Promise<{ propertyId: string }>` — updates the job's property, or creates one and links it when the job has none; reads rows back, throws `JobActionError` on count ≠ 1.
  - `propertyShareCount(ctx: ServerCtx, propertyId: string, exceptJobId: string): Promise<number>` — other jobs + leads at that property.
- `JobDetail` gains `propertyId: string | null` and `sharedWith: number`.

- [ ] **Step 1: Write the failing tests:** integration `office updates a job's address through its property` (create job via `createJob`, `saveJobSite`, read `properties` row → new values; `jobs` row has `property_id`); `crew member cannot read the property of their own job` (zero rows). Unit: none new.
- [ ] **Step 2:** Run `npm run db:test -- jobs.rls` (Chris) — Expected: FAIL (`saveJobSite` missing).
- [ ] **Step 3:** Implement. Map loader selects `jobs` with `property:properties(site_lat, site_lng)`. Job panel form shows, when `sharedWith > 0`, the line: "This address is shared with {n} other job(s) or lead(s) at this house; they change too." Existing `?pin=` notices unchanged.
- [ ] **Step 4:** `npm run typecheck && npm run lint && npm test` — Expected: exit 0. Chris: `npm run db:test`, then `npx playwright test new-projects job-panel job-map` — Expected: pass.
- [ ] **Step 5:** Commit (Chris).

### Task 4: Leads, activities, site visits, lead settings, lead functions

**Files:**
- Create: `supabase/migrations/0025_leads.sql` (notification kinds are plain text, `^[a-z][a-z_]{1,48}$` — no enum change)
- Modify: `app/lib/notification-kinds.ts` (four kinds, roles owner/office; labels "When a lead is added", "When a lead is given to me", "When a lead sits too long", "When a lead's next step is overdue")
- Test: `tests/isolated/leads.test.ts`, `tests/unit/notification-kinds.test.ts` (if exists; else assert in `notification-prefs` test that settings list grows)

**Interfaces:** Produces (all security definer, `search_path = ''`, `42501` unless `is_org_staff()`):
- Tables per spec §5: `leads` (with `invite_email text null`, `invite_held_at timestamptz null` for Task 5), `lead_activities`, `site_visits` (partial unique `(lead_id) where status = 'scheduled'`), `company_lead_settings` (single row `id boolean primary key default true check (id)`; `wait_new 1, wait_contacted 3, wait_site_visit 1, wait_estimating 5, wait_proposal_sent 7` each `between 1 and 60`, `homeowner_messages_enabled false`, `proposal_nudge_days 7 between 1 and 60`; row inserted by the migration). `files.lead_id` fk; check `lead_id is null or audience = 'office'`. `jobs.lead_id` fk → `leads`.
- `create_lead(p_customer uuid, p_customer_name text, p_phone text, p_email text, p_property uuid, p_address jsonb, p_description text, p_source text, p_referred_by uuid, p_source_note text, p_owner uuid, p_next_step text, p_next_step_due timestamptz) returns uuid` — `p_address` keys: `address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source`. Rules: given `p_customer` reuse it, else create from name/phone/email; given `p_property` reuse it (attach `customer_id` when null; if it belongs to another customer create a copy for this customer), else create from `p_address`. Activity `system` "Lead added". `notify_org_staff('lead_created', …, '/office/leads/<id>', 'lead', id)` (the actor is excluded by `notify_org_staff`).
- `set_lead_stage(p_lead uuid, p_stage text)` — only open stages `new|contacted|site_visit|estimating|proposal_sent`; refuses on won/lost; resets `stage_entered_at = now()`, `stall_reminded_at = null`; activity `stage`.
- `set_lead_next_step(p_lead uuid, p_step text, p_due timestamptz)` — resets `overdue_reminded_at`; activity `system`.
- `set_lead_owner(p_lead uuid, p_owner uuid)` — owner must be active owner/office; notify new owner `lead_assigned` (not when they are the actor).
- `add_lead_note(p_lead uuid, p_kind text, p_body text)` — kind `note|call`.
- `book_site_visit(p_lead uuid, p_starts_at timestamptz, p_duration integer, p_notes text) returns uuid` — moves `new|contacted` → `site_visit`.
- `update_site_visit(p_visit uuid, p_starts_at timestamptz, p_status text, p_notes text)`.
- `lose_lead(p_lead uuid, p_reason text, p_note text)`; `reopen_lead(p_lead uuid, p_next_step text, p_next_step_due timestamptz)` → stage `new`, clears lost fields, sets the given next step; activity `stage`.
- `set_user_role` / `set_user_status`: `create or replace` from their latest bodies (0010) adding, when the person stops being active owner/office, `update leads set owner_id = auth.uid()` for their open leads + `lead_assigned` notification + activity `system`.

- [ ] **Step 1: Write the failing tests** (`tests/isolated/leads.test.ts`):
  - `office adds a lead with a new customer and property` → lead row stage `new`, owner set, one `system` activity, one `lead_created` notification for the other office person and none for the actor.
  - `a referral needs a referrer that is a different customer` → `23514` for null and for self.
  - `other needs a source note` → `23514`.
  - `an open lead needs a next step and due` → `23514`/`23502`.
  - `matching property with no customer is attached` → same property id, `customer_id` now set.
  - `another customer's property is copied, not taken` → new property id, original unchanged.
  - `stage change resets the stall mark and logs activity`.
  - `cannot set won or lost through set_lead_stage` → error.
  - `booking a visit moves Contacted to Site visit; a second scheduled visit is refused` → `23505`.
  - `lose needs a reason; Other needs a note`.
  - `disabling a lead owner hands their open leads to the person disabling` → owner changed, notification `lead_assigned`.
  - `crew, sub, homeowner see no leads, activities, visits or lead settings and cannot call any lead function` → 0 rows / `42501`.
  - Audit coverage test passes (all new tables/columns decided).
- [ ] **Step 2:** Run — Expected: FAIL.
- [ ] **Step 3:** Write 0025.
- [ ] **Step 4:** Run — Expected: PASS; `npm test` — all pass.
- [ ] **Step 5:** Commit (Chris). Chris: `npm run db:push:test`, `npm run db:types`.

### Task 5: Win, with held homeowner invites

**Files:** Create `supabase/migrations/0026_win_lead.sql`; Test `tests/isolated/win-lead.test.ts`.

**Interfaces:**
- `win_lead(p_lead uuid, p_job_name text, p_invite_email text, p_invite_token text) returns uuid` — spec §6. Locks the lead `for update`; existing `jobs.lead_id = p_lead` → return it. Else: job `pre_construction`, `property_id`, `customer_id`, `lead_id`; `files set job_id` where `lead_id = p_lead`; lead → `won`, `next_step`/`next_step_due` null; activity; `job_created` via `notify_org_staff`. Invite: when `p_invite_email` not null — settings on → `create_invitation_with_email(p_invite_email, customer.display_name, 'homeowner', p_invite_token, now() + interval '7 days', job)`; off → `invite_email`, `invite_held_at = now()`, token ignored.
- `release_held_invite(p_lead uuid, p_token text) returns uuid null` — only when settings on and `invite_held_at` not null; creates the invitation for the won job and clears the hold; second call returns null.
- `held_invites() returns table(lead_id uuid)` — open holds, for the settings save.

- [ ] **Step 1: Write the failing tests:**
  - `win makes one job with property, customer, photos and the lead link` (photo row `lead_id` set → `job_id` = new job, audience still `office`).
  - `winning again returns the same job and changes nothing` (job count 1, notifications count unchanged).
  - `concurrent win_lead calls make one job` (Review Focus 1) — two `connectAs` clients, `begin` on both, call in parallel (`Promise.all`), commit both → one job id returned twice.
  - `with messages off the invite is held, no invitation or outbound row exists`.
  - `with messages on the invite is created once` (one `invitations` row, one `outbound_operations` row).
  - `release_held_invite after switching on creates one invitation; a second release returns null`.
  - `a lost lead cannot be won` → error.
- [ ] **Step 2–4:** Run → FAIL; write 0026; run → PASS; `npm test` all pass.
- [ ] **Step 5:** Commit (Chris). Chris: `npm run db:push:test`, `npm run db:types`.

### Task 6: Reminder sweep and homeowner messages

**Files:**
- Create: `supabase/migrations/0027_lead_reminders.sql`
- Modify: `app/routes/api.cron.outbound.ts` (call `rpc('raise_lead_reminders')` before `deliverDue`; a sweep error is logged and returned in the summary, delivery still runs), `app/lib/outbound/queue.server.ts` (`renderQueuedEmail` handles three templates), `app/lib/email/templates.ts`
- Test: `tests/isolated/lead-reminders.test.ts`, `tests/unit/email-templates.test.ts`

**Interfaces:**
- `raise_lead_reminders(p_now timestamptz default now()) returns integer` — callable only by `service_role` (revoke from `authenticated`, `anon`). Stall: open lead with `stall_reminded_at is null` and `p_now >= stage_entered_at + wait days` (stage `site_visit`: the scheduled visit's `starts_at + wait_site_visit days`; no scheduled visit → no stall reminder) → `notify(owner, 'lead_stalled', '<name> has been in <Stage> for <n> days', …, '/office/leads/<id>', 'lead', id)`, stamp. Overdue: `next_step_due <= p_now and overdue_reminded_at is null` → `lead_overdue`, stamp. Homeowner (only when `homeowner_messages_enabled` and the customer has an email): `visit_reminder` for a scheduled visit whose start is tomorrow in the company timezone and still in the future (key `visit_reminder:<visit id>:<starts_at epoch>`); `proposal_nudge` for a lead in `proposal_sent` for ≥ `proposal_nudge_days` (key `proposal_nudge:<lead id>:<stage_entered_at epoch>`). Returns the number of reminders and messages raised.
- `book_site_visit` / `update_site_visit` (re)scheduling queue `visit_confirmation` when switched on (key `visit_confirmation:<visit id>:<starts_at epoch>`) — `create or replace` from Task 4.
- Templates added to `outbound_operations_template_check`: `visit_confirmation`, `visit_reminder`, `proposal_nudge`. Payloads: `{ companyName, customerName, startsAt, timezone, addressLine }` (visit) / `{ companyName, customerName, jobLine }` (nudge); no links.
- `renderVisitConfirmationEmail`, `renderVisitReminderEmail`, `renderProposalNudgeEmail(data): RenderedEmail` in `templates.ts`.

- [ ] **Step 1: Write the failing tests:**
  - `stall reminder fires once per stage after the wait` (`p_now` = entered + 3 days for Contacted → 1; run again → 0; change stage → fires again after its wait).
  - `sweep is idempotent across runs` (Review Focus 4) — ten runs at increasing `p_now` → exactly one stall and one overdue notification.
  - `site visit stall counts from the visit, not the stage change`.
  - `homeowner messages are not queued while switched off`.
  - `switching on does not send past reminders` (Review Focus 5) — visit yesterday, switch on, sweep → no `visit_reminder`.
  - `visit reminder uses the company timezone` — timezone `America/New_York`, visit 2026-12-12 08:00 local, sweep at 2026-12-11 23:30 local → queued; at 2026-12-10 → not.
  - `authenticated users cannot run the sweep` → `42501`.
  - Unit: each template renders the company name, the local time in the given zone, and contains no `http`.
- [ ] **Step 2–4:** FAIL → implement → PASS; `npm test`.
- [ ] **Step 5:** Commit (Chris). Chris: `npm run db:push:test`, `npm run db:types`.

### Task 7: Lead helpers and server module

**Files:** Create `app/lib/leads.ts` (pure), `app/lib/leads.server.ts`; Test `tests/unit/leads.test.ts`.

**Interfaces:**
- `leads.ts`: `LEAD_STAGES` (`new` "New", `contacted` "Contacted", `site_visit` "Site visit", `estimating` "Estimating", `proposal_sent` "Proposal sent"); `LEAD_SOURCES` (`referral` "Referral", `repeat_customer` "Repeat customer", `yard_sign_truck` "Yard sign or truck", `website` "Website", `other` "Other"); `LOST_REASONS` (`price` "Price", `went_elsewhere` "Went with someone else", `timing` "Timing", `not_a_fit` "Not a fit for us", `no_response` "No response", `other` "Other"); `normalizePhone(raw: string): string | null` (digits; 10 digits, or 11 starting with 1 → drop the 1; else null); `normalizeEmail(raw: string): string | null`; `defaultJobName(customerName: string, description: string): string` (last word of the name + " " + description, trimmed to 160); `isOverdue(due: string, now: Date): boolean`.
- `leads.server.ts`: Zod schemas `newLeadSchema`, `nextStepSchema`, `winSchema`, `loseSchema`, `visitSchema`, `leadSettingsSchema`; `LeadActionError` (maps `23514`/`23505`/`42501` to plain messages); `createLead(ctx, input): Promise<string>`, `listOpenLeads(ctx, { mine: boolean }): Promise<LeadCard[]>`, `getLead(ctx, id): Promise<LeadDetail | null>`, `matchCustomers(ctx, q: { name?: string; phone?: string; email?: string }): Promise<CustomerMatch[]>` (phone/email exact on normalized values first, then name `ilike`, max 8), `matchProperty(ctx, site: JobAddressColumns): Promise<PropertyMatch | null>` (by `address_key`), `winLead(ctx, id, input): Promise<string>` (makes the token with `createInvitationToken()` only when an email is given), `loseLead`, `setStage`, `setNextStep`, `addNote`, `bookVisit`, `updateVisit`, `siteVisits(ctx, now): Promise<{ today: Visit[]; upcoming: Visit[] }>` (company timezone), `leadSummary(ctx, now): Promise<{ won: number; lost: number; topLostReason: string | null; bySource: Record<string, number>; topReferrer: { name: string; count: number } | null }>` (this calendar month in the company timezone), `getLeadSettings`, `saveLeadSettings` (when the switch goes off→on, calls `release_held_invite` for each `held_invites()` row with a fresh token).
- `LeadCard = { id; name; description; town: string | null; stage; ownerInitials; nextStep; nextStepDue; overdue: boolean }`.

- [ ] **Step 1: Failing unit tests:** `normalizePhone('(717) 555-0148') → '7175550148'`, `'1-717-555-0148' → '7175550148'`, `'555-0148' → null`; `normalizeEmail(' Dana@Example.COM ') → 'dana@example.com'`; `defaultJobName('Dana Miller', 'Kitchen remodel') → 'Miller Kitchen remodel'`; 200-char description → length 160; schema tests: referral without `referredBy` fails, `other` without note fails, due missing fails.
- [ ] **Step 2–4:** FAIL → implement → PASS. Integration (Chris, `npm run db:test`): `tests/integration/leads.test.ts` — `createLead` + `winLead` twice through the server module → one job; `saveLeadSettings` switching on releases a held invite once.
- [ ] **Step 5:** Commit (Chris).

### Task 8: Direct-to-storage photo upload

**Files:** Create `app/routes/api.files.sign-upload.ts`, `app/routes/api.files.$id.ready.ts`, `app/lib/files/direct-upload.server.ts`, `app/lib/files/resize.client.ts`; Modify `app/routes.ts`; Test `tests/unit/direct-upload.test.ts`, `tests/integration/direct-upload.test.ts`.

**Interfaces:**
- `POST /api/files/sign-upload` body `{ leadId: uuid, mimeType: 'image/jpeg'|'image/png'|'image/webp', byteSize: 1..26214400, sha256: hex64, originalName?: string }` → `{ fileId, path, token }` (Supabase `createSignedUploadUrl` on `private-files`); inserts a `pending` `files` row `audience 'office'`, `lead_id`. Owner/office only (403 otherwise).
- `POST /api/files/:id/ready` → downloads object metadata/bytes server-side, checks size and sha256 match the row, builds the derivatives exactly as `uploadFile` does today (reuse `derivatives.server.ts`), marks `ready`; on mismatch removes object and row, 422.
- `resizeForUpload(file: File, maxEdge = 2400): Promise<Blob>` (canvas, JPEG 0.85, keeps PNG/WebP type only when under the edge).
- Lead panel "+ Add photos" uses these (Task 10).

- [ ] **Step 1: Failing tests:** unit — request schema rejects 25 MB + 1, bad sha, pdf. Integration — `office signs, uploads and readies a lead photo` (row `ready`, derivatives exist, audience `office`); `a wrong hash is refused and nothing is left`; `crew cannot sign an upload` → 403; `crew cannot read office photos by object path` (Review Focus 3: `storage.from('private-files').download(path)` as crew → error).
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit (Chris).

### Task 9: Navigation, phone home and New lead

**Files:** Modify `app/lib/auth/nav.ts` (owner/office: insert `{ label: "Leads", to: "/office/leads", icon: "leads" }` between Job map and New projects; `NavIconKey` gains `"leads"`, `"site-visits"`), `app/components/command/RailIcons.tsx`, `app/components/command/MoreSheet.tsx` (Leads, Site visits), `app/routes/office._index.tsx`/phone home section (New lead button, Next steps today, Leads counts), `app/routes.ts`; Create `app/routes/office.leads.new.tsx`, `app/components/leads/NewLeadForm.tsx`, `app/components/leads/CustomerMatchList.tsx`; Test `tests/unit/role-nav.test.ts`, e2e `tests/e2e/leads.spec.ts`.

**Interfaces:** Consumes Task 7 (`createLead`, `matchCustomers`, `matchProperty`), Task 3 `resolveJobPin` for the pin. Rail "New" tag on Leads while the person has unread `lead_*` notifications.

- [ ] **Step 1: Failing tests:** `role-nav`: owner/office nav is `["Job map","Leads","New projects","Trade partners"]`, every item has a route. E2E (iPhone): `quick add from a phone` — fill fields as the mockup (name, phone, address, job line, referred by choosing a customer created in `beforeAll`, Referral, next step tomorrow 10 AM), Save → lead page shows owner and next step; `phone home lists next steps today with overdue first`.
- [ ] **Step 2–4:** FAIL → build to `new-lead.png` and `phone-home.png` → PASS (`npm test`; Chris runs `npx playwright test leads`).
- [ ] **Step 5:** Commit (Chris).

### Task 10: Leads board, lead panel, Win and Lose

**Files:** Create `app/routes/office.leads.tsx` (layout + board), `app/routes/office.leads._index.tsx`, `app/routes/office.leads.$leadId.tsx`, `app/components/leads/{LeadsBoard,LeadCard,LeadPanel,StageStrip,ActivityList,LeadPhotos,WinDialog,LoseDialog}.tsx`; Modify `app/routes.ts`, `app/routes/office.jobs.$jobId.tsx` ("Homeowner invite held until email is on", link back to the lead); Test e2e `tests/e2e/leads.spec.ts`, integration `tests/integration/permission-proof.test.ts` (add rows).

**Interfaces:** Consumes Task 7 functions, Task 8 upload, Task 5 via `winLead`.

- [ ] **Step 1: Failing tests:**
  - E2E desktop: `board shows each lead's owner and next step, overdue in red`; `Mine shows only my leads`; `Win twice makes one job on the map` (click Win, confirm, go back, open lead → "Open job" link, job count for that name = 1); `Lose needs a reason`; phone: `board is a list grouped by stage`.
  - Permission proof: crew, crew lead, sub, homeowner (paired with office control) cannot select `customers`, `properties`, `leads`, `lead_activities`, `site_visits`, `company_lead_settings`, nor an `office` file before and after Win.
- [ ] **Step 2–4:** FAIL → build to `leads-board.png`, `lead-panel.png`, `win-lose.png` → PASS.
- [ ] **Step 5:** Commit (Chris).

### Task 11: Site visits and Settings · Leads

**Files:** Create `app/routes/office.site-visits.tsx`, `app/routes/office.settings.leads.tsx`, `app/components/leads/VisitCard.tsx`; Modify `app/routes.ts`, settings section strip; Test e2e `tests/e2e/leads.spec.ts`, `tests/e2e/settings.spec.ts`.

- [ ] **Step 1: Failing tests:** E2E: `site visits shows today then upcoming with call and directions links` (Call `href` starts `tel:`; Directions `href` is `https://www.google.com/maps/dir/?api=1&destination=` + the encoded address — one link for every device); `settings saves waits and restores them` (snapshot and restore per CLAUDE.md test rules); `the homeowner-message note shows only while the switch is off`.
- [ ] **Step 2–4:** FAIL → build to `site-visits.png`, `settings-leads.png` → PASS.
- [ ] **Step 5:** Commit (Chris).

### Task 12: Docs and hand-back

**Files:** Modify `CLAUDE.md` (Phase 2 rules: properties hold addresses; `office` audience; win idempotency; held invites; reminder sweep in the outbound cron; nav), `CONTRACTOR-OS-BLUEPRINT.md` (decision rows dated 10 Dec 2026 for spec §4 items 1–13), `.env.example` unchanged (no new secrets); Create `docs/superpowers/handoffs/<date>-phase-2-handoff.md`.

- [ ] **Step 1:** Write the docs.
- [ ] **Step 2:** `npm run typecheck && npm run lint && npm test && npm run build` → exit 0 (Chris). `npm run db:test` → pass. Full e2e when Chris chooses.
- [ ] **Step 3:** Commit (Chris).
