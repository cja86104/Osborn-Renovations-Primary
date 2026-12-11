# Phase 2 · Leads and CRM — design

Date: 10 Dec 2026 · Status: draft for Chris's approval · Blueprint: `CONTRACTOR-OS-BLUEPRINT.md` § Phase 2
Locked mockups (approved by Chris, 10 Dec 2026): design canvas "Phase 2 leads mockups"
(https://claude.ai/artifact/PJZFF9dwXnhnmoQzyMJZc7) — Phone home, New lead, Site visits, Leads board, Lead panel,
Win/Lose dialogs, Settings · Leads. PNG exports go to `docs/design/2026-12-10-phase-2-mockups/` before the build.

## 1. Intent

John Osborn gets his work by word of mouth and today keeps nothing but typed receipts. Every call that comes in
must become a lead with one owner and a next step, so none are lost on a sticky note, and a won lead must become
the job without retyping anything. John uses it from his phone in the truck; his office uses it at a desk.

## 2. Goals, non-goals, anti-goals

**Goals**
- Quick add by hand from a phone call in under a minute (name, phone, address, a line about the job, referred by,
  how they heard, next step).
- A board of open leads by stage, each with an owner, a next step and a due time; overdue shows in red.
- In-app reminders when a lead sits too long in a stage or its next step goes overdue (waits set in Settings).
- Site visits booked from the lead, shown as today and upcoming, with call and directions.
- Customers with several properties and several jobs; history follows the customer. Duplicate matching on add.
- Win makes exactly one job, however many times it is pressed, carrying customer, property, pin, photos and notes,
  and optionally queues a homeowner portal invitation. Lose requires a reason.
- Know where work comes from: source on every lead, "referred by" as a real customer, top referrers.

**Non-goals (later phases)**
- Public request form, its timeline/budget fields and spam protection: Phase 2B (custom website).
- Calendar views and drag scheduling: Phase 7. Estimates and real proposals: Phase 3 (the "Proposal sent" stage is
  set by hand here; Phase 3 sets it when a proposal is sent). SMS: not in this phase.
- Referral links (blueprint Phase 12 marketing) — only the `referred_by` customer is recorded now.

**Anti-goals**
- A lead or customer visible to crew, crew leads, subs or homeowners — at any layer.
- A second job from one lead (double tap, retry, two people pressing Win).
- Homeowner emails sent while the company has them switched off, or ever sent with a caller-chosen link.
- Placeholder, sample or "coming soon" content anywhere on the new screens.

## 3. Approaches considered (chosen: A)

- **A · The property holds the address (chosen, Chris 10 Dec 2026).** New `customers` and `properties` tables;
  the address and map pin move from `jobs` to `properties`; leads and jobs point to a property. One address, one
  pin, shared by every lead and job at that house. Costs a data move for existing jobs and edits to the Phase 1 job
  forms, map and panel.
- B · Leads copy the address; jobs keep their own columns. Least change, but the same house is stored many times,
  pins drift apart, and "history follows the customer" needs fuzzy matching later.
- C · Customers only, no properties. Breaks the blueprint's two-property homeowner rule.

## 4. Decisions made with Chris (10 Dec 2026)

1. Users: owner and office only (John on phone, office at desk). Nobody else can read leads or customers.
2. Quick add by hand is the main way in; the public form arrives with the custom website (2B).
3. Sources: Referral (with "Referred by" chosen from customers), Repeat customer, Yard sign or truck, Website,
   Other (with a short note). Fixed list.
4. Stall reminders in-app, with per-stage waits in Settings (defaults New 1 day, Contacted 3, Site visit 1 day after
   the visit, Estimating 5, Proposal sent 7).
5. Site visits: today and upcoming lists only; the calendar is Phase 7.
6. Homeowner messages (visit confirmation, day-before reminder, unanswered-proposal nudge) are built but switched
   off by default until the sending address is approved (option A).
7. Photos are uploaded straight to storage from the phone (not through the 4.5 MB function body limit).
8. Customers can have several properties; adding a lead matches existing customers and properties.
9. Win makes one job, idempotently, with an optional homeowner invitation.
10. Approach A above, including moving existing jobs' addresses and pins into properties.
11. The approved mockups are locked like the Phase 1 mockups.
12. A homeowner invite from Win is held while homeowner email is off and goes out when it is switched on.
13. Lead photos stay owner and office only after Win.

## 5. Data model (one migration, `0022_leads_crm.sql`, plus follow-ups only if review requires)

All new tables: RLS forced; read and write only when `is_org_staff()`; every table and column gets an audit decision
in the same migration (`audit_field_policy` or the reasoned list in `tests/isolated/audit-coverage.test.ts`);
`created_by` stamped by the database. Column-by-column UPDATE grants where users edit.

- **customers**: id, display_name (1–120), phone (normalized digits, optional), email (lower/trimmed, optional),
  notes (≤2000), created_at/by, updated_at. At least one of phone or email. Partial unique indexes are NOT used on
  phone/email (families share numbers); matching is advisory (§7.2).
- **properties**: id, customer_id (nullable: properties moved from Phase 1 jobs have no customer yet), address
  columns and pin columns exactly as on `jobs` today (`address_line1/2`, `city`, `region`, `postal_code`,
  `site_lat/lng`, `site_pin_source` with the same checks), `address_key` (normalized, for matching), notes (gate
  code etc., ≤1000).
- **Who reads a property (builder check, my call):** owner and office only. No crew, sub or homeowner screen shows
  a job's address today (only office routes read it), so moving it changes nothing for them. When a later phase
  shows the address to job members, it adds a security-definer read of that job's address and pin only — never the
  property's notes or its other jobs.
- **jobs**: add `property_id` (fk, nullable), `customer_id` (fk, nullable), `lead_id` (fk, nullable, **unique** —
  the conversion key). Existing address and pin are copied into one property per job that has any address or pin,
  `jobs.property_id` set, then the job address/pin columns are dropped. `delete_job`, `add_job_member`, the map
  loader, `JobSiteForm`, the job panel and `resolveJobPin` move to read and write the property. A job's `on_map`
  rule (ticked with no pin is refused) now checks the property's pin.
- **leads**: id, customer_id (required), property_id (required), description (1–300, "what's the job"),
  stage (`new`, `contacted`, `site_visit`, `estimating`, `proposal_sent`, `won`, `lost`), stage_entered_at,
  owner_id (an active owner or office profile), source (`referral`, `repeat_customer`, `yard_sign_truck`, `website`,
  `other`), referred_by_customer_id (required iff source = referral, ≠ customer_id), source_note (required iff
  other), next_step (1–160) and next_step_due (a date and time, required while open; null once won or lost), lost_reason
  (`price`, `went_elsewhere`, `timing`, `not_a_fit`, `no_response`, `other`) and lost_note (required iff lost; note
  required when reason = other), stall_reminded_at, overdue_reminded_at, created_at/by, updated_at.
  Stage changes go through `set_lead_stage` (records activity, resets `stage_entered_at` and the reminder marks);
  `won` only through `win_lead`; `lost` only through `lose_lead`. A won or lost lead is read-only except notes;
  a lost lead can be reopened to New by owner/office (activity recorded).
- **lead_activities**: id, lead_id, kind (`note`, `call`, `stage`, `visit`, `system`), body (≤2000), created_at/by.
  Notes and calls are inserted by users; stage/visit/system rows only by the functions. No update or delete.
- **site_visits**: id, lead_id, starts_at (UTC), duration_minutes (15–480, default 60), status (`scheduled`,
  `done`, `cancelled`), notes, created_at/by. At most one scheduled visit per lead (partial unique index). Booking
  moves a lead in New or Contacted to Site visit.
- **company_lead_settings** (single row, like `company_financial_settings`): wait days per open stage (integers
  1–60, defaults above), `homeowner_messages_enabled` (default false), `proposal_nudge_days` (default 7).
- **files**: add `lead_id` (fk, nullable) and a new audience value **`office`** (owner and office only).
  Lead photos are `audience = 'office'`, `lead_id` set, `job_id` null; on Win they also get `job_id` and stay
  `office` — crew on the job do not see them (Chris, 10 Dec 2026). (`staff` is not
  usable: in `can_read_file` (0010) a `staff` file with no job is readable by every crew lead and crew member.)
  `can_read_file`, the storage policies and the upload route's audience check learn `office`.

## 6. Database functions (security definer, owner/office only, `search_path = ''`)

- `create_lead(...)`: in one transaction creates or reuses the customer and property (ids passed when the person
  picked a match), the lead, a `system` activity, and notifies the other active owners and office
  (`lead_created`, `notify_org_staff`). Refuses a referral without a referrer, an owner who is not active owner/office.
- `set_lead_stage`, `set_lead_next_step`, `set_lead_owner` (new owner is notified, `lead_assigned`).
- `book_site_visit`, `update_site_visit` (reschedule, done, cancel; activity rows).
- `win_lead(p_lead, p_job_name, p_invite_email, p_invite_token)` — locks the lead `for update`; if
  `jobs.lead_id = p_lead` already exists returns that job id and does nothing else; otherwise creates the job
  (Pre-construction, property and customer set, on the map when the property has a pin), sets `job_id` on the
  lead's photos, marks the lead won, records activity, raises `job_created`, and when an invite email is given:
  with `homeowner_messages_enabled` on, calls the existing invitation path (`create_invitation_with_email`, role
  homeowner, this job) inside the same transaction; with it off, **holds** the request instead (Chris, 10 Dec 2026):
  `leads.invite_email` and `leads.invite_held_at` are set and no invitation row or email exists, so nothing can
  leave from an unapproved address and no expiry clock starts. When the switch is turned on, each held request is
  turned into a normal invitation (the server makes the token; a function creates the invitation and clears the
  hold, once per lead). The lead and job panels show "Homeowner invite held until email is on". A concurrent second call waits on the lock and returns the same job. Returns the job id.
- `lose_lead`, `reopen_lead`.
- **Lead owner leaves (my call):** when a staff role change or disable makes a lead owner no longer active owner or
  office, the same transaction (the existing reconciliation in role change / `set_user_status`) moves their open
  leads to the person making the change and notifies them (`lead_assigned`).
- **Memberships on Win (my call):** owner and office already see every job, so Win adds no staff `job_members`
  rows; the homeowner becomes a member when the invitation is redeemed. This is what "memberships" means in the
  phase acceptance for Phase 2.
- `raise_lead_reminders()` — idempotent sweep: for each open lead whose stage wait has passed (Site visit counts
  from the scheduled visit time) and `stall_reminded_at` is null, notify the owner (`lead_stalled`) and stamp it; for
  each open lead whose `next_step_due` has passed and `overdue_reminded_at` is null, notify (`lead_overdue`) and stamp
  it. Changing the stage or next step clears the matching stamp. Run by the existing 5-minute cron route
  (`api.cron.outbound` calls it before delivery) so no new cron is added.
- Homeowner messages: `book_site_visit` queues `visit_confirmation`, and the sweep queues `visit_reminder` (the day
  before, in the company timezone) and `proposal_nudge` (`proposal_nudge_days` after Proposal sent), **only when**
  `homeowner_messages_enabled` is true and the customer has an email. Payloads hold no links or sender details
  (CLAUDE.md invitation-email rule); new templates are added to the `outbound_operations.template` check and to
  `deliverDue`. Operation keys make each message queue at most once.

## 7. Screens (match the locked mockups)

### 7.1 Navigation
- Desktop rail: **Leads** tile (rail order unchanged: Job map, Schedule 7, Money 5, Crew 7, Leads, New projects,
  Suppliers 10, Trade partners) with a "New" tag while the person has unread lead notifications.
- Phone: bottom bar stays Home | New projects | More; Leads and Site visits go in the More sheet. The phone home
  gains the New lead button, "Next steps today" (overdue first, red) and the Leads count grid, as drawn.
- `tests/unit/role-nav.test.ts` keeps nav honest. Only owner/office see any of it.

### 7.2 New lead `/office/leads/new` (phone first)
Fields as drawn. While typing a name, phone or email, matching customers appear (phone/email exact match after
normalizing, then name contains); picking one fills the customer and offers that customer's properties. The address
is matched by `address_key`. A match on a property with no customer (moved from a Phase 1 job) is attached to this
customer; a match on another customer's property (a sold house) is shown, and saving creates a new property for
this customer with the same address and pin, so each customer's history stays their own (my call). A match otherwise the address is looked up for a pin
exactly as jobs do today (Census, `resolveJobPin` rules). "Referred by" searches customers. Owner defaults to the
person adding; next step and due are required. Save returns to the lead.

### 7.3 Leads board `/office/leads` (desktop) and list (phone)
Columns New → Contacted → Site visit → Estimating → Proposal sent → Won (this month). Cards: name, job line and
town, owner initials, next step (red badge when overdue). All / Mine. Strip below: this month's Won and Lost
(with top lost reason) and where leads came from, with top referrer. On phones the board is a list grouped by stage.
Lost leads are not a column; a "Lost" filter lists them with reasons.

### 7.4 Lead panel `/office/leads/:leadId`
Opens over the board (same pattern as the job panel). Stage strip, next step (Done → set next step; Book site
visit), customer (with other properties and jobs), property and pin, photos (+ Add photos), activity with a note /
log-a-call box, Win and Lose. A won lead links to its job.

### 7.5 Win and Lose dialogs
As drawn. Win shows what carries to the job, an editable job name (default "<last name> <description>" trimmed to
160), and "Invite <name> to the homeowner portal" (shown only when the customer has an email; ticked by default).
While homeowner messages are off, the note under it says the invite is held until email is on. Lose requires a
reason; a note is required for Other.

### 7.6 Site visits `/office/site-visits`
Today (company timezone) with time, customer, job line, address, Call (tel:) and Directions (maps link built from the
address), then Upcoming. The homeowner-message line reflects the setting: hidden when messages are on.

### 7.7 Settings · Leads `/office/settings/leads` (owner and office)
Waits per stage and the homeowner-messages switch, as drawn. Saves read rows back and check the count.

## 8. Photos: direct upload
A new resource route issues a signed upload URL for a pending `files` row (`audience = 'staff'`, `lead_id`, mime
jpeg/png/webp, ≤25 MB, sha256 and size declared up front); the browser uploads straight to the private bucket; a
ready step verifies the object's size and hash before marking it ready, as the existing upload route does. Phone
photos are resized in the browser to ≤2400 px before upload. The same path is then available for field photos.

## 9. Testing and acceptance
- Isolated (embedded Postgres): `win_lead` twice and concurrently → one job, one invitation; stage/next-step/reminder
  stamps; reminder sweep idempotent; constraints (referral needs referrer, lost needs reason, open needs next step);
  job address migration on a fixture; audit coverage.
- Integration (Osborn Testing): crew, crew lead, sub and homeowner identities cannot select or change customers,
  properties, leads, activities, visits, lead settings or lead photos (paired with owner/office controls);
  homeowner messages queue only when switched on.
- Unit: matching normalizers, job-name default, stage-wait math in the company timezone.
- E2E (iPhone WebKit + desktop Chromium, run by Chris when asked): quick add from a phone, board shows owner and
  next step, Win twice → one job on the map, Lose needs a reason.
- **Phase acceptance (blueprint):** a lead added appears with its owner and next action; reminders fire; two
  attempts to convert the same lead produce one job with its property, photos and memberships.

## 9a. Editing and removing (my calls)
- Editing a job's address edits its property. When that property has other leads or jobs, the form says how many
  and that they change too (it is the same house).
- No deleting or merging of customers or leads in Phase 2. A lead added by mistake is lost with reason Other and a
  note. Merging duplicate customers is listed for a later phase.
- Mockup PNGs are exported into `docs/design/2026-12-10-phase-2-mockups/` before planning.

## 10. Left to the builder
Exact component split, route module names beyond those above, query shapes, index choices beyond those named,
and copy for empty lists (which must say what to do, never "coming soon").
