# Phase 5B · Quick jobs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (native, no subagents, as Phases 3B to 5A). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Office sets up a small call in one form, whoever goes types the total and shows a code, and the customer pays by card on their own phone, with the money in the same ledger as contract payments.

**Architecture:** A quick job is a `quick_jobs` row on an ordinary job. Its total is an invoice with no contract, so payments, refunds, disputes, Stripe's messages and Money are 5A's. The customer pays through `/pay/<key>`, a public page the server reads with the secret key; Stripe's page opens only when they press Pay. The crew screen asks Postgres every few seconds, and the server asks Stripe itself while a page is open.

**Tech Stack:** Postgres (Supabase), React Router v7, TypeScript strict, Zod 4, Tailwind/shadcn (restyled), Stripe Checkout, Vitest, Playwright. One new package, `qrcode` (server only), and its types, `@types/qrcode` (development only).

**Spec:** `docs/superpowers/specs/2026-12-29-phase-5b-quick-jobs-design.md` · **Mockups (locked):** `docs/design/2026-12-29-phase-5b-mockups/`

## Global Constraints

- Contract invoices behave exactly as before: every existing 5A test passes with no change to its assertions.
- `contract_id`, `revision_id` and `sort` are all set or all null. Null means a quick job's invoice: on a job in `quick_jobs`, a 64-hex `link_key`, open from the start, `due_on` = the company day it was made, no PDF.
- At most one non-void invoice per quick job. Changing the total voids it and makes a new one with a new key and number. Totals are 50 to 99,999,999 cents (Stripe's limits).
- Online: card only, the whole balance. `card_limit_cents` isn't read. At most 10 new payments per invoice in 10 minutes; giving an open page back doesn't count.
- A live Stripe page is closed before a total changes, a check is recorded or a job is called off. If it was just paid, the change is refused with "This was just paid."
- Paid is shown only from the ledger. A card declined on Stripe's page leaves that page open, so it is shown but never recorded as a payment's end.
- The job becomes Complete when the balance reaches 0, or when it is called off; nothing here moves it back.
- `/pay` and its Stripe page never show or prefill the customer's name, address, phone or email. `/pay` is `noindex`, `Referrer-Policy: same-origin`, `Cache-Control: no-store`.
- `link_key` is never audited, logged or granted to signed-in people; the functions below hand it to those who may show the code.
- Money in integer cents; writes through security-definer functions (`set search_path = ''`, revoked from public and anon); row rules wrap no-argument helpers in a sub-select; optional args `default null`; an audit decision for every table and column; lock order job, contract, invoice, payment; text trimmed and counted as 0033.
- Migrations 0053 (Task 1) and 0054 (Task 2), each applied by Chris at that task's end; an applied one is never edited. No branch, no commits: every task ends "Stop for Chris". Claude runs typecheck, lint, `npm test`, build; Chris runs `db:push:test`, `db:types`, `db:test`, Playwright, and commits.

- Apple Pay and Google Pay are the company's Stripe setting, not app code: they count as `card` in the ledger and also show on a contract invoice's card page. Chris turns both on in the sandbox before Task 3 ends (Chris, 29 Dec 2026); John's live account needs Cards, ACH Direct Debit, Link, Apple Pay and Google Pay on at go-live.

## Review Focus

1. The total changes while the customer is paying: either the payment counts and the change is refused, or the old page is closed and can't be paid (Task 2 `a total can't change under a live or received payment`; Task 3 `changing the total closes the page first, and a page just paid refuses it`).
2. Office and the person at the house set different totals at the same moment: the second is told, not silently used (Task 2 `two totals at once: one wins, the other is told it changed`).
3. The phone loses signal after the customer pays: no old answer shown as current, and Paid when it comes back (Task 5 `no signal says it can't check, then shows Paid`).
4. A texted link is fetched by the phone's preview, or opened twice: nothing starts, and two Pay taps share one page (Task 3 `reading the page starts nothing`; Task 1 `two starts by link share one payment`).
5. Someone taken off the job still has the screen open: their next check and any change are refused (Task 2 `someone taken off the job loses it at once`; Task 5 `taken off the job, the screen sends them to Today`).

---

### Task 1: The ledger without a contract (migration 0053)

**Files:** Create `supabase/migrations/0053_invoices_without_contract.sql`, `tests/isolated/quick-ledger.test.ts`, `tests/isolated/support/quick-jobs.ts`; modify `tests/isolated/payment-permissions.test.ts`, `tests/isolated/audit-coverage.test.ts`, `tests/integration/permission-proof.test.ts` (it reads `invoices` with `*`, which the column grant below refuses; it names the columns instead), `app/lib/notification-kinds.ts`.

**Interfaces — Produces:**
- `quick_jobs` (`job_id` primary key → `jobs` on delete restrict, `scheduled_at timestamptz not null`, `created_by/at`, `called_off_at`, `called_off_by`, `called_off_reason` 1–500 characters, all or none except that `called_off_by` may go null with a deleted login). Owner and office read; no direct writes.
- `invoices`: the three contract columns nullable together; `link_key text unique null` (`^[0-9a-f]{64}$`), set exactly when `contract_id` is null; partial unique index on `(job_id) where contract_id is null and status <> 'void'`; `invoices_sent` keeps its PDF rule for contract invoices and allows none for quick ones; `refuse_invoice_change` also freezes `link_key`. Table-wide select is replaced by a grant of every column but `link_key`.
- `lock_invoice` locks job, then invoice, when there is no contract. `invoice_totals` left-joins the contract; no contract is never cancelled.
- `payment_arrived`: after the notices, a quick job with balance 0 gets status `complete`.
- `queue_payment_emails` and `queue_refund_emails`: for a quick job the one recipient is the job's customer, if they have an email; the payload carries `invoice` as now, and the link is built at send time (Task 3). Operation keys end in the customer's id. No `payment_failed` email for a quick job.
- `money_list`: adds `quick boolean`; `homeowners` is the customer's name for a quick job.
- `record_offline_payment`: billable when the contract is executed, or when there is none. `take_back_payment`, `start_refund`, `record_refund_state`, `record_dispute`, `invoice_state`, `invoice_money_json`, `homeowner_message_still_due`: re-read each one first; change only what fails with no contract.
- `void_invoice` refuses a quick job's: "Change the total or call the job off instead." `start_payment` (signers) stays contract only.
- `raise_overdue_invoices`: a quick job raises `quick_job_unpaid` (owner, office) once, from 7:00 AM company time the day after `due_on`.
- `start_quick_payment(p_key text) returns jsonb` (service role; the same answers as `start_payment`, without the card limit; an unknown key is `not_billable`; `paid_by` null).
- `quick_pay_view(p_key text) returns jsonb` (service role): `{state, name, day, amount_cents, number, paid_at, method, refunded_cents}` with `state` one of `open`, `processing`, `paid`, `replaced`; null for an unknown key or a job called off.

- [x] **Step 1: Failing isolated tests:** `an invoice has all of its contract or none of it`; `a quick invoice needs a quick job and a key`; `one live total per job`; `a card payment on a quick job is received, and the job is Complete`; `a part payment by check leaves the job open and the rest due`; `two starts by link share one payment` (two connections); `the eleventh payment in ten minutes is refused, and an open page given back isn't counted`; `a card limit, or none set, doesn't stop a quick job`; `a wrong key and a missing one get the same answer`; `a refund, a dispute and a check taken back leave the job Complete with the right balance`; `the receipt goes to the customer's email only while homeowner emails are on, and to nobody without one`; `unpaid tells owners and office once, not before 7 the next morning`; `the link key is in no audit entry and signed-in people can't read it`; `money_list has both kinds`.
- [x] **Step 2: Run** `npx vitest run tests/isolated/quick-ledger.test.ts` → FAIL.
- [x] **Step 3: Write** 0053.
- [x] **Step 4: Run** it with `invoices`, `payments`, `refunds`, `contracts`, `payment-permissions`, `audit-coverage`, `row-rules-once-per-query`, `customer-archive-delete` → PASS, the 5A assertions untouched. Typecheck, lint, `npm test`, build → exit 0. Stop for Chris: `npm run db:push:test`, `npm run db:types`, `npm run db:test` (Chris, 29 Dec 2026: applied, 242 passed).

**Built 29 Dec 2026, as the plan has it, with these details:** `quick_pay_view` also answers `balance_cents` (a part paid by check leaves less to pay) and `paid_on` (a check has a day, not a time). A replaced total that was paid at the same moment shows its receipt to whoever paid it, the owners are told it needs a refund, and the job stays open for the live total. `invoice_readers(p_invoice)` is the one place that says who an invoice's emails go to. Only `lock_invoice`, `invoice_totals`, `queue_payment_emails`, `queue_refund_emails`, `payment_arrived`, `record_offline_payment`, `void_invoice`, `money_list` and `raise_overdue_invoices` had to change; the other functions listed above work with no contract as they are.

### Task 2: Quick jobs in Postgres (migration 0054)

**Files:** Create `supabase/migrations/0054_quick_jobs.sql`, `tests/isolated/quick-jobs.test.ts`; modify `tests/isolated/payment-permissions.test.ts`, `tests/isolated/audit-coverage.test.ts`, `app/lib/notification-kinds.ts`.

**Interfaces — Produces:**
- `can_take_payment(p_job uuid) returns boolean`: owner or office, or an active crew lead or crew member of that job; the job is in `quick_jobs`.
- `create_quick_job(p_name text, p_site jsonb, p_scheduled_at timestamptz, p_going uuid[], p_total_cents bigint default null, p_work_details text default null, p_crew_notes text default null, p_customer uuid default null, p_customer_name text default null, p_phone text default null, p_email text default null) returns uuid` (owner, office): through `create_job`, status `scheduled`, no invite; name 1–120 characters; street address required; `p_going` active crew leads or crew only, added with `add_job_member`.
- `set_quick_total(p_job uuid, p_total_cents bigint, p_replaces uuid default null) returns jsonb` (`can_take_payment`): `{ok:true, invoice}` or `{ok:false, reason}` with `changed` (the live invoice isn't `p_replaces`), `paying` (a page is open), `paid` (money received or on its way), `called_off`. The same amount as now gives the same invoice back.
- `quick_live_payment(p_job uuid) returns uuid` (`can_take_payment`): the payment whose page is open, or null.
- `move_quick_job(p_job uuid, p_scheduled_at timestamptz) returns void`; `call_off_quick_job(p_job uuid, p_reason text) returns void` (owner, office). Calling off voids the unpaid total and sets the job Complete; refused while a page is open or once money is received or on its way. Each notifies the job's active crew leads and crew: kinds `quick_job_moved`, `quick_job_called_off` (crew_lead, crew), link `/field?job=<id>`.
- `quick_job_for_taker(p_job uuid) returns jsonb` (`can_take_payment`): `{job_id, name, scheduled_at, address, customer_name, customer_phone, called_off, total: {invoice, key, amount_cents, state, live_payment, paid_at, method} | null}` and nothing else. `my_quick_jobs() returns jsonb` (crew lead, crew): the same without `key`, for their quick jobs that aren't Complete.
- `quick_job_card(p_job uuid) returns jsonb` (owner, office): null when not a quick job; when, going, called off (when, who, why), `total` with key, set by and at, and the invoice as `payments_card` gives it (`invoice_money_json` with payments, refunds and fees).
- `quick_payment_checks` (`payment_id` primary key, `asked_at`, `declined boolean`; no grants, not audited, reason listed). `claim_payment_check(p_payment uuid) returns boolean` (service role; true at most once every 3 seconds per payment) and `note_payment_declined(p_payment uuid, p_declined boolean) returns void` (service role). `quick_job_for_taker` and `quick_pay_view` add `declined`, true only while that payment's page is open.

- [x] **Step 1: Failing isolated tests:** `one call makes the job, house, customer, people, time and total, or nothing at all`; `it needs a street address, and only active crew can go`; `the people going are told once`; `no total is fine, and whoever goes sets it`; `two totals at once: one wins, the other is told it changed` (two connections); `a total can't change under a live or received payment`; `the old link says replaced and can't be paid`; `someone taken off the job loses it at once`; `another job's crew, trade partners and homeowners get 42501 from every function`; `crew see no fee, refund, reference, email or other invoice` (field names, at any depth); `crew can't call off, move, record, take back or refund`; `calling off voids the total, tells whoever was going, and is refused once paid`; `moving it tells whoever is going`; `a payment is checked with Stripe at most once every 3 seconds`; `delete_job and delete_customer refuse a quick job with a total`.
- [x] **Step 2: Run** → FAIL. **Step 3: Write** 0054. **Step 4: Run** with Task 1's list → PASS; checks → exit 0. Stop for Chris: apply, `db:types`, `db:test` (Chris, 29 Dec 2026: applied, 242 passed, committed 9c09093).

**Built 29 Dec 2026, as the plan has it, with these details:** a total already paid answers `paid` whatever amount is sent; the same amount while a page is open changes nothing and answers ok. `quick_pay_view` and `quick_job_for_taker` also carry `live_payment`, so the server knows what to ask Stripe about; the customer's page never gets it. The person going also sees `balance_cents` (part paid by check) and `paid_on`. `delete_job` refuses every quick job, with or without a total, since the database would refuse it anyway with no explanation. **Found and fixed here:** `is_invoice_signer` (0050) answered empty instead of no for a disabled homeowner, which let them read and pay an invoice they had signed for by calling the database directly (the app never let them in). A sweep of every other yes/no check found none like it.

### Task 3: Paying by link

**Files:** Create `app/lib/quick-jobs.ts` (browser-safe shaping and words), `app/lib/quick-jobs.server.ts`, `app/lib/qr.server.ts`, `app/routes/pay.$key.tsx`, `app/components/payments/QuickPay.tsx`, `tests/unit/quick-jobs.test.ts`, `tests/unit/quick-pay.test.ts`, `tests/unit/qr.test.ts`; modify `package.json`, `app/routes.ts`, `app/lib/stripe/payments.server.ts`, `app/lib/theme/page-surface.ts` (`/pay` is dark), `app/lib/email/templates.ts`, `app/lib/outbound/queue.server.ts`, `tests/unit/stripe-payments.test.ts`, `tests/unit/homeowner-emails.test.ts`.

**Interfaces — Produces:**
- `PaymentRow` gains `payKey: string | null`. `checkoutParams`: with a key, `success_url` is `<origin>/pay/<key>?back=1`, `cancel_url` is `<origin>/pay/<key>?left=1`, `customer_email` is absent, and the line's product name is the invoice's name with no description (the job's name is the same words). Without one, exactly as now.
- `declinedOn(session: Stripe.Checkout.Session): boolean`: the page is open and its payment intent has a `last_payment_error`.
- `shapeQuickPay(raw)`, `shapeQuickTake(raw)`, `shapeQuickCard(raw)`: throw on any key outside the ones listed in Tasks 1 and 2. `quickFace(take, { online: boolean }): "total" | "code" | "paying" | "declined" | "paid" | "called_off" | "cards_off"`.
- `payQuickJob(key): Promise<{ url: string } | { refused: string }>`; `quickPayPage(key)`: reads the view and, while a page is open, asks Stripe first through `checkQuickPayment(paymentId)` (`claim_payment_check`, then `syncPayment`, then `note_payment_declined`; Stripe not answering is logged and the ledger's answer stands).
- `setQuickTotal(ctx, { jobId, totalCents, replaces })`, `callOffQuickJob(ctx, jobId, reason)`: `quick_live_payment`, `closeCheckout`, then the function. A page Stripe can't close is a refusal, never a change.
- `qrSvg(text: string): string` (`QRCode.create`, error correction M, one path, quiet zone 4, dark on white).
- Receipt and refund emails link to `/pay/<key>` for a quick job; the key is read from the database at send time, never from the payload.

The page matches `Pay` and `PayStates`. Pay by card is a plain page post (`reloadDocument`) answered with a redirect. `?back=1` with the page still open shows Confirming, which reloads every 3 seconds for up to a minute; `?left=1` shows the amount and Pay by card again, with the decline when there was one. Paid is the receipt with Print or save (`window.print()`, print styles in black on white); refunded money adds "Refunded $X". A wrong key, a malformed one and a job called off all get "Nothing to pay here" with status 404.

- [x] **Step 1: Check the installed Stripe types** for `last_payment_error` on an open page's expanded payment intent, and note here what a declined card leaves (seen in test mode in the held run with John).
- [x] **Step 2: Failing tests:** `reading the page starts nothing`; `the page holds no name, address, phone or email of the customer`; `Stripe's page is never given the customer's email`; `a contract payment asks Stripe for exactly what it did before`; `the code holds <origin>/pay/<key>` (matrix compared with the package's own); `changing the total closes the page first, and a page just paid refuses it`; `a page Stripe can't close leaves the total alone`; `Paid only when the ledger says so, whatever ?back says`; `declined only while the page is open`; `the receipt email links to the pay page and the payload holds no key`; `headers: noindex, same-origin, no-store`; `no key in any log line`.
- [x] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS; checks → exit 0; `grep -rl "qrcode" build/client` → nothing. Stop for Chris: `npm ci`.

**Step 1's answer (29 Dec, stripe 23.4.0 types):** an open page's expanded payment intent has `last_payment_error` (null when nothing failed), and Stripe clears it when the payment is next tried. What a real declined card leaves is still to be seen in the held run with John.

**Built 29 Dec 2026, with these details:** the page answers `Referrer-Policy: same-origin`, not `no-referrer`: with that, browsers post the form with the origin blanked and React Router refuses the post (seen: 400), so Pay would never work. Stripe's page still gets no referrer (seen in a browser). A total changes by asking Postgres first and closing Stripe's page only when it answers `paying`. `qrCode(text)` answers the size and one path instead of an SVG string, so nothing is put on a page as raw markup. `shapeQuickCard` moves to Task 4, its only user. `useWatch` moved to `app/lib/use-watch.ts`, shared with the invoice page. Receipt and refund emails read the key with `payKeyFor`.

### Task 4: New quick job and the Quick job card

**Files:** Create `app/routes/office.projects.quick.tsx`, `app/components/jobs/QuickJobForm.tsx`, `app/components/jobs/QuickJobCard.tsx`, `tests/e2e/quick-jobs-office.spec.ts`; modify `app/routes.ts`, `app/routes/office.projects.tsx` (New quick job beside New job), `app/routes/office.jobs.$jobId.tsx`, `app/lib/quick-jobs.server.ts`, `app/lib/money-list.ts`, `app/routes/office.money.tsx`, `tests/unit/money-list.test.ts`, `tests/integration/support/identities.ts`, `scripts/clean-test-leftovers.ts`.

**Interfaces — Produces:** `quickJobSchema`; `createQuickJob(ctx, input): Promise<{ id: string; notice: string | null }>` (address placed by `resolveJobPin`, as New job); `moveQuickJob(ctx, jobId, scheduledAt)`; `quickJobCard(ctx, jobId): Promise<QuickCard | null>`, read alongside the job. `trackJob` clean-up removes payments, the invoice and `quick_jobs` before the job, and so does `test:clean-leftovers`.

The form matches `NewQuickJob`, with `CustomerFields` without the invite. When the page was open before it ran in the browser, early choices are kept (`useEarlyChoice`). The card matches `JobCard`, in place of Contract and Payments. Record a check or cash, Take back and Refund are 5A's forms. Totals are typed with 5A's money input. Money's For column reads "Quick job".

- [x] **Step 1: Failing tests:** unit: `amounts typed oddly` (`185`, `$1,185.5`, `185.555`, `0.49`, `-5`, empty), `a quick job is owed today and overdue tomorrow on Money`; e2e: `office sets up a quick job on a phone with a new customer`; `with a customer on file and nobody going`; `a missing address or time is said beside its box and loses nothing typed`; `change the time`; `call it off, with why`; `record a check, take it back; an owner refunds, office has no Refund`; `Money lists it as Quick job and opens the job`; `an ordinary job shows no Quick job card`.
- [x] **Step 2: Implement.** **Step 3:** checks → exit 0. Stop for Chris: `npx playwright test tests/e2e/quick-jobs-office.spec.ts tests/e2e/new-projects.spec.ts tests/e2e/job-panel.spec.ts tests/e2e/money.spec.ts tests/e2e/payments-office.spec.ts`.

**Built 29 Dec 2026, with these details:** `createQuickJob` answers only the id and the route places the address, so its `?pin=` reason works as New job's. `quickJobCard` answers `{ card, paidAt }`. Choices made before the page runs: the crew ticks are read once it runs, and the customer choice waits for the page, instead of `useEarlyChoice`. Take payment and Show the code are left off the card until Task 5 makes the screen they open. Beyond the mockup: Change time stays while a total is unpaid; an overdue card keeps Change total and Call it off; a part payment, a refund or a taken-back check is listed under Details. Found and fixed on the way: with no signal, the address lookup or the customer search replaced the whole page with "Something went wrong" (New job, the job panel and New lead had it too); date and time buttons were white on white in pop-ups.

### Task 5: Today and Take payment

**Files:** Create `app/routes/field.jobs.$jobId.pay.tsx`, `app/routes/office.jobs.$jobId.pay.tsx`, `app/components/payments/TakePayment.tsx`, `app/components/field/QuickJobToday.tsx`, `tests/unit/take-payment.test.ts`, `tests/e2e/quick-jobs-crew.spec.ts`, `tests/e2e/quick-pay.spec.ts`; modify `app/routes.ts`, `app/routes/field._index.tsx`, `app/lib/quick-jobs.server.ts`.

**Interfaces — Produces:** `takePaymentPage(ctx, jobId)`: `quick_job_for_taker`, the code as SVG, the link and the office's phone from company settings (no phone set hides the call buttons); while a page is open it asks Stripe through `checkQuickPayment`. Both routes share it, its action and `TakePayment`; the office one opens from the Quick job card.

`TakePayment` matches `Main` and `CrewStates`. It reloads every 3 seconds while the total is unpaid and the screen is visible, and at once when it becomes visible or comes back online. A reload that fails, or no answer for 10 seconds, shows "Can't check right now" until one succeeds. "Charge $185.00?" comes before any code. Change total sends the invoice it was looking at (`replaces`); `changed` shows the new total and asks again. The Today card matches `Today`: quick jobs first, soonest first; directions open the phone's maps by address; the phone number is a `tel:` link.

- [x] **Step 1: Failing tests:** unit: `quickFace` for every state, `an answer older than 10 seconds is never shown as current`; e2e: `crew see the address, the customer and what's wrong, and nothing about money elsewhere`; `type the total, check it, show the code`; `the customer's page and the crew screen both turn to Paid` (moved on with the secret key; Stripe's page isn't opened); `declined, then paid`; `change the total: the old link says it changed`; `no signal says it can't check, then shows Paid`; `taken off the job, the screen sends them to Today`; `crew on another job, a trade partner and a homeowner can't open it`; `office takes the payment from the card`; `the link after payment is the receipt`; `a wrong link says nothing to pay here`.
- [x] **Step 2: Implement.** **Step 3:** checks → exit 0. Stop for Chris (green and committed, ba1791d): `npx playwright test tests/e2e/quick-jobs-crew.spec.ts tests/e2e/quick-pay.spec.ts tests/e2e/payments-homeowner.spec.ts tests/e2e/field-today.spec.ts`.

**Built 29 Dec 2026, with these details:** The screen asks a small address of its own (`app/routes/api.quick-jobs.$jobId.ts`, `app/lib/use-take-watch.ts`) and sends a total there, instead of sharing the pages' action: a router reload with no signal would replace the whole screen, typed total included. Beyond the mockups: "Checking…" on coming back to the screen, until it is answered; panels for a job called off and for Stripe not connected; a total office set is asked about before its code, with Change total in place of Go back; the office's screen records a check or cash on the job instead of calling the office; the no-signal words don't blame the signal alone, since a slow server looks the same. Today: Complete jobs of every kind are left out (every finished small call would stay there for good) unless a notification opens one, so "Called off, don't go" opens a card that says so.

### Task 6: Permission proof, docs and sign-off

**Files:** Modify `tests/integration/permission-proof.test.ts`, `CLAUDE.md`, `CONTRACTOR-OS-BLUEPRINT.md`; create `docs/superpowers/handoffs/<sign-off date>-phase-5b-handoff.md`.

- [x] **Step 1:** Permission proof on Osborn Testing: every row of spec §9, each role against every new table and function, and the key by direct select.
- [x] **Step 2:** Self-review against the spec, the mockups and Review Focus; every finding fixed, test first.
- [x] **Step 3:** CLAUDE.md standing rules "Quick jobs"; blueprint status and data model; handoff.
- [ ] **Step 4:** Chris: `npm run db:test`, the full `npm run test:e2e`, then spec §11's acceptance on two phones with a test card, one declined card first (Stripe's test card for it) and one payment each with Apple Pay on an iPhone and Google Pay on an Android phone, in the held run with John. The handoff's go-live list names the five Stripe settings.

**Written 29 Dec 2026.** The self-review found three things, each fixed: Take payment opened behind another tab could show its first answer as current until the next one came; New quick job sent with no signal replaced the page and everything typed; "Paid" and the other states arrived with their panel, so a screen reader could miss them. The first and last were checked in a real browser against a stand-in server; the browser specs cover all but the last on Osborn Testing.

**30 Dec 2026:** Step 4's `npm run db:test` and `npm run test:e2e` are green (Chris). The two-phone acceptance is left, held for the meeting with John.
