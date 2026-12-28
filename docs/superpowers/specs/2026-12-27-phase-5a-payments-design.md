# Phase 5A · Getting paid on contracts · Design

Status: **approved by Chris** (28 Dec 2026; open choices left to the builder's best call). Follows Phase 4 (signed off 27 Dec 2026; spec
`2026-12-17-phase-4-contracts-design.md`). Blueprint: Phase 5 · Payments and QuickBooks Online. Next migration: 0049,
0048 is applied to Osborn Testing (Chris, 28 Dec 2026).

Phase 5 is three builds, each signed off by Chris: **5A** getting paid on contracts (this design), **5B** quick jobs,
**5C** QuickBooks Online.

## 1. Intent

A signed contract already holds the payment schedule, to the cent. 5A turns each of those payments into an invoice the
homeowner can pay from their phone, and shows John what is paid, what is on its way and what is owed. Nothing is typed
twice, and the app never says money arrived until Stripe or the office says so.

## 2. Goals, non-goals, anti-goals

**Goals**
- Each payment in an executed contract becomes one invoice: at signing, on its date, or when someone taps Stage reached.
- Homeowners pay by bank transfer or card on Stripe's payment page and come back to the portal.
- Office records checks and cash. Owners refund.
- One balance per invoice and per job that is right after repeats, delays, failures, returned payments and refunds.
- Every payment keeps what 5C needs: Stripe's ids, its fee, dates and method.

**Non-goals**
- Quick jobs (5B). QuickBooks (5C).
- Bills outside the contract's schedule. Extra work is a signed change order (Phase 9), which adds its own payment.
- Adding a card fee for the homeowner (§3, 6). Saved cards, automatic charges, payment plans, part-payments online.
- Percent-complete billing and a separate retainage feature. The blueprint calls both optional. A held-back amount can
  already be the last payment in the contract's schedule. (Approved with the design, 28 Dec.)
- Late fees, sales tax lines (the contract price is the price), text messages.

**Anti-goals (a failure even if it works)**
- Showing a payment as received because the browser came back from Stripe.
- Charging a homeowner twice for one invoice, or losing track of it if it happens.
- Billing on a contract that isn't executed, or after it is cancelled.
- A card or bank account number reaching the app, its logs or its database.
- A homeowner seeing another customer's invoice, or Stripe's fee.

## 3. Decisions made with Chris (27 Dec 2026)

| # | Decision |
| --- | --- |
| 1 | Phase 5 is split into 5A, 5B and 5C, in that order. |
| 2 | Homeowners pay on Stripe's own payment page (Stripe Checkout), with the company's logo and colors. |
| 3 | The signing payment is invoiced when the contract is executed, dated ones on their date, stage ones when owner or office taps Stage reached. A setting sends invoices automatically or holds them for review. |
| 4 | Bank transfer is offered first. It shows as Processing until Stripe confirms it. |
| 5 | The owner sets the largest payment taken by card. Above it: bank transfer, check or cash. |
| 6 | No added card fee for now. If John wants to pass fees on, this design changes. |
| 7 | Office records checks and cash with a reference and a photo. Only an owner refunds. |

## 4. Approaches considered

- **A. Stripe Checkout, Stripe's hosted page (chosen).** Least to build and maintain; Stripe shows the bank authorization
  wording and verifies the bank account; 5B's QR code opens the same kind of page. It won't look exactly like the portal.
- **B. Stripe's payment form inside the portal.** The best look, with more to build and test on every phone.
- **C. Stripe Invoicing.** An extra Stripe fee per invoice, and invoices would live in Stripe when the blueprint says the
  app owns them.

## 5. What owner and office see and do

**Payments card (job panel, jobs with an executed or cancelled contract).** Contract price, paid, processing, still to
pay. Then each payment in the contract's order with its state: Not billed yet, To review, Sent, Processing, Part paid,
Paid, Overdue, Refunded, Void.
- **Stage reached** on a stage payment, and **Bill now** on a dated one that shouldn't wait. Both ask first.
- On an invoice: View PDF, Copy link, Send or Resend email, Record a payment, Void (reason required; refused once any
  money is received or processing). A voided payment can be billed again by hand, never by the clock.
- **Record a payment**: check, cash or other; amount up to the balance (part-payments allowed); the date received; a
  reference (required for a check); an optional photo or PDF.
- A payment recorded by mistake is taken back with a reason, by owner or office. The entry stays, marked Taken back, and
  the owners are told.
- **Refund** (owners only): an amount up to what that payment has left, and a reason. Card and bank payments are refunded
  through Stripe. Checks and cash are recorded as refunded with a reference.

**Money** (`/office/money`, the Money tile on the Command Center rail; in More on phones). Totals for owed, overdue and
processing, then every invoice across jobs: To review, Open, Overdue, Processing, Paid. Each row opens the job.

**Settings · Payments** (owner edits, office reads): send automatically or hold for review (starts on hold); the largest
card payment (until it is set, no card payments are offered); and whether Stripe is connected, in test or live mode. Keys
are never shown or typed in the app.

**The Contract card** gains the line Phase 4 left out: "Deposit can be requested", or the deposit's state.

## 6. What the homeowner sees and does

- **Payments** on the portal home, as in the locked mockup (`homeowner-portal.png`): paid to date, the next amount and
  its due date, View invoice. Below it, the whole schedule with each state.
- **The invoice** (`/portal/invoices/<id>`): number, job, what it is for, amount, due date, payments so far, balance,
  Download PDF. **Pay by bank transfer** comes first, then **Pay by card** when the balance is within the limit. Above
  the limit the page says cards aren't taken for this amount.
- Pay opens Stripe's page. Coming back shows "Confirming your payment" until Stripe confirms it. A bank transfer then
  shows Processing with "this can take up to 4 business days". Bank details typed by hand can need a separate check that
  the homeowner finishes from Stripe's email; the page says so while it waits.
- If a payment fails, the page says so in plain words and Pay comes back.
- **Who can see and pay:** the homeowners who signed the contract, each from their own login. Other people on the job
  can't (CLAUDE.md: anything with a price goes to named people only).
- Emails: invoice ready, payment received (the receipt), payment failed, refund sent. They follow the homeowner-messages
  switch. Links go to the portal and are built from `PUBLIC_ORIGIN` when sent. No Pay link ever goes straight to Stripe.

## 7. Rules that keep the money right

1. **One invoice per scheduled payment.** A unique key on the contract revision and the payment's place in it. A double
   tap, the clock and a repeat of execution all end at the same invoice.
2. **Billing checks the contract** in Postgres when an invoice is created, sent, and every time Pay is tapped.
3. **The amount comes from the database**, never from the browser. An online payment is always the full balance.
4. **One Stripe page at a time per invoice.** Tapping Pay again, or the other homeowner tapping it, returns the same open
   page. Choosing the other method closes the first page before opening the second.
5. **A check can't cross an online payment.** Recording one closes any open Stripe page first, and is refused while a
   bank transfer is processing.
6. **Only Stripe's signed messages move an online payment**, on `/api/stripe/webhook`. The signature is checked on the
   raw body. Each message id is handled once.
7. **Order doesn't matter.** On every message the server reads the payment's current state from Stripe and records that,
   so an old message after a new one changes nothing.
8. **Missed messages are caught.** The 5-minute cron asks Stripe about payments still open or processing past their
   expected time. A message the server couldn't finish answers with an error, so Stripe sends it again.
9. **If two payments do land**, both are recorded, the invoice says Overpaid, and owners are told to refund one.
10. **Received money is never edited or deleted.** Failures, returns, take-backs and refunds are their own entries.
    Balance = received − returned − taken back. A refund does not make the homeowner owe the amount again.
11. **A returned bank payment or a card dispute** after money arrived reopens the balance and tells the owners. A dispute
    won puts it back. Disputes are answered in Stripe's dashboard, not in the app.
12. **Cancelling a contract** voids its unpaid invoices, closes open Stripe pages and stops billing. A bank transfer
    already processing finishes, and the owner decides on a refund.

## 8. Data (migration 0049 on)

- `company_payment_settings` (one row): send automatically, largest card payment in cents.
- `invoices`: number (from 1001, given out in order under a lock, never reused), job, contract revision and payment
  place, name, amount, due date, status (`review`, `open`, `void`), PDF file, created, sent and voided details. Amount,
  name and number never change. Paid, processing and overdue are worked out, not stored.
- `payments`: one row per attempt or receipt. Method (`bank`, `card`, `check`, `cash`, `other`), amount, status
  (`started`, `processing`, `succeeded`, `failed`, `expired`), Stripe's session, payment and charge ids, fee, who, when,
  reference, photo.
- `payment_reversals` (never changed): returned, disputed, dispute won, taken back.
- `refunds`: amount, reason, by, status (`pending`, `succeeded`, `failed`), Stripe's id or a reference.
- `stripe_events`: message id, type, received and finished times, error. Not the message's contents.
- The contract's own `contract_payment_items` stay the schedule. The blueprint's `payment_schedules`,
  `payment_milestones` and `invoice_lines` aren't needed for fixed payments and are left out. Phase 9 adds what change
  orders need.
- Every write goes through a security-definer function. Stripe results are written with the secret key only. Owner and
  office read the tables; homeowners read through functions that leave out fees, notes and Stripe ids.
- `delete_job` already refuses a job whose contract was sent. `delete_customer` already refuses a customer with a job.
- Money tables get audit entries. Stripe ids and the message table are listed as not audited, with reasons.
- Notifications: `invoice_to_review`, `payment_received`, `payment_failed`, `payment_returned`, `invoice_overdue` (once
  per invoice), `payment_taken_back`, `refund_failed`, for owners and office; `invoice_sent` and `payment_confirmed` for
  the homeowner.

## 9. The invoice PDF

React-PDF on the server, in the contract PDF's style. Made when the invoice is sent, stored once as a `named_users` file
with `document_kind` `invoice`, and shared with each homeowner signer. It shows the company, homeowners, job, contract
revision, what the payment is for, amount, due date and how to pay. It doesn't show later payments; the receipt is the
email and the invoice page.

## 10. Stripe setup

- One new package: `stripe` (server only). No Stripe code runs in the browser.
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_MODE` (`test` unless set to `live`) in `.env` and Vercel. Both or neither: with neither, the app runs,
  staff see "Online payments aren't connected", and homeowners see how to pay by check. Never put them in chat.
- Tooling and tests refuse a live key, and so does any deployment using Osborn Testing.
- The account is the company's own (John's), not Allen Code Co's. Test mode is enough for the whole build.
- **The webhook address changes from the blueprint's.** The rule was `https://www.<domain>/api/stripe/webhook`, because
  Stripe doesn't follow redirects. Since 22 Dec, `www.johnosbornrenovations.com` is the public website, a separate
  project. The webhook uses the app's own final address, typed exactly, with no redirect. At go-live the app is at
  `app.johnosbornrenovations.com` (28 Dec: Chris left the choice to the builder; still to be set up in DNS and Vercel, with
  `PUBLIC_ORIGIN` and the production Supabase Auth addresses).

## 11. Security and tests

- Pay is limited per person (10 starts in 10 minutes), counted in Postgres.
- Isolated database tests: one invoice under double taps and races; no billing on draft, sent, signed, withdrawn or
  cancelled contracts; balances through every order of paid, failed, returned, refunded and taken back; repeats and
  old-after-new messages; a check against an open and a processing payment; numbering under a race; frozen rows; roles.
- Unit tests: signature refused when wrong, old or altered; each Stripe state mapped; card limit at, under and over;
  both-or-neither keys; live key refused.
- Permission proof (integration): only signers read an invoice; crew, trade partners and other homeowners get nothing;
  office can't refund; nobody writes directly.
- Browser tests: Stage reached to a sent invoice; the homeowner's invoice; the Payments card; Money; recording a check;
  the confirming, processing, failed and paid states, driven by signed test messages. Stripe's own page isn't automated;
  Chris pays on it with Stripe's test bank and card on his phone.

**Acceptance (the blueprint's, less QuickBooks, which is 5C).** A homeowner pays a deposit by bank transfer in the
portal. It shows Processing, then Paid once Stripe confirms. Replaying the message, sending an old one after a newer one,
and recording a check each leave one invoice, one payment per actual receipt and the right balance.

## 12. Calls made in the design, for Chris to check

- Invoices start on hold for review until John switches them to automatic.
- No card payments until John sets the limit.
- Invoice numbers start at 1001.
- Every invoice is due the day it is sent. A dated one is made on its date, so sent automatically it is due that day; one
  held past its date isn't overdue the moment it arrives (settled in the plan, 28 Dec).
- Office can record and take back checks and cash; the owners are told of every take-back.
- Office can see Stripe's fees; homeowners, crew and trade partners never can.

## 13. Before the build

- The design is approved and the mockups are locked (28 Dec, `docs/design/2026-12-28-phase-5a-mockups/`): the Payments card, Record a payment and Refund, Money, Settings ·
  Payments, the portal's Payments panel, the invoice page with its states, and the invoice PDF.
- The plan: `docs/superpowers/plans/2026-12-28-phase-5a-payments.md`. No code before Chris approves it.
- From John, before go-live and not holding up the build: whether he wants card fees passed on (this one changes the
  design, so sooner is better), his largest card payment, and his own Stripe account.

## 14. Left to the builder

- Function names, the task split and exact wording within the house style.
- How long a Stripe page stays open (Stripe allows 30 minutes to 24 hours), and how often the cron asks about each payment.
