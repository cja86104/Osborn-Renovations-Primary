# Phase 3B · Proposals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (Chris, 15 Dec 2026: native execution only, no subagents). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Owner and office send a frozen estimate version to the homeowner as a branded proposal (portal page and PDF); the homeowner picks options and accepts, declines or asks a question; Win carries the accepted proposal, or one agreed in person.

**Architecture:** One migration (0038) built across Tasks 2–4: proposal tables frozen at send, an append-only acceptance record, proposal invitations on the existing invitation and sign-in path, and security-definer functions for every write and every homeowner read (homeowners never get a grant on estimate tables). Send is two-step in one server action: `prepare_proposal` writes a hidden frozen snapshot, the server renders the PDF from it with React-PDF and stores it, then `finish_proposal` makes it live (or `discard_proposal` removes it). Shared shaping in `app/lib/proposals.ts` feeds the page and the PDF, so both show the same content.

**Tech Stack:** Postgres (Supabase), React Router v7, TypeScript strict, Zod 4, Tailwind/shadcn (restyled), `@react-pdf/renderer` (new; version pinned by the lockfile), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-phase-3b-proposals-design.md` · **Mockups (locked):** `docs/design/2026-12-15-phase-3b-mockups/`

## Global Constraints

- Price views `option_totals` (label "One price per option") and `line_items` ("Every line with its price"). Homeowner output never contains `cost_cents`, `unit_cost_cents`, `markup_bps`, margin or overhead, at any depth.
- Lengths in characters (`char_length`, `charCount`), trimmed with `trim_whitespace()` / `.trim()` after CRLF→LF, no `maxLength`: payment schedule ≤ 1,000, timing ≤ 300, decline reason ≤ 1,000, question 1–2,000, typed name 1–120. Settings: `proposal_expiry_days` 1–180, default 30; `proposal_price_view` default `option_totals`.
- Expiry is a company date: a proposal can be accepted through the end of `expires_on` in the company timezone (`company_today()`).
- Statuses: `preparing` (never shown), `open`, `accepted`, `declined`, `replaced`, `withdrawn`; expired = `open` or `declined` with `expires_on < company_today()`. One `open`/`accepted`/`declined` proposal per estimate at a time; a newer send makes the previous one `replaced`.
- Money integer cents; totals recomputed in Postgres from `estimate_version_options.price_cents`, never trusted from the browser.
- Priced files: `files.audience = 'named_users'`, `document_kind = 'estimate'`; grant only to the redeemed recipient.
- Every write through a security-definer function (`set search_path = ''`, revoke from public/anon); row rules wrap no-argument helpers in a sub-select; optional args `default null`; every new table and column gets an audit decision; notification kinds link under `/office/leads/<id>`.
- Queued email payloads hold no URL; `deliverDue` builds `/proposal/<key>` from `PUBLIC_ORIGIN`.
- Migration `0038`. No branch, no commits: each task ends "Stop for Chris". Claude runs typecheck, lint, `npm test` and build; Chris runs `db:push:test`, `db:types`, `db:test` and Playwright, and commits.

## Review Focus

1. A homeowner opens the link while signed in as a different email: they see "Different account" with Sign out and continue, nothing is redeemed (Task 7 e2e `wrong account can't open a proposal`).
2. A homeowner accepts from a page loaded before John sent a newer version: refused with the Replaced state, office notified `proposal_stale_attempt` (Task 3 `accepting a replaced proposal is refused and tells the office`).
3. A double-tapped Accept: one acceptance; the second call returns the first (Task 3 `accept twice records once`).
4. The every-line view leaks no cost or markup anywhere in the function output (Task 1 `no cost keys at any depth`, Task 3 `homeowner read has no cost fields`).
5. Accepting on the expiry day in the company timezone works; the next company day it is refused (Task 3 `expires at the end of the company day`).

---

### Task 1: Proposal shaping (TypeScript)

**Files:** Create `app/lib/proposals.ts`, `tests/unit/proposals.test.ts`.

**Interfaces — Produces:**
`type PriceView = "option_totals" | "line_items"`; `PRICE_VIEW_LABELS: Record<PriceView, string>`;
`type ProposalView = { title; customerName; address: string | null; versionNumber; priceView; sections: ProposalSection[]; exclusions: string | null; notes: string | null; paymentSchedule: string | null; timing: string | null; warrantyTerms: string | null; paymentTerms: string | null; identifiers: { label: string; value: string }[]; sentAt: string; expiresOn: string; recommendedTotalCents; lowTotalCents; highTotalCents }`;
`type ProposalSection = { id; name; fixed: boolean; recommendedOptionId; options: { id; name; priceCents; includes: string[]; lines?: { description; qtyMilli; unit; kind: "item" | "allowance" | "credit"; priceCents; specialOrder: boolean }[] }[] }`;
`shapeProposalView(raw: unknown): ProposalView` (validates the JSON from `proposal_for_homeowner`, by hand, no Zod, so the page bundle stays small);
`pickedTotalCents(view: ProposalView, picks: Record<string, string>): number | null` (null while a choice section has no pick);
`defaultPicks(view): Record<string, string>` (each choice section's recommended option).

- [ ] **Step 1: Failing tests:** `pickedTotalCents` with the mockup numbers (Cabinets Better 1,195,000 + Countertops Better 468,000 + fixed 145,000 + 240,000) `=== 2048000`; Best/Best `=== 2755000`; missing a pick `=== null`; `shapeProposalView` rejects a payload with `cost_cents` at any depth (`no cost keys at any depth`); `option_totals` view has no `lines`; `line_items` keeps credit lines negative.
- [ ] **Step 2: Run** `npx vitest run tests/unit/proposals.test.ts` → FAIL.
- [ ] **Step 3: Implement** in `app/lib/proposals.ts`.
- [ ] **Step 4: Run** → PASS; `npm run typecheck && npm run lint` → exit 0. Stop for Chris.

### Task 2: Proposals, settings and sending (migration 0038, part 1)

**Files:** Create `supabase/migrations/0038_proposals.sql`, `tests/isolated/proposals-send.test.ts`; modify `tests/isolated/audit-coverage.test.ts` only for a table listed rather than audited.

**Interfaces — Produces:**
- `company_lead_settings.proposal_price_view text not null default 'option_totals'`, `proposal_expiry_days integer not null default 30 check (1–180)` (column update grants, as 0025).
- `proposals` per spec §7, plus `link_key text not null unique` (32 random bytes, base64url, made in Postgres; owner and office read it for Copy link: it is an address, the recipient still signs in by email link) and `status` incl. `preparing`; frozen-column trigger `refuse_proposal_change` (only `status`, `first_opened_at`, `revived_at`, `expires_on` on revive, `pdf_file_id` once while preparing may change).
- `invitations.proposal_id uuid references proposals on delete cascade`; check `invitations_job_required` replaced so a homeowner invitation needs `job_id` or `proposal_id`; `token_hash = encode(sha256(link_key))`.
- `prepare_proposal(p_version uuid, p_email text, p_price_view text, p_payment_schedule text default null, p_timing text default null, p_expires_on date default null) returns uuid` (snapshots settings terms and `show_on_documents` identifiers; refuses a version that isn't the estimate's latest, a lead that is won or lost, `p_expires_on < company_today()`; default expiry `company_today() + proposal_expiry_days`).
- `finish_proposal(p_proposal uuid, p_pdf_file uuid) returns text` (returns `link_key`; sets `open`, makes the previous open, accepted or declined proposal `replaced` (an acceptance is kept as history) and revokes its invitation, creates the proposal invitation, moves the lead to `proposal_sent`, queues template `proposal` while `homeowner_messages_enabled`, else marks it held: `email_held_at`).
- `discard_proposal(p_proposal uuid)` (only `preparing`, only its sender); cron `sweep_preparing_proposals()` removes `preparing` older than 1 hour and returns their file paths.
- `withdraw_proposal(p_proposal)`, `revive_proposal(p_proposal, p_expires_on date)` (expired only, date ≥ today), `send_proposal_email(p_proposal)` (queues or re-queues the email; refused while messages are off: "Homeowner emails are off.").
- `proposal_card(p_lead uuid) returns jsonb` (owner/office: latest proposal, status incl. expired, times, picks, total, events).

- [ ] **Step 1: Failing isolated tests:** `office sends a version and the lead moves to Proposal sent`; `a newer send replaces the open proposal and revokes its link`; `a newer send replaces an accepted proposal and keeps its acceptance`; `only the latest version can be sent`; `frozen columns can't change` (update of `price_view` → refused); `crew lead, crew, sub and homeowner call none` (`42501`); `email is held while homeowner messages are off`; `revive needs an expired proposal and a date from today`; `preparing proposals are invisible to proposal_card and swept after an hour`; `settings defaults are option_totals and 30 days`.
- [ ] **Step 2: Run** `runuser -u tester -- npx vitest run tests/isolated/proposals-send.test.ts` → FAIL.
- [ ] **Step 3: Write** part 1 of `0038_proposals.sql`.
- [ ] **Step 4: Run** it plus `audit-coverage.test.ts` and `row-rules-once-per-query.test.ts` → PASS. Stop for Chris.

### Task 3: The homeowner side in Postgres (migration 0038, part 2)

**Files:** Modify `supabase/migrations/0038_proposals.sql`; create `tests/isolated/proposals-homeowner.test.ts`.

**Interfaces — Produces:**
- `redeem_invitation` extended: a proposal invitation for the signed-in email adds `proposal_recipients(proposal_id, user_id)` and the PDF's `file_grants` row, makes a homeowner profile when the login has none, never a job membership; returns the proposal id.
- `proposal_for_homeowner(p_proposal uuid) returns jsonb` (recipients only; the JSON `shapeProposalView` reads; `lines` only for `line_items`; carries `status`, `expired`, `acceptance`, `newer_proposal_id` when replaced and still theirs).
- `my_proposals() returns table (id, title, version_number, status, expired boolean, expires_on, sent_at)`.
- `record_proposal_open(p_proposal)` (first time only: sets `first_opened_at`, notifies `proposal_opened`).
- `accept_proposal(p_proposal uuid, p_picks jsonb, p_total_cents bigint, p_typed_name text, p_ip text default null, p_user_agent text default null) returns jsonb` (locks the proposal; open and not expired; every choice section picked with one of its own options; `p_total_cents` equals the recomputed total; repeat returns the first acceptance; notifies `proposal_accepted`; queues an email to owner and office through `notify`).
- `decline_proposal(p_proposal, p_reason text default null)`, `ask_proposal_question(p_proposal, p_text text)`; notify `proposal_declined`, `proposal_question`. A refused action on a proposal that is no longer open adds a `stale_attempt` event and notifies `proposal_stale_attempt` (once per proposal per day).
- Notification kinds added to the kind check and to `app/lib/notification-kinds.ts` (owner and office).

- [ ] **Step 1: Failing isolated tests:** `redeeming as the recipient grants the proposal and its PDF, no job`; `another email can't redeem` (`42501`); `homeowner read has no cost fields` (deep key scan of both views); `a homeowner reads only their own proposals`; `accept twice records once`; `wrong total is refused`; `a missing pick is refused`; `an option from another section is refused`; `expires at the end of the company day`; `accepting a replaced proposal is refused and tells the office`; `withdrawn and declined can't be accepted; declined can still ask`; `first open notifies once`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Write** part 2. **Step 4: Run** → PASS. Stop for Chris.

### Task 4: Win, delete, email and reminders (migration 0038, part 3)

**Files:** Modify `supabase/migrations/0038_proposals.sql`, `app/lib/email/templates.ts`, `app/lib/outbound/queue.server.ts`; create `tests/isolated/proposals-win.test.ts`; modify `tests/unit/homeowner-emails.test.ts` and `tests/unit/outbound-render.test.ts`.

**Interfaces — Produces:**
- `win_lead(p_lead, p_job_name, p_invite_email default null, p_invite_token default null, p_in_person jsonb default null)`: an accepted proposal → link its version and acceptance to the job (`estimates.job_id`, `proposal_acceptances` stays); none accepted and `p_in_person = {"proposal": id, "picks": {...}}` → a `kind = 'in_person'` acceptance by the caller (sent, not withdrawn, expired allowed); no proposal ever sent → 3A behaviour; a proposal recipient becomes a job member at once (no invitation); the proposal PDF file gets `job_id`.
- `estimate_summary` data for the job panel includes the accepted proposal's picks and total.
- `delete_customer` removes proposals, acceptances, events, recipients, proposal invitations and returns the PDFs' storage paths with the photo paths.
- `homeowner_message_still_due` covers `proposal:<id>` keys (withdrawn, replaced, expired or not open → withdrawn from the queue); the proposal nudge is not queued once accepted or declined.
- `renderProposalEmail(data: { companyName; customerName; title; expiresOn; key: string }, publicOrigin): RenderedEmail` (link `${publicOrigin}/proposal/${key}`); `renderQueuedEmail` handles `proposal`; `HOMEOWNER_TEMPLATES` includes it.

- [ ] **Step 1: Failing tests:** `win carries the accepted proposal's picks`; `win in person records who and when`; `win with nothing sent works as before`; `the recipient joins the job without an invitation`; `deleting the customer removes the proposal and returns its PDF path`; `a withdrawn proposal's queued email is withdrawn`; `no nudge after accept or decline`; unit: the proposal email's link is built from `publicOrigin` and the payload carries no URL.
- [ ] **Step 2: Run** → FAIL. **Step 3: Write** part 3 and the template. **Step 4: Run** `npm test` → PASS. Stop for Chris: apply 0038 (`npm run db:push:test`, `npm run db:types`).

### Task 5: The PDF

**Files:** `package.json`/lockfile (`npm install @react-pdf/renderer`); create `app/lib/proposal-pdf.server.tsx`, `tests/unit/proposal-pdf.test.ts`.

**Interfaces — Produces:** `renderProposalPdf(view: ProposalView, brand: { companyName: string; logoPng: Uint8Array | null; primary: string; accent: string }): Promise<Uint8Array>`; `proposalPdfText(view): string[]` (the strings the PDF draws, in order, used by the test and the page check).

- [ ] **Step 1: Failing tests:** output starts with `%PDF-`; `proposalPdfText` for the mockup view contains each section name, each option price as `$11,950.00`, the recommended total, the range, payment schedule and timing, and no `Cost`/`Markup`; `line_items` view includes line descriptions; fonts load from the installed `@fontsource` files (Playfair Display, Hanken Grotesk, Chakra Petch; TTF/WOFF, not WOFF2).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** to the locked `Pdf.dc.html` (navy ink on cream; page 1 options table, later pages each option's includes or lines, then terms; footer "Page N of M"). **Step 4: Run** → PASS; `npm run build` → exit 0 (React-PDF stays server-only). Stop for Chris.

### Task 6: Proposals server module

**Files:** Create `app/lib/proposals.server.ts`, `tests/unit/proposals-server.test.ts`; modify `app/routes/api.cron.outbound.ts` (sweep).

**Interfaces — Produces:** `sendProposal(ctx, input: { versionId; email; priceView; paymentSchedule?; timing?; expiresOn? }): Promise<{ proposalId; linkKey }>` (prepare → load view → render → upload with `documentKind: "estimate"` → finish; any failure discards the proposal and the upload: `sendProposalWith(ports, input)`, unit-tested without Supabase like `addStaffWith`); `withdrawProposal`, `reviveProposal(ctx, id, expiresOn)`, `sendProposalEmail`, `proposalCardForLead(ctx, leadId)`; homeowner: `redeemProposalLink(ctx, key)`, `loadProposalForHomeowner(ctx, id)`, `myProposals(ctx)`, `acceptProposal(ctx, id, input, request)` (IP from `x-forwarded-for` first entry, user agent header), `declineProposal`, `askProposalQuestion`; Zod schemas `sendProposalSchema`, `acceptSchema`, `declineSchema`, `questionSchema`; `ProposalError` with messages mapped from Postgres codes.

- [ ] **Step 1: Failing tests:** `sendProposalWith` discards the proposal and the file when rendering fails, when upload fails and when finish fails; nothing is discarded after finish succeeds; schemas enforce the Global Constraints lengths.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS. Stop for Chris.

### Task 7: Homeowner screens

**Files:** Create `app/routes/proposal.$key.tsx`, `app/routes/portal.proposals.$proposalId.tsx`, `app/components/proposal/` (`ProposalSections.tsx`, `TotalBar.tsx`, `AcceptForm.tsx`, `ProposalStates.tsx`); modify `app/routes.ts`, `app/routes/portal._index.tsx` (Your proposals), `app/lib/auth/nav.ts` only if a nav item is added (none planned); create `tests/e2e/proposal-homeowner.spec.ts`.

Screens match `ProposalPhone`, `ProposalLines`, `Accept`, `States` and `ProposalDesktop`. `/proposal/:key` follows `invite.$token.tsx` (needs-sign-in, wrong-account, ready → redeem → redirect to `/portal/proposals/<id>`). The page records the first open, keeps picks in the URL-free component state, starts from `defaultPicks`, and Download PDF uses the existing file URL route.

- [ ] **Step 1: Failing e2e** (iPhone WebKit and desktop Chromium): `homeowner opens, picks and accepts` (total `$20,480.00` → after Best/Best `$27,550.00`); `every-line view shows lines and no cost`; `decline with a reason`; `ask a question`; `expired proposal can't be accepted`; `wrong account can't open a proposal`; `portal home lists Your proposals for a homeowner with no job`.
- [ ] **Step 2: Implement.** **Step 3:** typecheck, lint, `npm test`, build → exit 0. Stop for Chris: `npx playwright test tests/e2e/proposal-homeowner.spec.ts`.

### Task 8: Office screens

**Files:** Create `app/components/proposal/SendProposalForm.tsx`, `ProposalCard.tsx`, `WinInPerson.tsx`; modify `app/routes/office.leads.$leadId.estimate.tsx` (Send to homeowner on a saved version), `app/routes/office.leads.$leadId.tsx` (Proposal card, Win), `app/routes/office.jobs.$jobId.tsx` (accepted proposal on the Estimate card), `app/routes/office.settings.leads.tsx` (two fields); create `tests/e2e/proposal-office.spec.ts`.

Screens match `Main` (phone sheet; the same form in a panel on desktop) and `Panels`. Copy link uses the Clipboard API with `${PUBLIC_ORIGIN}/proposal/<key>` and says "Link copied". Win opens `WinInPerson` only when the lead has a sent, unaccepted proposal.

- [ ] **Step 1: Failing e2e:** `send with each price view and copy the link`; `email held while messages are off, then Send email`; `withdraw and revive`; `win with the accepted proposal shows it on the job`; `win in person asks which version`; `settings save the default view and expiry days`.
- [ ] **Step 2: Implement.** **Step 3:** checks → exit 0. Stop for Chris: `npx playwright test tests/e2e/proposal-office.spec.ts`.

### Task 9: Permission proof, docs and sign-off

**Files:** Modify `tests/integration/permission-proof.test.ts`, `tests/integration/support/leads.ts` (`disposeLeads` removes proposals and their PDFs via `delete_customer`), `scripts/` clean-up only if `test:clean-leftovers` misses proposal files, `CLAUDE.md`, `CONTRACTOR-OS-BLUEPRINT.md`; create `docs/superpowers/handoffs/<sign-off date>-phase-3b-handoff.md`.

- [ ] **Step 1:** Permission proof: every Phase 1 identity against every 0038 table (0 rows unless recipient/owner/office) and function (`42501`); a homeowner who is not the recipient reads nothing and can't fetch the PDF.
- [ ] **Step 2:** Full whole-branch review by one fresh reviewer (Chris's call on running it), every finding fixed.
- [ ] **Step 3:** CLAUDE.md standing rule "Proposals (Phase 3B, 0038)"; blueprint status and acceptance; handoff with the go-live check (`PUBLIC_ORIGIN` and Supabase redirect URLs).
- [ ] **Step 4:** Chris: `npm run db:test`, full `npm run test:e2e` (shared portal and office layouts change), phone check on a Vercel preview of the blueprint acceptance: office builds a three-option kitchen estimate from assemblies, sends it, sees the homeowner open it and choose an option; Win carries that exact proposal.
