# Phase 4 · Contracts and e-sign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (execution method to be confirmed by Chris; 3B ran native, no subagents). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every new job has a customer and a homeowner sign-in; a job won from a lead gets a fixed-price contract, prepared from the accepted proposal with a payment schedule that adds up to the price, signed in the portal by one to four homeowners (initials, typed or drawn) and countersigned by an owner, executed as a locked, fingerprinted PDF that everyone receives; Phase 5 asks one question before billing.

**Architecture:** One migration (0042) built across Tasks 2, 4, 5 and 6: customer columns and functions on jobs; a versioned company contract template; a shared signing engine (`signing_requests`, `signatures`, `document_deliveries`) keyed by document kind; contract tables whose revisions and payment items are frozen by trigger. Send and execute are each two-step server actions like 3B's Send: Postgres freezes the data, the server renders the PDF with React-PDF and stores it, Postgres finishes. Shaping and money math live once in `app/lib/contracts.ts` and feed the form, the page and both PDFs.

**Tech Stack:** Postgres (Supabase), React Router v7, TypeScript strict, Zod 4, Tailwind/shadcn (restyled), `@react-pdf/renderer` (already installed), Vitest, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-17-phase-4-contracts-design.md` · **Mockups (locked):** `docs/design/2026-12-17-phase-4-mockups/`

## Global Constraints

- Fixed price only. Contract total = the accepted proposal's total (or the in-person picks' total, recomputed in Postgres with `proposal_pick_total`); never trusted from the browser.
- Payment schedule: 1–20 rows; name 1–120 characters; amount integer cents > 0; due kind `on_signing` | `on_date` | `at_stage`; `on_date` needs a date, `at_stage` needs stage text 1–120; rows sum to the total exactly. Percent is input only.
- Signers: 1–4 homeowners, each name 1–120 and a distinct lowercase email; signer 1 is the job's customer; an email that belongs to a non-homeowner profile is refused ("That email belongs to a staff login"). Countersign: any active owner, after every homeowner request is signed.
- Template sections: 1–40; title 1–120; text 1–20,000; `initial` boolean. Initials 1–4 letters; typed name 1–120; drawn signature SVG path data 1–20,000 characters (`^[MmLlCcQqZz0-9 .,-]+$`).
- Lengths in characters, trimmed with `trim_whitespace()` / `.trim()` after CRLF→LF, no `maxLength` on fields (CLAUDE.md 0033 rule).
- Statuses: contract `draft`, `sent`, `signed`, `executed`, `withdrawn`, `cancelled`; request `pending`, `signed`, `voided`. One contract per job (`contracts.job_id` unique). Contracts only for jobs with `lead_id` (spec §3 #8).
- SHA-256 as 64 lowercase hex, of the stored PDF bytes. Signing compares the hash the page showed with the revision's stored hash.
- Priced files: `named_users`, `document_kind = 'contract'` (already in the `document_kind` enum since 0012), granted to each homeowner signer on redeem.
- Every write through a security-definer function (`set search_path = ''`, revoke from public/anon); row rules wrap no-argument helpers in a sub-select; optional args `default null`; audit decision for every new table and column (link keys and drawings not audited); notification kinds link to `/office/jobs/<id>`.
- Queued email payloads hold no URL; `deliverDue` builds `/sign/<key>` and portal paths from `PUBLIC_ORIGIN`; contract emails are held while `homeowner_messages_enabled` is off, as proposals.
- Migrations: 0042 (Task 2, applied on its own after Task 3), then a new migration per applied step since an applied one is never edited: 0043 the contract template (Task 4), 0044 the signing engine and contracts (Tasks 5–6, applied at the end of Task 6). No branch, no commits: each task ends "Stop for Chris". Claude runs typecheck, lint, `npm test` and build; Chris runs `db:push:test`, `db:types`, `db:test` and Playwright, and commits.

## Review Focus

1. A homeowner signs from a page loaded before the office revised the contract: refused with "This contract was replaced", nothing recorded (Task 5 `signing a voided request is refused`, Task 10 e2e `revise voids an open page`).
2. A double-tapped Sign: one signature; the second call returns the first (Task 5 `sign twice records once`).
3. Thirds of an odd total: three 33.33% rows land a cent off; the form shows "$0.01 left to schedule" and Send is refused until it adds up (Task 1 `splitByPercent puts the remainder on the last row`, Task 6 `schedule must equal the total`).
4. An empty or oversized drawing is submitted: refused in the browser and in Postgres (Task 5 `empty and oversized drawings are refused`, Task 10 e2e `draw needs a stroke`).
5. Rendering the executed PDF fails after the last signature: the contract stays `signed`, billing stays closed, the cron finishes it once, and every later resend uses the same file and hash (Task 9 `executeContractWith leaves it signed on failure`, Task 6 `finish execution twice is a no-op`, Task 7 `resend keeps the executed hash`).

---

### Task 1: Contract shaping and money (TypeScript)

**Files:** Create `app/lib/contracts.ts`, `tests/unit/contracts.test.ts`.

**Interfaces — Produces:**
`type DueKind = "on_signing" | "on_date" | "at_stage"`; `type PaymentRow = { name: string; amountCents: number; dueKind: DueKind; dueOn: string | null; stage: string | null }`;
`scheduleRemainderCents(rows: PaymentRow[], totalCents: number): number` (total − sum; 0 means it adds up);
`splitByPercent(totalCents: number, percents: number[]): number[]` (each `Math.round(total × p / 100)` except the last row, which takes the remainder; sums to the total when percents sum to 100);
`percentOf(amountCents, totalCents): string` (two decimals);
`type ContractView = { title; address: string | null; revision: number; priceView: PriceView; parties: { company: { legalName; identifiers: { label; value }[]; insurer: { name; policy } | null }; homeowners: { name; email }[] }; sections: ProposalSection[]; exclusions: string | null; totalCents; schedule: PaymentRow[]; startOn: string | null; finishOn: string | null; tradePartners: { name; trade }[]; terms: { key; title; text; initial: boolean }[]; warrantyTerms: string | null; paymentTerms: string | null; sentAt: string; sha256: string }`;
`shapeContractView(raw: unknown): ContractView` (by hand, no Zod; reuses `ProposalSection` from `app/lib/proposals.ts`; rejects cost keys at any depth like `shapeProposalView`);
`initialKeys(view): string[]` (terms with `initial`).

- [ ] **Step 1: Failing tests:** mockup schedule `[682667, 682667, 682666]` against `2048000` → remainder `0`; `splitByPercent(2048000, [33.33, 33.33, 33.34])` sums to `2048000` and last row takes the remainder (`splitByPercent puts the remainder on the last row`); `[33.33,33.33,33.33]` → remainder `1` surfaced by `scheduleRemainderCents`; `percentOf(682667, 2048000) === "33.33"`; `shapeContractView` rejects `unit_cost_cents` nested in a section; `initialKeys` returns the two marked keys of the mockup terms.
- [ ] **Step 2: Run** `npx vitest run tests/unit/contracts.test.ts` → FAIL.
- [ ] **Step 3: Implement** in `app/lib/contracts.ts`.
- [ ] **Step 4: Run** → PASS; `npm run typecheck && npm run lint` → exit 0. Stop for Chris.

### Task 2: Customers on jobs (migration 0042, part 1)

**Files:** Create `supabase/migrations/0042_contracts.sql`, `tests/isolated/jobs-customer.test.ts`; modify `tests/isolated/audit-coverage.test.ts` only for a listed column.

**Interfaces — Produces:**
- `jobs.invite_email text` (lowercase email check as `customers.email`), `jobs.invite_held_at timestamptz`; no column grants.
- `drop function create_job(text, text, jsonb, text, text)`; `create_job(p_name text, p_status text, p_site jsonb, p_work_details text default null, p_crew_notes text default null, p_customer uuid default null, p_customer_name text default null, p_phone text default null, p_email text default null, p_invite boolean default false, p_invite_token text default null) returns uuid`: needs `p_customer` (not archived, `for share`) or a new customer (name + phone or email, as `create_lead`); sets `jobs.customer_id`; links a new house to the customer, keeps an existing house's customer; when `p_invite` and the customer has an email: `create_invitation_with_email(email, name, 'homeowner', p_invite_token, now() + interval '7 days', job)` while `homeowner_messages_enabled`, else sets `invite_email`/`invite_held_at`.
- `set_job_customer(p_job uuid, p_customer uuid default null, p_customer_name text default null, p_phone text default null, p_email text default null) returns uuid`: owner/office; refused (`22023` "This job's customer comes from its lead") when `lead_id` is set, and ("The homeowner has already joined this job") when an active homeowner member exists.
- `send_job_invite(p_job uuid, p_token text) returns uuid` (null when nothing is held; refused while messages are off, as `release_held_invite`).

- [ ] **Step 1: Failing isolated tests:** `create_job with a new customer saves customer, house and job together`; `create_job with an existing customer keeps the house's customer`; `create_job needs a customer` (`22023`); `an archived customer is refused`; `invite goes out while homeowner messages are on`; `invite is held while they are off, and send_job_invite releases it`; `set_job_customer is refused on a won job`; `set_job_customer is refused once the homeowner joined`; `crew lead, crew, sub and homeowner call none` (`42501`).
- [ ] **Step 2: Run** `runuser -u tester -- npx vitest run tests/isolated/jobs-customer.test.ts` → FAIL.
- [ ] **Step 3: Write** part 1 of `0042_contracts.sql`.
- [ ] **Step 4: Run** it plus `audit-coverage.test.ts`, `row-rules-once-per-query.test.ts` and the existing job tests → PASS. Stop for Chris.

### Task 3: Customers on jobs (screens)

**Files:** Modify `app/lib/jobs.server.ts` (`createJob` takes the customer, `setJobCustomer`, `sendJobInvite`), `app/lib/leads.server.ts` (`releaseHeldInvites` also releases held job invites, each on its own, failures named), `app/routes/office.projects.tsx` (`newJobSchema` with the customer fields, Customer section), `app/routes/office.jobs.$jobId.tsx` (Customer card, Add customer, Send invite); create `app/components/jobs/CustomerFields.tsx` (existing via `/api/leads/match` `matchCustomers`, or new); modify `tests/e2e/new-projects.spec.ts` and `tests/e2e/job-panel.spec.ts`.

Screens match `NewJob.dc.html`. The customer search reuses `api.leads.match` (name, phone, email).

- [ ] **Step 1: Failing e2e:** `new job with a new customer shows them on the job panel`; `new job with an existing customer`; `invite held while messages are off, then Send invite`; `an older job gets Add customer`; existing New projects tests updated to pick a customer.
- [ ] **Step 2: Implement.** **Step 3:** typecheck, lint, `npm test`, build → exit 0. Stop for Chris: apply part 1, `npx playwright test tests/e2e/new-projects.spec.ts tests/e2e/job-panel.spec.ts`.

### Task 4: Contract template (migration 0042, part 2, and Settings · Terms)

**Files:** Modify `0042_contracts.sql`, `app/routes/office.settings.terms.tsx`; create `app/lib/contract-template.server.ts`, `tests/isolated/contract-template.test.ts`; modify `tests/e2e/settings.spec.ts`.

**Interfaces — Produces:** `contract_template_versions (id, number int unique, sections jsonb, saved_by, saved_at)` frozen by `refuse_template_version_change`; owner and office read; `save_contract_template(p_sections jsonb) returns integer` (owner; validates the Global Constraints; each section gets a stable `key` (uuid) kept across saves when the client sends it; no-op when identical to the latest; returns the version number); `current_contract_template() returns jsonb` (latest version, or one section built from `company_settings.contract_boilerplate` with `number: null` when none saved). TS: `loadContractTemplate(ctx)`, `saveContractTemplate(ctx, sections)`, `contractTemplateSchema`.

Screen matches `Template.dc.html`: the Contract boilerplate box is replaced by the section editor; warranty, payment terms and deposit rules stay.

- [ ] **Step 1: Failing tests:** `first save turns the boilerplate into version 1`; `saving makes a new version and keeps keys`; `an identical save makes no version`; `office can read and can't save` (`42501`); `versions can't change`; `limits are enforced` (41 sections, 20,001 characters); e2e `owner edits sections and marks Initial here`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS. Stop for Chris.

### Task 5: The signing engine (migration 0042, part 3)

**Files:** Modify `0042_contracts.sql`; create `tests/isolated/signing-engine.test.ts`.

**Interfaces — Produces:** tables per spec §9 (`signing_requests.document_kind check in ('contract','change_order','selection','lien_waiver')`, `link_key` 64 hex as 3B, `signer_order` 1 or 2); `signatures` and `document_deliveries` frozen except delivery status/attempt columns; internal (revoked from `authenticated`): `open_signing_requests(p_kind text, p_document uuid, p_sha256 text, p_signers jsonb, p_initials text[]) returns void`, `void_signing_requests(p_kind text, p_document uuid, p_reason text)`; callable: `redeem_signing_link(p_key text) returns jsonb` (`{kind, document, request}`; email must match; makes the homeowner profile; grants the document's file), `sign_document(p_request uuid, p_sha256 text, p_typed_name text, p_method text, p_drawing text default null, p_initials jsonb default '{}', p_ip text default null, p_user_agent text default null) returns jsonb` (`{ok, reason, last}`; `last` true when no pending request remains), `record_signing_open(p_request uuid)`.

- [ ] **Step 1: Failing tests:** `redeeming as the signer binds the request and grants the file`; `another email can't redeem` (`42501`); `sign twice records once`; `signing a voided request is refused`; `the owner can't sign before every homeowner`; `a homeowner can't sign the owner's request`; `a wrong hash is refused`; `a missing initial is refused`; `empty and oversized drawings are refused`; `signatures can't change`; `last is true only on the final signature`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Write** part 3. **Step 4: Run** → PASS. Stop for Chris.

### Task 6: Contracts in Postgres (migration 0042, part 4)

**Files:** Modify `0042_contracts.sql`; create `tests/isolated/contracts.test.ts`.

**Interfaces — Produces:** tables per spec §10 (`contracts`, `contract_revisions`, `contract_payment_items`), `refuse_contract_revision_change` (only `executed_pdf_file_id`/`executed_sha256`, once); functions (owner/office unless noted):
- `save_contract_draft(p_job uuid, p_draft jsonb) returns uuid` (creates the contract on first save; refused unless the job has a lead; the draft's `source` is the accepted proposal, or for a job won with no proposal `{"version": id, "picks": {...}}`, recorded as agreed in person by the caller with the time, total from `proposal_pick_total`);
- `prepare_contract(p_contract uuid) returns uuid` (checks the draft fully: schedule = total, signers, template exists, insurance set when included; freezes revision N+1 `preparing`; voids requests of revision N);
- `finish_contract_send(p_revision uuid, p_pdf_file uuid, p_sha256 text) returns jsonb` (opens requests, status `sent`, queues or holds `contract_signing` per signer) and `discard_contract_revision(p_revision uuid)`;
- `withdraw_contract(p_contract, p_reason text)`; `cancel_contract(p_contract, p_agreed_by text, p_reason text, p_settlement text default null)` (owner, executed only);
- `contract_card(p_job uuid) returns jsonb`; `contract_for_signer(p_request uuid) returns jsonb` (the JSON `shapeContractView` reads; signer only); `my_contracts()`;
- `finish_contract_execution(p_revision uuid, p_pdf_file uuid, p_sha256 text) returns boolean` (service role; once; status `executed`; queues `contract_executed` per signer and records `document_deliveries`); `contracts_awaiting_execution() returns setof uuid` (service role);
- `contract_billing_open(p_job uuid) returns boolean`;
- `sign_document` wiring: on `last` for a contract, status `signed`; notifications `contract_opened`, `contract_signed`, `contract_ready_to_countersign`, `contract_executed` (added to the kind check and `app/lib/notification-kinds.ts`);
- `homeowner_message_still_due` covers `contract:<request>` keys (voided → withdrawn).

- [ ] **Step 1: Failing tests:** `schedule must equal the total`; `a job made by hand can't have a contract`; `send opens one request per signer and holds emails while messages are off`; `revise after a signature voids every request and needs new signatures`; `withdraw voids requests`; `cancel is owner only and executed only`; `contract_billing_open is false for draft, sent, signed, withdrawn, cancelled and true for executed`; `finish execution twice is a no-op`; `revisions and payment items can't change`; `the signer reads no cost fields`; `a staff email can't be a signer`; `a job won with no proposal takes in-person picks`; `crew lead, crew, sub and a homeowner who isn't a signer call none` (`42501`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Write** part 4. **Step 4: Run** `npm test` → PASS. Stop for Chris: apply 0042 (`npm run db:push:test`, `npm run db:types`).

### Task 7: Contract emails and delivery

**Files:** Modify `app/lib/email/templates.ts`, `app/lib/outbound/queue.server.ts`; modify `tests/unit/outbound-render.test.ts`, `tests/unit/homeowner-emails.test.ts`.

**Interfaces — Produces:** `renderContractSigningEmail(data: { companyName; signerName; title; key: string }, publicOrigin): RenderedEmail` (link `${publicOrigin}/sign/${key}`); `renderContractExecutedEmail(data: { companyName; signerName; title; contractId: string }, publicOrigin, attachment: { filename: string; content: Uint8Array })` (portal path `/portal/contracts/<id>`); `deliverDue` loads the executed PDF for `contract_executed` from storage by the payload's file id, checks its SHA-256 against the payload before attaching, and updates the matching `document_deliveries` row (`sent`/`failed`, attempts + 1); both templates in `HOMEOWNER_TEMPLATES`.

- [ ] **Step 1: Failing tests:** links built from `publicOrigin`, payload holds no URL; `resend keeps the executed hash` (a hash mismatch is not sent and is recorded `failed`); delivery rows move `queued → sent` and `queued → failed` with attempts.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS. Stop for Chris.

### Task 8: The contract PDFs

**Files:** Create `app/lib/contract-pdf.server.tsx`, `tests/unit/contract-pdf.test.ts`.

**Interfaces — Produces:** `renderContractPdf(view: ContractView, brand: PdfBrand, signing: null | { signers: { name; role: "homeowner" | "owner"; method: "typed" | "drawn"; typedName; drawing: string | null; initials: Record<string, string>; signedAt; ip; userAgent }[]; timeZone: string }): Promise<Uint8Array>` (null → as sent, empty signature and initial blocks; otherwise filled blocks plus the signing record page with the sent SHA-256); `contractPdfText(view, signing): string[]`. Reuses the proposal PDF's fonts and `PdfBrand` (`app/lib/proposal-pdf.server.tsx`).

- [ ] **Step 1: Failing tests:** starts with `%PDF-`; sent text has the parties, every schedule row as `$6,826.67`, each term title and "Initials"; executed text adds each signer, "Drawn"/"Typed", the times in the company timezone and the sent SHA-256; no `Cost`/`Markup`; two renders of the same input give the same text.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** to `Pdf.dc.html` and `SigningRecord.dc.html`. **Step 4: Run** → PASS; `npm run build` → exit 0. Stop for Chris.

### Task 9: Contracts server module

**Files:** Create `app/lib/contracts.server.ts`, `tests/unit/contracts-server.test.ts`; modify `app/routes/api.cron.outbound.ts`.

**Interfaces — Produces:** `saveContractDraft(ctx, jobId, draft)`, `sendContract(ctx, contractId)` via `sendContractWith(ports, contractId)` (prepare → view → render → upload `documentKind: "contract"` → finish; any failure discards the revision and the upload); `executeContract(admin, revisionId)` via `executeContractWith(ports, revisionId)` (render with signing → upload → `finish_contract_execution`; a failure leaves it `signed`); cron calls `contracts_awaiting_execution()` and executes each; `withdrawContract`, `cancelContract`, `resendSigningEmail`, `contractCardForJob`; homeowner `redeemSigningLink`, `loadContractForSigner`, `myContracts`, `signContract(ctx, requestId, input, request)` (IP and user agent as `acceptProposal`; on `last` for the owner request, calls `executeContract` at once); Zod `contractDraftSchema`, `signSchema`, `cancelSchema`; `ContractError` mapping Postgres codes to messages.

- [ ] **Step 1: Failing tests:** `sendContractWith` discards on render, upload and finish failure and not after; `executeContractWith leaves it signed on failure` and succeeds on retry; schemas enforce the Global Constraints.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS. Stop for Chris.

### Task 10: Homeowner screens

**Files:** Create `app/routes/sign.$key.tsx`, `app/routes/portal.contracts.$contractId.tsx`, `app/routes/portal.contracts.$contractId.pdf.ts`, `app/components/contract/` (`ContractDocument.tsx`, `InitialsField.tsx`, `SignaturePad.tsx`, `SignBox.tsx`, `ContractStates.tsx`); modify `app/routes.ts`, `app/routes/portal._index.tsx` (Your contracts); create `tests/e2e/contract-homeowner.spec.ts`.

Screens match `SignPhone`, `SignStates` and `ContractDesktop`. `/sign/:key` follows `proposal.$key.tsx`. `SignaturePad` records pointer strokes as SVG path data (finger on iPhone Safari, Clear, an empty pad can't submit) and is rendered only in the browser. Sign stays disabled until every initial is in and "I agree" is ticked.

- [ ] **Step 1: Failing e2e** (iPhone WebKit and desktop Chromium): `two homeowners sign, one typed and one drawn`; `draw needs a stroke`; `sign is disabled until every initial`; `revise voids an open page`; `wrong account sees "This link is for someone else"`; `executed contract downloads from Your contracts`.
- [ ] **Step 2: Implement.** **Step 3:** checks → exit 0. Stop for Chris: `npx playwright test tests/e2e/contract-homeowner.spec.ts`.

### Task 11: Office screens

**Files:** Create `app/components/contract/PrepareContractForm.tsx`, `ScheduleRows.tsx`, `ContractCard.tsx`, `CancelContractForm.tsx`; create `app/routes/office.jobs.$jobId.contract.tsx` (Prepare, phone sheet and desktop page) and `app/routes/office.contracts.$revisionId.pdf.ts`; modify `app/routes/office.jobs.$jobId.tsx` (Contract card on jobs with a lead), `app/routes.ts`; create `tests/e2e/contract-office.spec.ts`.

Screens match `Main`, `PrepareDesktop` and `Panels`. Countersign opens the same review-and-sign view for owners. Office sees "Waiting for an owner to countersign".

- [ ] **Step 1: Failing e2e:** `prepare with a schedule that adds up and send`; `send refused while the schedule is a cent off`; `emails held, then Send emails; Copy link per signer`; `owner countersigns and the card shows Executed with deliveries`; `office can't countersign`; `withdraw, then prepare again`; `cancel records who, why and the settlement`; `a hand-made job has no Contract card`.
- [ ] **Step 2: Implement.** **Step 3:** checks → exit 0. Stop for Chris: `npx playwright test tests/e2e/contract-office.spec.ts`.

### Task 12: Permission proof, docs and sign-off

**Files:** Modify `tests/integration/permission-proof.test.ts`, `tests/integration/support/leads.ts` (`signContractFixture`; `disposeLeads` removes contracts, requests, signatures and PDFs before the job), `scripts/` clean-up only if `test:clean-leftovers` misses contract files, `CLAUDE.md`, `CONTRACTOR-OS-BLUEPRINT.md`; create `docs/superpowers/handoffs/<sign-off date>-phase-4-handoff.md`.

- [ ] **Step 1:** Permission proof: every identity against every 0042 table (0 rows unless owner/office) and function (`42501`); a homeowner who isn't a signer can't redeem, read, sign or fetch either PDF.
- [ ] **Step 2:** Whole-branch review (Chris's call on running it); every finding fixed.
- [ ] **Step 3:** CLAUDE.md standing rule "Contracts (Phase 4, 0042)" and the jobs-customer rule; blueprint status; handoff.
- [ ] **Step 4:** Chris: `npm run db:test`, full `npm run test:e2e` (portal and job panel layouts change), phone check of the blueprint acceptance: a draft missing a field can't be sent; a superseded revision can't be signed; a partly signed contract can't open billing; both homeowners and the owner get the same executed PDF, and a resend keeps its fingerprint.
