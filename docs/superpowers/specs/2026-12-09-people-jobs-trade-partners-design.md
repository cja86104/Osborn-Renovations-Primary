# People, job panel and trade partners · design (Phase 1, Task 11)

**Date:** 9 December 2026 · **Status:** for Chris's approval (decisions of 9 Dec included) · **Replaces:** the screen list in Task 11 of `docs/superpowers/plans/2026-12-07-phase-1-foundation.md`
**Mockups Chris approved (9 Dec):** https://claude.ai/artifact/J5A1EdipXXwpY4Rvh3GJ1n (layout B for the job panel; Trade partners and People as drawn)

## 1. Intent

Owner and office need to run the people side of the company from the Command Center: create jobs and put them on the map, see everything about a job in one place, put the right people on each job, invite people, and manage trade partner companies (including cutting one off and bringing it back).

Chris's direction (9 Dec):
- **Jobs live on the map.** Clicking a job's column on the 3D map opens a large information panel with everything about that job: address, status, who is on it, and, as later phases arrive, scope, schedule, what's coming, money, photos. Jobs are too important to sit inside a People screen.
- **Trade partners get their own rail tile, in Archive's place.** Archive moves somewhere else when Phase 12 builds it (it is rarely used). This changes the locked Command Center mockup; recorded here as Chris's decision.
- **People** (staff, homeowners, invitations) goes in the account menu, beside Settings.
- **Bring job locations forward from Phase 7 now** (option A, 9 Dec), so jobs appear on the map in Phase 1. Chris will create test jobs himself in Osborn Testing.

## 2. Goals, non-goals, anti-goals

**Goals**
- Jobs have an address and a map pin; each job shows as a column on the Command Center map and the flat map.
- Clicking a column (or a Recent Jobs row) opens the job panel (layout B).
- Owner and office can create a job, edit its name, status, address and pin, add and remove members, and invite someone straight onto the job.
- Trade partners screen: companies with trade, status, people and jobs; add company, invite a person, remove company, add back, mark "not on a project".
- People screen: staff (role, status), homeowners, open invitations (with revoke).
- The Phase 1 plan's Task 11 e2e cases pass, plus the new ones in §8.

**Non-goals (later phases add these as panel sections, never shown empty first)**
- Schedule and what's next (7), money (5), photos and daily log (8), selections (9), files and messages (6), scope and estimate (3–4), job type in the map callout (when job type exists).
- Address lookup (geocoding). The pin is placed by hand. **Superseded 10 Dec 2026:** pins come from the address; see `2026-12-10-job-address-pin-design.md`.
- Archive's new home (Phase 12).

**Anti-goals (a failure even if it works)**
- Any placeholder, "coming soon", disabled tile or empty section for later-phase data.
- Changing the cut corners or the locked look; the new screens use the existing Command Center parts (`Panel`, `StatusBadge`, `ShellFrame`, rail tiles, HUD type).
- Authorization only in the UI. Every rule below is enforced in Postgres.
- Hard-coded brand colors or Osborn data in code.

## 3. Approaches considered

**Where jobs live**
- *Jobs list page under People / account menu:* rejected by Chris: jobs are too important to bury.
- *Job panel opened from the map, locations in Phase 7 (option B):* jobs would only open from Recent Jobs until Phase 7. Rejected: Chris wants to click jobs on the map now.
- **Chosen: job panel opened from the map, with job address and pin brought into Phase 1 (option A).**

**Job panel layout** (mockup page)
- *A · side panel over the right of the map:* map stays visible.
- **Chosen: B · full panel** covering the Command Center below the title bar, two columns on desktop, full screen on a phone. Closes back to the map.

**Placing the pin**
- *Geocoding service:* costs money, adds a provider and a key. Not now.
- **Chosen: type the address, drop the pin on a flat map** (reuses the settings `MapPicker` pattern, opened at the company's map view).

## 4. What Chris decided (as decided)

- Job panel is layout B, an overlay over the Command Center.
- Trade partners tile replaces Archive on the rail; Trade partners screen as drawn in the mockup.
- People in the account menu; Staff / Homeowners / Invitations as drawn.
- Job locations now (option A).
- The map shows every job with a pin except Complete jobs (9 Dec). Warranty jobs stay on the map as short columns in their own distinctive color, so they stay out of the way. Complete jobs stay reachable from People, Trade partners and their own link.
- The map gets a filter (9 Dec): All · Active · Upcoming · Warranty, so the owner picks what the map shows.
- Rail (9 Dec): Plans comes off the rail; **New projects** goes on with its own new icon; Plans (Phase 7) becomes a section inside New projects. Trade partners takes Archive's place. Rail order: Job map 1, Schedule 7, Money 5, Crew 7, Leads 2, New projects 1, Suppliers 10, Trade partners 1.
- New projects (9 Dec): the New job button and the list of jobs not started yet (Pre-construction, Scheduled), each opening the job panel.
- Owner and office can delete a job (9 Dec), only while it is Pre-construction with nobody on it. The delete is recorded in the audit log. Production starts empty, so test jobs never reach it.

## 4a. Reference drawings

The approved mockups (job map with filter, layout B, New projects, Trade partners, People) are saved as PNGs in `docs/design/2026-12-09-task-11-mockups/` and become locked references beside the 8 Dec set. `command-center.png` is not redrawn: the rail change (Trade partners in Archive's place) is recorded in CLAUDE.md, the role-screens spec §5.1 and the blueprint's decision history.

## 5. Screens

### 5.1 Command Center map
- Each job with a pin, except Complete jobs, shows as a column with a callout (job name, status), as in the locked mockup; town labels and HQ stay as they are. Jobs without a pin don't appear on the map (they still show in Recent Jobs and Job Status).
- Clicking a column opens the job panel. Keyboard: columns are reachable in the job list the panel's switcher offers (§5.2), since 3D columns can't take focus.
- Column color follows the job's status tone (`jobStatusTone`), colors from `mapColors()`; status always also shown in words in the callout. Warranty gets its own tone (a teal, distinct from Complete's grey and every other status; product status color like the others) and a short column, about a third of the normal height; the Warranty badge and Job Status dot use the same tone.
- Map filter: a row of HUD chips on the map stage, top left: **All** (default; everything but Complete), **Active** (In progress, On hold, Punch list), **Upcoming** (Pre-construction, Scheduled), **Warranty**. Each chip shows its count. The choice is remembered on that device (browser storage, read safely; falls back to All). Same filter on the flat map.
- Flat map (no WebGL2): same jobs as pins with the same callouts, same click behaviour.

### 5.2 Job panel (layout B)
- Opens over the Command Center below the title bar, address `/office/jobs/:jobId` (so it can be linked from notifications and Recent Jobs, and the browser's back button closes it). The map stays loaded underneath.
- Header: job name in Playfair, status badge, address line, close (×).
- **Job details** section: status, address, location ("Pin on the map · Move pin"), created date. "Edit" opens a form (name, status, address, pin). "Delete job" (owner and office) appears only while the job is Pre-construction with nobody on it, behind a confirm dialog.
- **On this job** section: everyone with an active membership, grouped crew lead, crew, trade partners (company, then person), homeowners; each row with Remove. "Add person" picks from existing active people of the right roles, including people at a trade partner company marked "not on a project" (that status changes nothing, 0013 ruling); people at a removed company are not offered and the database refuses them; "Invite" opens the invite form with this job filled in.
- Later phases add their sections into this panel (§2 non-goals).
- Recent Jobs rows on the home get their chevron link to the panel (CLAUDE.md's "home job rows become links when the job page exists").
- "New job" lives on the New projects screen (§5.5). Creates the job (name, status, address, pin) and opens its panel.

### 5.3 Trade partners (rail tile, `/office/trade-partners`)
- Rail order: Job map, Schedule 7, Money 5, Crew 7, Leads 2, **New projects (Phase 1)**, Suppliers 10, **Trade partners (Phase 1)**. In Phase 1 Job map, New projects and Trade partners exist, so the rail shows those three. Phone: New projects and Trade partners in the More sheet.
- Filter: Active / Not on a project / Removed.
- Company card: name, trade, status badge, actions; its people (name, email, Disable / Enable); the jobs the company is on.
- Actions: Add company (name, trade); Invite person (opens invite form with role sub and this company); Remove (confirm dialog explaining that everyone at the company loses access at once and that Add back restores it); Add back; Mark not on a project / Mark active.

### 5.5 New projects (rail tile, `/office/projects`)
- New icon drawn in the rail's existing line-icon style (original artwork, not copied from another product).
- "New job" button: form with name, status (Pre-construction or Scheduled), address and map pin; saves, then opens the new job's panel.
- List of jobs not started yet (Pre-construction, Scheduled): name, status badge, address, created date; each opens the job panel.
- Phase 7 adds Plans (drawings and plan files across jobs) as a section here.

### 5.4 People (account menu, `/office/people`)
- Tabs: Staff, Homeowners, Invitations.
- Staff: name, role, status. Owner can change role and status. Office can change the status of everyone except owner and office accounts: crew leads and crew here, and homeowners and trade partners on their own lists (`set_user_status`, 0010; corrected 9 Dec after the final review). The screen offers only what the database permits and shows the database's refusal otherwise.
- Homeowners: name, email, their jobs (links to the job panel), status.
- Invitations: open invitations with person, role, job, sub company, sent and expiry; Revoke. Revoked and accepted ones are not listed (Claude's call, §9).
- "Invite someone": email, name, role (options from `canInvite`), job (required for sub and homeowner), sub company (required for sub).

## 6. Data (migration 0018)

- `jobs` gains `address_line1`, `address_line2`, `city`, `region`, `postal_code` (all optional text with length checks), `site_lat numeric(8,6)`, `site_lng numeric(9,6)` with a both-or-neither check. UPDATE granted on the new columns (column-by-column grants, see CLAUDE.md). Audit: all new columns captured (`audit_field_policy`).
- Notifications (standing rule "every new item raises an in-app notification"): new kinds `job_created` and `trade_partner_added`, sent to active owner and office except the person who did it; added to `NOTIFICATION_KINDS` and the notification settings screen. Removing / adding back a company notifies owner and office too (`trade_partner_removed`, `trade_partner_restored`) (Claude's call, §9).
- `delete_job(p_job)` security-definer function: owner or office only; refuses unless the job is `pre_construction` with no active or past memberships and no files or invitations; captured by the audit triggers. (A job that ever had people on it has history and is not deletable.)
- Adding someone to a job already notifies them (`job_assigned`, existing). Taking someone off a job does not notify (Claude's call, §9).
- No new tables. Sub company status changes use the existing `sub_companies_update` policy; the removal rules from 0013 are unchanged.
- Who can see addresses: `jobs` select already limits rows to org staff and job members. Members see their own jobs' addresses, which crews need. Homeowners see their own address (Claude's call, §9).

## 7. Constraints

- All CLAUDE.md standing rules apply, especially: Zod on every action and loader param; success only after reading the changed rows back; authorization in Postgres; e2e tests clean up only their own rows and restore settings; no mock data in product code.
- Map: the panel's pin picker is a `.client` component rendered only in the browser; new lazy map packages (none expected) go in `optimizeDeps.include`.
- Nav test (`role-nav.test.ts`): Trade partners, People and the job panel route must exist before their nav items.

## 8. Tests

From the Phase 1 plan, kept: office's role menu has no owner or office option; inviting a sub without a sub company shows a field error; an invitation shows as Sent, then disappears from the open list after revoke; full invite path (owner invites a homeowner to a job, link read through `generateLink`, homeowner accepts and sees that job only); removing a crew member hides the job from them on reload.

New: a job created with a pin appears as a column and opens its panel; editing the address and pin saves and reads back; removing a trade partner company signs its person out on their next request and Add back restores their job; `job_created` reaches the other org staff member; isolated test: crew cannot update a job's address; audit coverage includes the new columns; a Complete job has no column on the map; a Warranty job shows a short column and the Warranty filter shows only it; office deletes an empty pre-construction job, and `delete_job` refuses a job that has ever had a member (isolated test, read as the app's roles).

## 9. Left to the builder (Claude's calls, for Chris to check)

- Panel address `/office/jobs/:jobId` rendered as an overlay route under the Command Center.
- Invitations tab lists open invitations only.
- Notification kinds for company removed and added back.
- Homeowners and subs on a job can read its address (needed in later portal phases; nothing in Phase 1 shows it to them).
- Map callout shows name and status; job type joins when job types exist.
- No notification when someone is taken off a job (they simply lose it on their next request).
- People at a "not on a project" company can be added to jobs; the status is not changed automatically.
