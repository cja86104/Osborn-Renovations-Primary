# People, Job Panel and Trade Partners Implementation Plan (Phase 1 · Task 11)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Jobs get an address and map pin and show as filterable columns on the Command Center map; clicking one opens a full job panel; owner and office manage jobs (New projects), trade partner companies (Trade partners) and people and invitations (People).

**Architecture:** One migration (0018) adds job site columns, `delete_job`, a stricter `add_job_member`, and four notification triggers; everything is enforced in Postgres and proven in `tests/isolated` (throwaway Postgres, read as the app's roles). Pure helpers in `app/lib` (status tone, map filter, site schema) are unit-tested. Screens are React Router routes under `/office` built from the existing Command Center parts; the job panel is a child route rendered as an overlay over the home.

**Tech Stack:** React Router v7 (framework mode), TypeScript strict, Tailwind, Supabase (RLS, security-definer functions), Zod, MapLibre + react-three-map (3D), Leaflet (flat), Vitest, embedded-postgres, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-people-jobs-trade-partners-design.md` (approved 9 Dec 2026). Replaces Task 11 of `docs/superpowers/plans/2026-12-07-phase-1-foundation.md`.

## Global Constraints

- Everything in `CLAUDE.md` → Standing rules and Design system applies. In particular: never branch, commit or push (Chris commits); no `@ts-ignore`, `as any`, `eslint-disable`, `ignoreBuildErrors`; Zod on every action input, loader param and resource-route body; read changed rows back (`.select()`) and check the count before reporting success; authorization in Postgres; no mock data or placeholders in product code; never hard-code a brand hex; cut corners stay.
- Production `cggyplbjclillyggwuts` is never touched. Chris runs every Supabase command (`db:push:test`, `db:types`, `db:test`) and every e2e run.
- Next migration number: **0018**. Every new column gets an audit decision (`audit_field_policy` or a listed reason in `tests/isolated/audit-coverage.test.ts`). Columns users write get column-level `grant update`.
- Map: Complete jobs never appear. Warranty jobs: short column (one third of normal height), own teal tone. Filter chips **All** (default; all but Complete) · **Active** (`in_progress`, `on_hold`, `punch_list`) · **Upcoming** (`pre_construction`, `scheduled`) · **Warranty** (`warranty`), each with its count, remembered per device in browser storage with a safe fallback to All.
- Rail (owner, office), in order, only items whose screen exists: Job map `/office`, New projects `/office/projects`, Trade partners `/office/trade-partners`. Later: Schedule 7, Money 5, Crew 7, Leads 2 slot between Job map and New projects; Suppliers 10 between New projects and Trade partners. Plans (7) lives inside New projects. Archive (12) is off the rail.
- People is in the account menu for owner and office (`/office/people`).
- `delete_job`: owner or office; only `pre_construction`, never any membership row (active or removed), no files, no invitations.
- Workflow (handoff 8 Dec): edit in the device VM mirror `$HOME/work/osborn`, check there, `$HOME/work/sync.sh` to the repo; docs, ledger and CLAUDE.md edited in the repo (copy CLAUDE.md back to the mirror). Ledger: `.superpowers/sdd/2026-12-09-people-jobs-trade-partners/progress.md`. TDD always. One fresh reviewer at the end.
- Before hand-back: `npm run typecheck && npm run lint && npm test && npm run build` all exit 0.

## Review Focus

1. **A person from a removed company, or a disabled person, added to a job.** Expect the database to refuse (`add_job_member`), not only the picker to hide them. Pinned in Task 2.
2. **A job with no pin, or a half-filled pin.** Expect it to stay off the map without breaking it, and the database to refuse lat without lng. Pinned in Tasks 2 and 3.
3. **Two org staff changing the same job, or a job deleted while its panel is open.** Expect "This job no longer exists" (404 page in the panel) rather than a crash or silent success. Pinned in Task 5.
4. **Browser storage missing or holding an unknown filter value** (Safari private mode, an old value). Expect All. Pinned in Task 3.
5. **Office trying owner-only actions through a crafted form post** (changing a role, inviting office). Expect the database's refusal shown as a field error, nothing changed. Pinned in Task 8.

---

### Task 1: Workspace, decision records and reference drawings

**Files:**
- Create: `$HOME/work/osborn` (mirror), `$HOME/work/sync.sh`
- Create: `docs/design/2026-12-09-task-11-mockups/job-panel.png`, `trade-partners.png`, `people.png`
- Modify: `CLAUDE.md` (Design system: rail change and new references), `docs/superpowers/specs/2026-12-08-role-screens-redesign-design.md` §5.1 (rail rows), `CONTRACTOR-OS-BLUEPRINT.md` (visual-system row's rail list; decision history rows dated 9 Dec), `docs/superpowers/plans/2026-12-07-phase-1-foundation.md` (Task 11 points to this plan)

- [ ] **Step 1:** Rebuild the mirror: rsync the repo into `$HOME/work/osborn` with the 8 Dec handoff's exclusion list, `npm ci`, and write `sync.sh` (rsync mirror → repo with the same exclusions). Run `npm run typecheck && npm run lint && npm test && npm run build` in the mirror. Expected: all exit 0 (baseline; record counts in the ledger).
- [ ] **Step 2:** Update the mockup page (artifact `J5A1EdipXXwpY4Rvh3GJ1n`) so its rail reads Job map, Schedule, Money, Crew, Leads, New projects, Suppliers, Trade partners, drop layout A, and screenshot the three approved screens at 1440 px wide into the PNGs above.
- [ ] **Step 3:** Record the 9 Dec decisions (spec §4) in the four documents. CLAUDE.md's Design system lists the new reference folder and says `command-center.png`'s rail is superseded by the order in Global Constraints.
- [ ] **Step 4:** Ledger entry: baseline counts and the documents changed. **Checkpoint.**

### Task 2: Migration 0018 — job site, delete, membership guard, notifications

**Files:**
- Create: `supabase/migrations/0018_job_site_and_people.sql`
- Create: `tests/isolated/job-site-and-people.test.ts`
- Modify: `tests/isolated/audit-coverage.test.ts` (only if a column is deliberately unaudited — none expected), `app/lib/notification-kinds.ts`, mirror `app/lib/database.types.ts` (stand-in types until Chris runs `db:types`), `tests/integration/jobs.rls.test.ts`, `tests/integration/notifications.rls.test.ts`

**Interfaces:**
- Produces (SQL): `jobs.address_line1`, `address_line2`, `city`, `region` (each `text`, null or 1–120 trimmed chars), `postal_code` (null or 1–20), `site_lat numeric(8,6)` (−90..90), `site_lng numeric(9,6)` (−180..180), check `jobs_site_complete`: `(site_lat is null) = (site_lng is null)`; `grant update (address_line1, address_line2, city, region, postal_code, site_lat, site_lng) on public.jobs to authenticated`; the seven columns appended to `audit_field_policy.columns` for `jobs`.
- Produces: `public.delete_job(p_job uuid) returns void` (security definer, `search_path = ''`); errors: 42501 unless `app_role() in ('owner','office')`; P0002 job not found; 22023 with message `Only an empty pre-construction job can be deleted` otherwise. Granted to `authenticated`.
- Produces: `create or replace function public.add_job_member(p_job uuid, p_user uuid)` keeping 0002's behaviour and adding 22023 when the person's profile is not `active` or their sub company's status is `removed`.
- Produces: notification kinds `job_created` (after insert on `jobs`; link `/office/jobs/<id>`, entity `job`), `trade_partner_added` (after insert on `sub_companies`), `trade_partner_removed` and `trade_partner_restored` (after update of `status` into / out of `removed`; link `/office/trade-partners`, entity `sub_company`). Recipients: every active owner and office except `auth.uid()`. Titles: `New job: <name>`, `Trade partner added: <name>`, `Trade partner removed: <name>`, `Trade partner added back: <name>`.
- Produces (TS): `NOTIFICATION_KINDS` gains the four kinds with labels `When a job is created`, `When a trade partner is added`, `When a trade partner is removed`, `When a trade partner is added back`, roles `["owner", "office"]`.

- [ ] **Step 1: Write the failing isolated tests** (`startIsolatedDatabase()`, fixtures via `admin`, assertions via `connectAs` so they run as the app's roles):
  - `org staff set a job's address and pin` — office updates all seven columns; read back equals input.
  - `a pin needs both coordinates` — update with `site_lat` only rejects with 23514.
  - `crew cannot change a job's address` — crew member of the job updates `city`: 0 rows changed, value unchanged.
  - `delete_job removes an empty pre-construction job` — office deletes; row gone; `audit_log` has a delete entry for it.
  - `delete_job refuses a job that ever had a member` — add then remove a crew member; delete raises 22023; job still there.
  - `delete_job refuses a scheduled job` and `crew cannot delete a job` (42501).
  - `add_job_member refuses a disabled person` and `add_job_member refuses a person at a removed company` (22023).
  - `job_created notifies the other org staff, not the creator` — owner A creates; owner B and office have one `job_created` notification with link `/office/jobs/<id>`; owner A has none.
  - `trade partner added, removed and added back notify org staff` — three kinds, one each, to the other org staff member.
  - `notification kinds match the database` (unit, `tests/unit/notification-kinds.test.ts`): every kind raised by 0018 is in `NOTIFICATION_KINDS`.
- [ ] **Step 2:** Run `npx vitest run tests/isolated/job-site-and-people.test.ts` in the mirror. Expected: FAIL (columns and functions missing).
- [ ] **Step 3:** Write 0018 to the interfaces above; add the kinds to `notification-kinds.ts`; add stand-in types to the mirror's `database.types.ts`.
- [ ] **Step 4:** Run the file again, then `npm test`. Expected: PASS, and `audit-coverage` still passes.
- [ ] **Step 5:** Add integration cases Chris will run after `db:push:test`: `jobs.rls` "office sets a job's pin; a homeowner on the job reads the address"; `notifications.rls` "job_created email follows the email preference". Copy 0018 to the repo. Ledger: expected pre-push `db:test` failures (every new case, by name). **Checkpoint.**

### Task 3: Status tone, map filter and site helpers

**Files:**
- Modify: `app/lib/jobs.ts`, `app/components/command/StatusBadge.tsx`, `app/lib/map/style.ts` (`mapColors` gains `warranty`)
- Create: `app/lib/job-site.ts`, `app/lib/map/job-filter.ts`
- Test: `tests/unit/job-status.test.ts`, `tests/unit/job-filter.test.ts`, `tests/unit/job-site.test.ts`, `tests/unit/map-style.test.ts`

**Interfaces:**
- Produces: `JobStatusTone` gains `"warranty"`; `jobStatusTone("warranty") === "warranty"`; StatusBadge/StatusDot tone classes for it in teal (one fixed product color pair, badge text ≥ 4.5:1 on the dark surface).
- Produces: `type MapFilter = "all" | "active" | "upcoming" | "warranty"`; `MAP_FILTERS: readonly { key: MapFilter; label: string }[]` (labels `All`, `Active`, `Upcoming`, `Warranty`); `jobOnMap(status: string): boolean` (false only for `complete`); `jobMatchesFilter(status: string, filter: MapFilter): boolean`; `filterCounts(jobs: { status: string }[]): Record<MapFilter, number>`; `parseMapFilter(stored: string | null): MapFilter` (unknown → `"all"`); `columnScale(status: string): number` (`warranty` → `1/3`, else `1`); `readMapFilter(storage: Pick<Storage, "getItem"> | null): MapFilter` (catches throws → `"all"`); `MAP_FILTER_STORAGE_KEY = "osborn.map-filter"`.
- Produces: `jobSiteSchema` (Zod; the five address fields trimmed, empty → null, lengths as 0018; `lat`/`lng` numbers in range, both or neither), `type JobSite`, `formatJobAddress(site: JobSiteColumns): string | null` (`"214 Walnut St, Carlisle, PA 17013"`; null when every part is empty), `type MapJob = { id: string; name: string; status: string; lat: number; lng: number }`.

- [ ] **Step 1: Write failing tests:** `jobOnMap("complete") === false` and true for the other six; filter table for every status × filter; `filterCounts` on one job per status gives `{ all: 6, active: 3, upcoming: 2, warranty: 1 }`; `parseMapFilter("archive") === "all"`; `readMapFilter` with a storage whose `getItem` throws returns `"all"`; `columnScale("warranty") === 1/3`; `jobSiteSchema` rejects lat without lng and `lat: 91`, turns `"  "` into null; `formatJobAddress` cases above; `jobStatusTone("warranty") === "warranty"`; `mapColors(...)` has a `warranty` color distinct from `done`.
- [ ] **Step 2:** `npx vitest run tests/unit/job-filter.test.ts tests/unit/job-site.test.ts tests/unit/job-status.test.ts tests/unit/map-style.test.ts` → FAIL.
- [ ] **Step 3:** Implement. Zod stays out of client-only modules: `job-site.ts` exports the schema for server use; `formatJobAddress` and `MapJob` must not import zod (split into `job-site.ts` + `job-site.server.ts` if needed).
- [ ] **Step 4:** Same command → PASS. **Checkpoint.**

### Task 4: Job columns, callouts and filter on the map

**Files:**
- Modify: `app/routes/office._index.tsx` (loader adds `mapJobs: MapJob[]` from `jobs` with both coordinates set and status not `complete`; Recent Jobs rows become links with chevrons to `/office/jobs/<id>`), `app/components/command/map/JobMapStage.tsx`, `JobMap.client.tsx`, `FlatJobMap.client.tsx`, `flat-leaflet.ts`
- Create: `app/components/command/map/JobColumns.tsx` (3D columns in react-three-map), `app/components/command/map/MapFilterChips.tsx`, `app/components/command/map/JobCallout.tsx`
- Test: `tests/e2e/job-map.spec.ts`

**Interfaces:**
- Consumes: `MapJob`, `jobMatchesFilter`, `filterCounts`, `columnScale`, `readMapFilter`, `MAP_FILTER_STORAGE_KEY`, `mapColors().warranty` (Task 3).
- Produces: `JobMapStage` props `{ mapView; jobs: MapJob[] }` (replaces `activeJobCount`; the empty overlay shows when no job matches the current filter); `JobMap`/`FlatJobMap` take `jobs: MapJob[]` and `onSelectJob(id: string): void`; selecting navigates to `/office/jobs/<id>` (`useNavigate`, `preventScrollReset`). Each column carries `data-job-id`; each callout is a button labelled `<name>, <status label>`; the chip row is a `role="radiogroup"` labelled "Show jobs".

- [ ] **Step 1: Write failing e2e tests** (fixtures through `adminClient`, cleanup of their own rows):
  - `a job with a pin shows its callout and opens its panel` — callout button "Pin Test Kitchen, In progress" visible; click → URL `/office/jobs/<id>` and heading "Pin Test Kitchen".
  - `a complete job is not on the map` — no callout for it.
  - `the warranty filter shows only warranty jobs and is remembered` — choose Warranty: only the warranty callout; reload: Warranty still checked.
  - `a recent job row opens its panel`.
- [ ] **Step 2:** `npx playwright test tests/e2e/job-map.spec.ts` (Chris) → FAIL.
- [ ] **Step 3:** Implement. Column height × `columnScale`; color from the status tone via `mapColors()`; flat map draws pins with the same callouts. Filter state lives in `JobMapStage`, read after hydration only.
- [ ] **Step 4:** Same command → PASS (Chris). **Checkpoint.**

### Task 5: Job panel (layout B) with edit, members and delete

**Files:**
- Modify: `app/routes.ts` (`route("jobs/:jobId", "routes/office.jobs.$jobId.tsx")` as a child of `office._index`'s layout so the home stays mounted underneath — make `office._index` a layout with `<Outlet />` or add a pathless home layout; pick the one that keeps `/office` unchanged and record it in the ledger)
- Create: `app/routes/office.jobs.$jobId.tsx`, `app/lib/jobs.server.ts`, `app/components/command/JobPanel.tsx`, `app/components/command/JobSiteForm.tsx`, `app/components/settings/MapPicker.client.tsx` reuse (pin mode: `{ marker: true }`)
- Test: `tests/e2e/job-panel.spec.ts`

**Interfaces:**
- Consumes: `jobSiteSchema`, `formatJobAddress`, `StatusBadge`, `delete_job`, `add_job_member`, `remove_job_member`. (The panel's Invite button arrives in Task 8 with `InviteForm`.)
- Produces (`jobs.server.ts`): `getJobDetail(ctx: ServerCtx, jobId: string): Promise<JobDetail | null>`; `type JobDetail = { id; name; status; createdAt; site: JobSite; members: JobMemberRow[] }`; `type JobMemberRow = { userId; displayName; jobRole: JobRole; subCompanyName: string | null; contact: string | null }`; `updateJob(ctx, jobId, input: { name: string; status: string } & JobSite): Promise<void>` (reads back 1 row or throws `JobNotFound`); `deleteJob(ctx, jobId): Promise<void>`; `addMember(ctx, jobId, userId): Promise<void>`; `removeMember(ctx, jobId, userId): Promise<void>`; `memberCandidates(ctx, jobId): Promise<{ userId; displayName; role: AppRole; companyName: string | null }[]>` (active profiles of job roles not already on the job; removed companies excluded).
- Route: loader params Zod (`jobId` uuid); 404 via `throw data(null, { status: 404 })` with the copy "This job no longer exists."; action intents `update`, `add-member`, `remove-member`, `delete` (discriminated Zod union); delete redirects to `/office`.

- [ ] **Step 1: Write failing e2e tests:** `the panel shows the job's details and people`; `editing the address and pin saves and reads back`; `removing a crew member hides the job from them on reload` (from the Phase 1 plan); `a person at a removed company is not offered`; `office deletes an empty pre-construction job`; `Delete is not offered once someone has been on the job`; `a deleted job's address shows "This job no longer exists."`; `Escape and × close the panel back to the map`.
- [ ] **Step 2:** `npx playwright test tests/e2e/job-panel.spec.ts` (Chris) → FAIL.
- [ ] **Step 3:** Implement to the layout-B mockup: full overlay below the title bar inside the Command Center frame, two columns from `lg`, full screen on phones, sections are `Panel`s (cut corners), focus moves to the heading on open and back to the triggering element on close.
- [ ] **Step 4:** Same command → PASS (Chris). **Checkpoint.**

### Task 6: New projects screen and rail tile

**Files:**
- Modify: `app/routes.ts`, `app/lib/auth/nav.ts` (`NavIconKey` gains `"projects"` and `"trade-partners"`), `app/components/command/RailIcons.tsx` (new original line icons for both), `app/components/command/MoreSheet.tsx` (phone: both tiles in More), `tests/unit/role-nav.test.ts`
- Create: `app/routes/office.projects.tsx`
- Test: `tests/e2e/new-projects.spec.ts`

**Interfaces:**
- Consumes: `JobSiteForm`, `jobSiteSchema` (Task 5, 3).
- Produces: `createJob(ctx, input: { name: string; status: "pre_construction" | "scheduled" } & JobSite): Promise<{ id: string }>` in `jobs.server.ts`; `upcomingJobs(ctx): Promise<{ id; name; status; address: string | null; createdAt }[]>`. Rail for owner and office: `[Job map /office, New projects /office/projects, Trade partners /office/trade-partners]`.

- [ ] **Step 1: Write failing tests:** unit `role-nav` — owner and office rail labels equal `["Job map", "New projects", "Trade partners"]`, every path declared; e2e `creating a job opens its panel and lists it under New projects`, `a job without a pin is created and stays off the map`, `the new job notifies the other org staff member` (notification visible to a second owner).
- [ ] **Step 2:** Run unit (mirror) and e2e (Chris) → FAIL.
- [ ] **Step 3:** Implement; New job form status options only Pre-construction and Scheduled; success redirects to `/office/jobs/<id>`.
- [ ] **Step 4:** → PASS. **Checkpoint.**

### Task 7: Trade partners screen

**Files:**
- Create: `app/routes/office.trade-partners.tsx`, `app/lib/trade-partners.server.ts`
- Modify: `app/routes.ts`
- Test: `tests/e2e/trade-partners.spec.ts`

**Interfaces:**
- Produces: `type TradePartnerStatus = "active" | "inactive" | "removed"`; `listTradePartners(ctx, status: TradePartnerStatus): Promise<TradePartner[]>`; `type TradePartner = { id; name; trade: string | null; status; people: { userId; displayName; email: string | null; userStatus: "active" | "disabled" }[]; jobs: { id; name }[] }`; `addTradePartner(ctx, { name, trade })`; `setTradePartnerStatus(ctx, id, status)` (reads back, 409 copy "Nothing was saved. Try again." on 0 rows). Filter param `?show=active|inactive|removed` (Zod, default active). (The company card's Invite person button arrives in Task 8 with `InviteForm`.)

- [ ] **Step 1: Write failing e2e tests:** `adding a company lists it under Active`; `removing a company signs its person out on their next request and Add back restores their job` (sub signs in by email link via `signIn`); `Mark not on a project moves it to that filter and its person keeps access`; `office can remove and add back`.
- [ ] **Step 2:** Chris runs → FAIL. **Step 3:** Implement to the mockup; Remove behind a dialog with the copy "Everyone at <name> loses access right away. Add back restores their jobs." **Step 4:** → PASS. **Checkpoint.**

### Task 8: People screen, invite form and invitations

**Files:**
- Create: `app/routes/office.people.tsx`, `app/lib/people.server.ts`, `app/components/command/InviteForm.tsx`
- Modify: `app/routes.ts`, `app/lib/auth/nav.ts` (`menuItemsFor` adds `People` for owner and office before Account), `tests/unit/role-nav.test.ts`, `app/components/command/JobPanel.tsx` (Invite button, preset job), `app/routes/office.trade-partners.tsx` (Invite person, preset role sub and company)
- Test: `tests/e2e/people.spec.ts`

**Interfaces:**
- Consumes: `inviteUser`, `canInvite`, `roleLabel`, `revoke_invitation`, `set_user_role`, `set_user_status`.
- Produces: `listStaff(ctx)`, `listHomeowners(ctx)` (with their jobs), `listOpenInvitations(ctx)` (unredeemed, unrevoked, unexpired); `inviteSchema` (Zod: email lowercased, displayName 1–120, role ∈ `APP_ROLES`, jobId uuid required for sub and homeowner, subCompanyId uuid required for sub — field errors keyed by field); `InviteForm` props `{ inviterRole: AppRole; jobs: { id; name }[]; companies: { id; name }[]; preset?: { jobId?: string; subCompanyId?: string; role?: AppRole } }`. Tabs by `?tab=staff|homeowners|invitations` (Zod, default staff). Database refusals (42501, 22023) shown as field errors, nothing changed.

- [ ] **Step 1: Write failing tests** (from the Phase 1 plan, plus Review Focus 5): unit `menuItemsFor("office")` includes People, `menuItemsFor("crew")` does not; e2e `office's role menu has no owner or office option`; `inviting a sub without a sub company shows a field error`; `an invitation shows in the list, then is gone after revoke`; `full invite path: owner invites a homeowner to a job; the homeowner accepts through the generateLink link and sees that job only`; `office posting role=office directly gets an error and no invitation exists`; `owner disables a crew member and they are signed out on their next request`; `Invite from the job panel presets the job`; `Invite person on a company card presets role and company`.
- [ ] **Step 2:** → FAIL. **Step 3:** Implement to the mockup. **Step 4:** → PASS. **Checkpoint.**

### Task 9: Sign-off pass, review and hand-back

**Files:**
- Modify: `tests/e2e/visual-signoff.spec.ts` (adds job panel, New projects, Trade partners, People screenshots), `CLAUDE.md` (routes, rail, `delete_job`, notification kinds), new handoff `docs/superpowers/handoffs/2026-12-1x-people-jobs-handoff.md`

- [ ] **Step 1:** Add the four `@signoff` screenshots; Chris runs `npx playwright test --grep @signoff` and compares with `docs/design/2026-12-09-task-11-mockups/`; every difference he lists is fixed.
- [ ] **Step 2:** Full checks in the mirror: `npm run typecheck && npm run lint && npm test && npm run build` → all 0; sync.
- [ ] **Step 3:** Stage a review package (`git diff` + new files) in the ledger folder; one fresh reviewer; every finding fixed (receiving-code-review), checks re-run.
- [ ] **Step 4:** Give Chris the exact command order: `npm run db:push:test` → `npm run db:types` → `npm run db:test` → `npm run test:e2e`, with the expected pre-push failures listed. Write the handoff; update CLAUDE.md and copy it to the mirror. **Checkpoint:** Chris reviews and commits. Then Phase 1 Tasks 12–13.
