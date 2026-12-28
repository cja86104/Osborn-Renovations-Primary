# Phase 5A · Getting paid on contracts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (native, no subagents, as Phases 3B and 4). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each payment in an executed contract becomes one invoice that the homeowner pays on Stripe's page by bank transfer or card, or that the office settles with a recorded check or cash, with a balance that stays right through repeats, delays, returns and refunds.

**Architecture:** Postgres owns invoices, the payment ledger and every balance; nothing about money is computed in the browser. Sending an invoice is prepare → PDF → finish, as contracts. Stripe work goes through one function, `syncPayment`, which reads a payment's current state from Stripe and records it; the webhook, the cron and closing a page all call it, so the order of messages can't matter.

**Tech Stack:** Postgres (Supabase), React Router v7, TypeScript strict, Zod 4, Tailwind/shadcn (restyled), React-PDF, Vitest, Playwright. One new dependency: `stripe` (server only).

**Spec:** `docs/superpowers/specs/2026-12-27-phase-5a-payments-design.md` · **Mockups (locked):** `docs/design/2026-12-28-phase-5a-mockups/`

## Global Constraints

- Balance = succeeded − reversed (returned, disputed, taken back; a dispute won adds back), never below 0. A refund never raises it. Overpaid = succeeded − reversed − refunded (pending or succeeded) − amount, when above 0. One definition, `invoice_totals` in Postgres.
- Invoice status: `review`, `open`, `void`. Paid, part paid, processing, overdue, refunded and overpaid are worked out. Payment status: `started`, `processing`, `succeeded`, `failed`, `expired`; moves forward only (`succeeded` never goes back; what happens later is a reversal or refund).
- One non-void invoice per contract payment. The clock bills a payment only if no invoice was ever made for it. Numbers from 1001, in order, never reused.
- **Due date:** the day the invoice is sent (company timezone), for every kind of payment. A dated one is made on its date, so sent automatically it is due that day; held past it, it is never overdue on arrival.
- Billing needs `contracts.status = 'executed'`, checked when an invoice is made, sent and paid.
- Who pays: homeowners whose request on the contract's current revision is signed. Online payments are the full balance. Card only when a limit is set and balance ≤ limit.
- One live Stripe page per invoice, open 1 hour. Stripe idempotency key = the payment's or refund's id. Ten starts per person in 10 minutes.
- Stripe metadata holds `payment_id` only. No card or bank number, and no Stripe message body, is stored or logged. Fees never reach a homeowner.
- `invoice` files: `named_users`, `document_kind = 'invoice'` (already in the enum), no job, granted to each signer.
- Money in integer cents; every write through a security-definer function (`set search_path = ''`, revoked from public and anon); Stripe results are service role only; row rules wrap no-argument helpers in a sub-select; optional args `default null`; an audit decision for every table and column; notifications link to `/office/jobs/<id>` or `/portal/invoices/<id>`; text trimmed and counted as 0033.
- Homeowner emails follow `homeowner_messages_enabled`. An invoice email is held while it is off; receipts, failures and refund notices are not queued while it is off (the portal shows them).
- Migrations: 0049 (Task 1), 0050 (Task 4), 0051 (Task 7), each applied by Chris at that task's end; an applied one is never edited. No branch, no commits: every task ends "Stop for Chris". Claude runs typecheck, lint, `npm test`, build; Chris runs `db:push:test`, `db:types`, `db:test`, Playwright, and commits.

## Review Focus

1. Dana and Sam both tap Pay at the same moment: one payment, one Stripe page for both (Task 4 `two starts at once share one payment`, Task 5 `the same payment always asks Stripe with the same key`).
2. John records a check while Dana is on Stripe's page: her page is closed first; if she had just paid, the check is refused (Task 5 `closing a page that was just paid records the payment instead`, Task 4 `a check is refused while a payment is started or processing`).
3. Someone refunds or disputes from Stripe's own dashboard: the app shows it, once (Task 7 `a refund made in Stripe is recorded once`).
4. A message for a payment this installation doesn't have (another app or test setup on the same account): answered 200, nothing recorded as money (Task 5 `an unknown payment is ignored`).
5. Contracts executed before 0049, or whose execution step failed halfway: their signing invoice still gets made, once (Task 1 `the clock makes a missing signing invoice once`).

---

### Task 1: Payment settings and invoices (migration 0049)

**Files:** Create `supabase/migrations/0049_invoices.sql`, `tests/isolated/invoices.test.ts`; modify `app/lib/notification-kinds.ts`, `tests/isolated/audit-coverage.test.ts` (only for listed columns).

**Interfaces — Produces:**
- `company_payment_settings` (one row: `send_automatically boolean not null default false`, `card_limit_cents bigint null check (> 0)`); owner and office read; `save_payment_settings(p_send_automatically boolean, p_card_limit_cents bigint default null) returns void` (owner).
- `invoices` (`id`, `number int unique`, `job_id`, `contract_id`, `revision_id`, `sort smallint`, `name`, `amount_cents`, `status`, `send_when_ready boolean`, `due_on date null`, `pdf_file_id`, `pdf_sha256`, `created_by/at`, `sent_by/at`, `email_held_at`, `email_queued_at`, `voided_by/at`, `void_reason`; `revision_id, sort` references `contract_payment_items`); partial unique index on `(revision_id, sort) where status <> 'void'`; `refuse_invoice_change` freezes number, contract, place, name and amount always, and due date and PDF once sent.
- `create_invoice(p_contract uuid, p_sort smallint, p_by_clock boolean default false) returns uuid` (internal: lock the contract, then `pg_advisory_xact_lock` for the number; an existing non-void invoice is returned).
- `bill_payment(p_contract uuid, p_sort smallint) returns uuid` (owner/office: Stage reached and Bill now).
- `raise_due_invoices(p_contract uuid default null) returns integer` (service role: executed contracts' signing payments and dated payments whose date has come, where no invoice was ever made).
- `prepare_invoice_send(p_invoice uuid) returns jsonb` (owner/office or service role; refused unless `review` and billing is open; returns the document view with `day = company_today()`); `finish_invoice_send(p_invoice uuid, p_day date, p_pdf_file uuid, p_sha256 text) returns boolean` (day must be today or yesterday; sets `open`, `due_on`; grants the PDF; queues or holds the email; false when already sent); `invoices_awaiting_send() returns setof uuid` (service role).
- `void_invoice(p_invoice uuid, p_reason text) returns void` (1–500 characters); `cancel_contract` replaced: also voids its unpaid invoices with "Contract cancelled".
- `outbound_operations` accepts template `invoice`; `homeowner_message_still_due` covers `invoice:<id>:<epoch>:<user>` keys (due only while the invoice is open and homeowner messages are on). Today it answers true for any kind it doesn't list, so this has to come with the first invoice email.
- `send_invoice_email(p_invoice uuid) returns integer` (owner/office: Send email and Resend; refused while messages are off or one is on its way).
- `raise_overdue_invoices() returns integer` (service role; `invoice_overdue` once per invoice).
- `notify_in_app(p_user, p_kind, p_title, p_link, p_entity uuid) returns void` (internal: no email, since homeowners get the real invoice email). Kinds: `invoice_to_review`, `invoice_overdue` (owner, office), `invoice_sent` (homeowner; always shown, so it has no switch in the notification settings).

- [x] **Step 1: Failing isolated tests:** `a double tap on Stage reached makes one invoice`; `two bills at once never share a number` (two connections); `nothing is billed on a draft, sent, signed, withdrawn or cancelled contract`; `the clock makes a missing signing invoice once`; `the clock leaves a voided payment alone, and Bill now can bill it again`; `a dated payment is made on its date in the company timezone, not UTC`; `an invoice is due the day it is sent`; `sending twice answers false`; `amount, name and number can't change`; `cancelling the contract voids unpaid invoices`; `a queued invoice email is withdrawn once the invoice is void or messages are off`; `office can't save payment settings` (`42501`); `crew lead, crew, sub and homeowner call none` (`42501`).
- [x] **Step 2: Run** `runuser -u tester -- npx vitest run tests/isolated/invoices.test.ts` → FAIL.
- [x] **Step 3: Write** 0049. **Step 4: Run** it with `audit-coverage`, `row-rules-once-per-query`, `contracts` and `notification-kinds` tests → PASS. Stop for Chris: `npm run db:push:test`, `npm run db:types`.

### Task 2: The invoice PDF, sending and the email

**Files:** Create `app/lib/payments.ts` (browser-safe shaping and words), `app/lib/invoice-pdf.server.tsx`, `app/lib/invoices.server.ts`, `tests/unit/payments.test.ts`, `tests/unit/invoice-pdf.test.ts`, `tests/unit/invoices-server.test.ts`; modify `app/lib/email/templates.ts`, `app/lib/outbound/queue.server.ts`, `app/routes/api.cron.outbound.ts`, `app/lib/contracts.server.ts` (after execution, best effort), `tests/unit/homeowner-emails.test.ts`. Also here, not in Task 3: `tests/integration/support/contracts.ts` and `scripts/clean-test-leftovers.ts` remove invoices and their PDFs before contracts, since the cron on the Vercel site starts making invoices for test contracts from this task on.

**Interfaces — Produces:**
- `type InvoiceView = { id; number: number; place: number; of: number; name; dueKind: DueKind; stage: string | null; jobName; address: string | null; homeowners: string[]; amountCents: number; contractTotalCents: number; revision: number; signedOn: string; day: string; company: { legalName: string; identifiers: { label; value }[] } }` (what the PDF is drawn from; `day` is both sent and due); `shapeInvoiceView(raw: unknown): InvoiceView` (throws on any key matching fee, cost, markup, margin or overhead).
- `renderInvoicePdf(view: InvoiceView, brand: PdfBrand, ways: { portalAddress: string; online: boolean }): Promise<Uint8Array>` and `invoicePdfText(...)`, drawn through `printableModel`, to `Pdf.dc.html`.
- `sendInvoiceWith(ports, invoiceId): Promise<boolean>` (prepare → render → store → finish; any failure removes the PDF and leaves the invoice in review), `sendInvoice(ctx, id)`, `sendWaitingInvoices(admin)`, `sweepUnsentInvoicePdfs(admin, now)`, `InvoiceError`.
- `renderInvoiceEmail(data: { companyName; signerName; number; name; amountCents; dueOn; invoiceId }, publicOrigin)`, template `invoice`, link `/portal/invoices/<id>`, operation key `invoice:<id>:<epoch>:<user>` (Task 1).
- Cron order: `raise_due_invoices`, `sendWaitingInvoices`, `raise_overdue_invoices`, then `deliverDue`, each reported on its own like the others.

- [x] **Step 1: Failing tests:** PDF text holds `Invoice 1004`, `Payment 2 of 3: Cabinets installed`, `$6,826.67`, the company name to write a check to, and no fee; `a name like Łukasz prints`; `sendInvoiceWith` discards on render, store and finish failure and not after success; one invoice failing in the cron doesn't stop the next; the email's link comes from `publicOrigin` and the payload holds no URL; `a failed invoice send never undoes the contract's execution`.
- [x] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS; build → exit 0. Stop for Chris.

### Task 3: Billing screens for owner and office

**Files:** Create `app/routes/office.settings.payments.tsx`, `app/routes/office.invoices.$invoiceId.pdf.ts`, `app/components/payments/PaymentsCard.tsx`, `ScheduleTrack.tsx`, `BillingDialogs.tsx`; modify `app/routes.ts`, `app/routes/office.settings.tsx` (Payments after Terms), `app/routes/office.jobs.$jobId.tsx`, `app/components/contract/ContractCard.tsx` (Billing line); create `tests/e2e/payments-office.spec.ts`.

**Interfaces — Produces:** `paymentsCardForJob(ctx, jobId): Promise<PaymentsCard | null>` in `invoices.server.ts`, asked for alongside the job (CLAUDE.md, phone speed); `ScheduleTrack({ segments: { state: "paid" | "processing" | "due" | "problem" | "next"; cents: number }[]; label })`, widths by amount.

Screens match `Settings.dc.html`, the billing states of `PaymentsCard.dc.html`, and Stage reached and Void in `Forms.dc.html`. Buttons that a later task fills (Record a payment, Refund) are not drawn yet.

- [x] **Step 1: Failing e2e** (iPhone WebKit and desktop): `stage reached makes an invoice to review, then Send opens it`; `automatic sending sends it at once`; `void needs a reason and can be billed again`; `owner sets the card limit, office reads it`; `Copy link gives the portal address`; `a hand-made job has no Payments card`.
- [x] **Step 2: Implement.** **Step 3:** typecheck, lint, `npm test`, build → exit 0. Stop for Chris: `npx playwright test tests/e2e/payments-office.spec.ts tests/e2e/contract-office.spec.ts tests/e2e/settings.spec.ts`.

### Task 4: The payment ledger (migration 0050)

**Files:** Create `supabase/migrations/0050_payments.sql`, `tests/isolated/payments.test.ts`.

**Interfaces — Produces:**
- Tables `payments` (`method` `bank|card|check|cash|other`, `amount_cents`, `status`, `bank_check_needed boolean`, `stripe_session_id`, `stripe_session_url`, `session_expires_at`, `stripe_payment_intent_id`, `stripe_charge_id`, `fee_cents`, `paid_by`, `recorded_by`, `received_on`, `reference`, `file_id`, `checked_at`, times), `payment_reversals` (`kind` `returned|disputed|dispute_won|taken_back`, `amount_cents`, `reason`, `stripe_id`, `by`, `at`; never changes; unique `(payment_id, kind, stripe_id)`), `refunds` (`amount_cents`, `reason`, `by`, `status`, `stripe_refund_id unique`, `reference`), `stripe_events` (`id text primary key`, `type`, `received_at`, `finished_at`, `error`). Session URL, checked time and `stripe_events` are listed as not audited, with reasons. At most one `started` or `processing` payment per invoice (partial unique index).
- `invoice_totals(p_invoice uuid) returns table (received_cents, reversed_cents, refunded_cents, processing_cents, balance_cents, overpaid_cents)`.
- `start_payment(p_invoice uuid, p_method text) returns jsonb` (signer): `{ok, payment, amount_cents, session_url, close}`; the same live payment when the method matches, `close: <payment id>` when another method's page is open, reasons `not_billable|paid|processing|card_limit|cards_off|not_online|too_many` (`not_online`: under $0.50 or over $999,999.99, Stripe's limits).
- Service role: `attach_checkout_session(p_payment, p_session, p_url, p_expires_at)`; `record_payment_state(p_payment uuid, p_status text, p_bank_check boolean, p_intent text, p_charge text, p_fee_cents bigint) returns boolean` (true when it changed; forward only; a second success on a paid invoice is kept and reported); `begin_stripe_event(p_id, p_type) returns boolean` (false once finished) and `finish_stripe_event(p_id, p_error text default null)`; `payments_to_check(p_limit integer) returns setof uuid`.
- `record_offline_payment(p_invoice uuid, p_method text, p_amount_cents bigint, p_received_on date, p_reference text default null, p_file uuid default null) returns uuid` (owner/office; ≤ balance; not in the future; a check needs a reference); `take_back_payment(p_payment uuid, p_reason text) returns void` (recorded ones only; tells the owners).
- `invoice_for_homeowner(p_invoice uuid) returns jsonb`, `my_payments(p_job uuid default null) returns jsonb` (signers only; no fee, Stripe id, note or other homeowner's email); `payments_card(p_job uuid) returns jsonb`; `money_list() returns jsonb` (owner/office).
- `void_invoice` replaced: refused once anything is received or processing. `outbound_operations` accepts, and `homeowner_message_still_due` covers, `payment_received` and `payment_failed` (`refund` comes with 0051). Kinds: `payment_received`, `payment_failed`, `payment_overpaid`, `payment_taken_back`; homeowner `payment_confirmed`.

- [x] **Step 1: Failing tests:** `two starts at once share one payment`; `a different method asks for the first page to be closed`; `the card limit is exact` ($10,000.00 allowed, $10,000.01 refused, no limit set refuses cards); `the eleventh start in ten minutes is refused`; `processing after succeeded changes nothing`; `every order of started, processing, succeeded and failed ends in the same balance`; `a second success is kept and shows overpaid`; `part-payments by check add up and the last one closes the invoice`; `a check is refused while a payment is started or processing`; `a check over the balance is refused`; `taking back a check reopens the balance and keeps the entry`; `an invoice with money on it can't be voided`; `a job member who didn't sign can't read or pay` (`42501`); `a homeowner's JSON has no fee at any depth`; `payments and reversals can't be edited or deleted`.
- [x] **Step 2: Run** → FAIL. **Step 3: Write** 0050. **Step 4: Run** `npm test` → PASS. Stop for Chris: apply 0050, `db:types`.

### Task 5: Stripe

**Moved here from Task 6 (28 Dec):** the `payment_received` and `payment_failed` email templates in `templates.ts` and `queue.server.ts`, with their unit tests, because the webhook queues them. `voidInvoice`, `cancelContract` and recording a check close an open Stripe page first.

**Step 1's answers (28 Dec, stripe 23.4.0, API `2026-12-16.endive`):** methods are limited with `allowed_payment_method_types` (`payment_method_types` was removed from new sessions), which filters what the dashboard has turned on. Hand-typed bank details: the session is `complete` and unpaid, the payment intent `requires_action` with `next_action.type` `verify_with_microdeposits`; the homeowner has 10 days, then it goes back to `requires_payment_method` (recorded as failed). It can't be cancelled: a Checkout payment intent is cancelled only by expiring an open session. So "Use a different way to pay" is not built, and until it fails the office can't record a check on that invoice. The webhook code is in `app/lib/stripe/webhook.server.ts`; `tests/integration/stripe-payments.test.ts` checks the database side.

**Files:** Create `app/lib/stripe/client.server.ts`, `app/lib/stripe/payments.server.ts`, `app/routes/api.stripe.webhook.ts`, `tests/unit/stripe-client.test.ts`, `tests/unit/stripe-payments.test.ts`, `tests/unit/stripe-webhook.test.ts`; modify `package.json`, `app/lib/env.server.ts`, `.env.example`, `scripts/lib/dev-env.ts`, `tests/unit/env.test.ts`, `app/routes.ts`, `app/routes/api.cron.outbound.ts`.

**Interfaces — Produces:**
- Env `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `STRIPE_MODE` (`test` unless set to `live`): all absent is allowed; one key without the other, or a key whose `test`/`live` prefix isn't the mode, is a `ConfigError`. `scripts/dev.ts` and every test refuse `live`. `stripeSettings(): { client: Stripe; webhookSecret: string; mode: "test" | "live" } | null`.
- `stripeState(session): { status: PaymentStatus; bankCheckNeeded: boolean; intentId; chargeId; feeCents: number | null }` (pure).
- `startOnlinePayment(ctx, invoiceId, method): Promise<{ url: string } | { refused: string }>`; `closeCheckout(ports, paymentId): Promise<"closed" | "paid" | "processing">`; `syncPayment(ports, paymentId): Promise<void>`; `checkPayments(admin)` for the cron (at most 20 a run: pages past their hour, and processing payments not checked for 6 hours).
- `POST /api/stripe/webhook`: raw `request.text()`, `constructEventAsync`; 400 bad signature, 503 when Stripe isn't set up, 200 done, repeated or not ours, 500 when recording failed. Handles `checkout.session.completed`, `.async_payment_succeeded`, `.async_payment_failed`, `.expired` here; refund and dispute messages in Task 7.

- [x] **Step 1: Check Stripe's current API** in the installed package's types and the docs, and note the answers in this task: the session field that limits methods (`payment_method_types`), the pinned API version, how bank details typed by hand show (`requires_action` with microdeposit verification), and whether that waiting payment can be cancelled. If it can't, "Use a different way to pay" is not built, and Chris is told.
- [x] **Step 2: Failing tests:** `the same payment always asks Stripe with the same key`; `metadata is the payment id and nothing else`; `amount comes from start_payment`; `stripeState` for paid, unpaid and processing, waiting for a bank check, failed, open and expired sessions; `closing a page that was just paid records the payment instead`; webhook: `altered body, wrong secret and a six-minute-old signature are refused`; `a repeated message does its work once`; `an old message after a new one changes nothing`; `an unknown payment is ignored`; `a failure answers 500 and the retry succeeds`; `nothing from the message body is logged`; env cases above.
- [x] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS; `grep -rl stripe build/client` → nothing. Stop for Chris: `npm ci`, then the Stripe test-mode setup below.

**Chris, once (test mode, in the company's Stripe account or a sandbox until John has one):** turn on cards and ACH Direct Debit; set the logo and colors; add the webhook endpoint `https://osborn-renovations-primary.vercel.app/api/stripe/webhook` with the messages listed here and in Task 7; put the three values in Vercel and `.env.local`. The address must answer without a Vercel login page. On localhost: `stripe listen --forward-to localhost:5173/api/stripe/webhook`. Keys never go in chat.

### Task 6: Homeowner screens and emails

**Added 28 Dec:** turn `online` on in the invoice PDF (`sendInvoiceFrom` and `invoicePdf`) while Stripe is connected. The two payment emails are done (Task 5).

**Files:** Create `app/routes/portal.invoices.$invoiceId.tsx`, `app/routes/portal.invoices.$invoiceId.pdf.ts`, `app/components/payments/InvoicePay.tsx`, `PortalPayments.tsx`; modify `app/routes.ts`, `app/routes/portal._index.tsx`, `app/lib/email/templates.ts`, `app/lib/outbound/queue.server.ts`, `tests/unit/homeowner-emails.test.ts`; create `tests/e2e/payments-homeowner.spec.ts`.

Screens match `Main`, `Portal`, `PortalDesktop` and `PayStates`. Pay is a form post that redirects to Stripe, so it works before the page's code runs. Coming back (`?back=1`) shows Confirming and reloads the data every 3 seconds for up to a minute, then says it will email. An email link opened signed out goes through sign-in and returns to the invoice. Emails: `payment_received`, `payment_failed`.

- [x] **Step 1: Failing e2e** (states set with `record_payment_state` through the admin client; Stripe's page isn't opened): `the portal home shows paid to date, next due and the schedule`; `confirming becomes processing, then paid, without a reload by hand`; `a failed transfer offers Pay again`; `over the limit there is no card button`; `with Stripe not set up the page says how to pay by check`; `the other signer sees the same invoice; a member who didn't sign gets not found`; `a voided invoice can't be paid`; unit: receipt and failure emails hold no fee and no Stripe id.
- [x] **Step 2: Implement.** **Step 3:** checks → exit 0. Stop for Chris: `npx playwright test tests/e2e/payments-homeowner.spec.ts tests/e2e/portal-home.spec.ts`, then a real test-mode bank transfer and card payment on his phone.

### Task 7: Checks, refunds, returns and disputes (migration 0051)

**Files:** Create `supabase/migrations/0051_refunds.sql`, `app/lib/files/payment-photo.server.ts`, `app/components/payments/RecordPaymentForm.tsx`, `RefundForm.tsx`, `tests/isolated/refunds.test.ts`; modify `app/lib/stripe/payments.server.ts`, `app/routes/api.stripe.webhook.ts`, `app/routes/office.jobs.$jobId.tsx`, `app/components/payments/PaymentsCard.tsx`, `app/lib/email/templates.ts`, `tests/e2e/payments-office.spec.ts`.

**Interfaces — Produces:**
- `start_refund(p_payment uuid, p_amount_cents bigint, p_reason text, p_reference text default null) returns jsonb` (owner only; ≤ what the payment has left; Stripe ones start `pending`, checks and cash need a reference and are `succeeded`); service role `record_refund_state(p_payment, p_stripe_refund text, p_amount_cents, p_status text, p_refund uuid default null)`; `record_dispute(p_payment, p_dispute text, p_amount_cents, p_kind text)`. Kinds: `payment_returned`, `refund_failed`; email template `refund`, with its `homeowner_message_still_due` case.
- `refundPayment(ctx, input)`; `syncPayment` also reads refunds and disputes. A dispute in a `warning_` state is an inquiry and moves no money. A bank payment's dispute is `returned`, a card's is `disputed`.
- `recordPayment(ctx, input)`: closes an open Stripe page first, then `record_offline_payment`. The photo goes straight to storage as the lead photos do (audience `office`, on the job; JPG, PNG, HEIC or PDF as the existing type check allows).
- Webhook adds `charge.refunded`, `refund.updated`, `refund.failed`, `charge.dispute.created`, `.updated`, `.closed`.

- [ ] **Step 1: Failing tests:** `office can't refund` (`42501`); `refunds can't pass what was paid, two at once included`; `a refund made in Stripe is recorded once`; `a refund doesn't make the amount due again`; `a failed refund gives the amount back to refund and tells the owners`; `a returned bank payment reopens the balance once`; `a dispute won puts it back`; `an inquiry changes nothing`; `cancelling a contract with a transfer processing keeps that payment`; e2e: `record a check with a photo`; `a check waits while a transfer is processing`; `take back a check`; `an owner refunds part of a check; office has no Refund button`; `overpaid asks an owner to refund`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS; build → exit 0. Stop for Chris: apply 0051, `db:types`, `npx playwright test tests/e2e/payments-office.spec.ts`, and one test-mode refund.

### Task 8: The Money screen

**Files:** Create `app/routes/office.money.tsx`; modify `app/routes.ts`, `app/lib/auth/nav.ts` (Money after Job map; in More on phones), `app/components/command/RailIcons.tsx`, `app/components/shell/LineIcons.tsx`, `tests/unit/role-nav.test.ts`; create `tests/e2e/money.spec.ts`.

Screens match `Money.dc.html` and `MoneyPhone.dc.html`. Owed = balances of open invoices that aren't processing. Filters live in the address (`?show=overdue`). Order: overdue, due, to review, processing, paid (newest first, 50 with Show more).

- [ ] **Step 1: Failing tests:** `totals match the rows`; `a processing invoice isn't counted as owed`; `a part-paid invoice counts what is left`; e2e `each filter and row opens the right thing`; `crew and trade partners are sent home`; nav test for the tile.
- [ ] **Step 2: Implement.** **Step 3:** checks → exit 0. Stop for Chris: `npx playwright test tests/e2e/money.spec.ts tests/e2e/command-shell.spec.ts`.

### Task 9: Permission proof, docs and sign-off

**Files:** Modify `tests/integration/permission-proof.test.ts`, `CLAUDE.md`, `CONTRACTOR-OS-BLUEPRINT.md`; create `docs/superpowers/handoffs/<sign-off date>-phase-5a-handoff.md`.

- [ ] **Step 1:** Permission proof: every identity against every new table, function and the invoice PDF; only signers, owners and office read; only owners refund; nobody writes directly.
- [ ] **Step 2:** Self-review against the spec and Review Focus; every finding fixed, test first.
- [ ] **Step 3:** CLAUDE.md standing rules "Invoices and payments" and "Stripe", env and commands; blueprint status and data model row; handoff with the go-live list (John's own Stripe account in live mode, `STRIPE_MODE=live`, `app.johnosbornrenovations.com` in DNS, Vercel, `PUBLIC_ORIGIN`, Supabase Auth and the webhook).
- [ ] **Step 4:** Chris: `npm run db:test`, the full `npm run test:e2e`, then the acceptance on his phone in test mode: pay a deposit by bank transfer (Processing, then Paid); resend that message from Stripe's dashboard; record a check; each leaves one invoice, one payment per receipt and the right balance.
