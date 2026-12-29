# Phase 5B · Quick jobs · Design

Status: **approved by Chris** (29 Dec 2026, with checks and cash recorded by office, not crew). Follows Phase 5A (built; its sign-off waits for the test payments
with John). Blueprint: Phase 5 · Quick jobs (John's request, Chris 14 Dec 2026). Next migration: 0053.
Mockups locked 29 Dec 2026 (`docs/design/2026-12-29-phase-5b-mockups/`). Plan: `docs/superpowers/plans/2026-12-29-phase-5b-quick-jobs.md`.

## 1. Intent

John gets small calls, like a leaking sink, that don't deserve an estimate and a contract. A quick job is set up in one
short form, someone goes and fixes it, and the customer pays by card on their own phone before they leave. Most of the
time that someone isn't John (Chris, 29 Dec), so a crew person alone at the house must be able to do all of it.

## 2. Goals, non-goals, anti-goals

**Goals**
- One phone form: customer, address, what's wrong, who's going, when.
- The person going sees where to go, who to call and what's wrong, and can take the payment.
- The customer pays by card, Apple Pay or Google Pay with no login.
- The person at the house knows for certain, before leaving, whether it is paid.
- Quick-job money sits beside contract money on Money, in the same records, ready for QuickBooks (5C).

**Non-goals**
- Stored or suggested prices, line items, tax lines, tips, deposits, part-payments online, card readers.
- Trade partners taking payments. A portal login for the customer. The full calendar (Phase 7), the time clock (Phase 8).
- Turning a quick job into an estimate. If the call turns out bigger, office starts a lead for the customer.

**Anti-goals (a failure even if it works)**
- "Paid" on the screen before Stripe says so.
- A customer charged twice, or charged a total that was since changed.
- Crew seeing any other money: other jobs, contracts, fees, refunds or Money.
- A payment link that shows a stranger the customer's name, address or phone.

## 3. Decisions

| # | Decision | By |
| --- | --- | --- |
| 1 | No estimate or contract; one flat total typed per job; no stored prices | Chris, 14 Dec |
| 2 | Paid by card at the time, from a QR code or a link, on the customer's own phone | Chris, 14 Dec |
| 3 | Usually someone other than John is on the call, so crew take the payment | Chris, 29 Dec |
| 4 | The rest of the outline (form, QR and Copy link, Paid only from Stripe, a check or cash recorded by office, John's card limit not applied) | Chris, 29 Dec |
| 5 | Whoever is going is notified when the time changes or the job is called off; the customer's paid page has Print or save | Chris, 29 Dec (with the mockups) |

## 4. Approaches considered

- **A. A quick job's total is an invoice without a contract (recommended).** Same invoice numbers, payments, refunds,
  disputes, Stripe checks and Money screen as 5A. The cost: 5A's functions that assume a contract must each learn that an
  invoice can have none, with tests that contract invoices behave exactly as before.
- **B. Separate tables for quick payments.** Nothing in 5A changes, but there would be two definitions of a balance, two
  refund paths and two feeds for QuickBooks. Two versions of the money is how books go wrong.
- **C. Stripe Payment Links.** The least code. But a Payment Link can be paid more than once, lives in Stripe, and
  wouldn't follow the app's records.

## 5. What owner and office see and do

**New quick job**, on New projects beside New job:
- **Customer:** on file or new, the same as New job. No portal invite.
- **Address:** pinned on the map from the address, the same as New job. Required, since someone has to find it.
- **What's wrong:** one line, up to 120 characters ("Leaking kitchen sink"). It names the job and is what the customer
  sees they are paying for. Below it, optional details and crew notes, as on any job.
- **Who's going:** one or more active crew leads or crew, or nobody (John or office is going). They join the job and get
  the usual "You were added" notification.
- **When:** a date and time.
- **Total:** optional. Office can type it now, or whoever goes types it there.

It starts as Scheduled and shows on the map like any job. The job panel is the normal one with a **Quick job** card in
place of Contract and Payments: when, who's going, the total, and where the payment stands. From the card, owner and office
can take the payment themselves, change the time, record a check or cash, take one back, refund (owners only), or call the
job off.

**Money** lists quick jobs with everything else, marked Quick job. One left unpaid counts as owed, and as overdue the
next day.

## 6. What the person going sees and does

On **Today**, the job's card adds, for quick jobs only: when, the address (opens the phone's maps), the customer's name and
phone (tap to call), and **Take payment**. Crew leads and crew assigned to the job can use it; nobody else on the crew
side can.

**Take payment** (`/field/jobs/<id>/pay`; the same screen for owner and office):
1. Type the total, or see the one office set. The next screen shows it large and asks "Charge $185.00?" before any code
   appears.
2. The QR code, with the amount and what it is for, and Copy link to text it instead.
3. The screen follows along: Waiting, Customer is paying, **Paid** with the time, or Card declined, try again. A decline
   happens on Stripe's page, which stays open for another card, so the server reads it from Stripe and shows it; it isn't
   recorded as a failed payment.
4. **Change total** works until the customer pays. The old code stops working at once.
5. "Not paying by card?" says to call the office, who record the check or cash.

If the phone loses its signal, the screen says it can't tell whether the job is paid, and never shows an old answer as
current.

## 7. What the customer sees

The code opens `/pay/<key>` on their phone: the company's logo and name, "Leaking kitchen sink", $185.00 and **Pay by
card**. It then goes to Stripe's page, where Apple Pay or Google Pay shows on phones set up
for it, once both are turned on in Stripe (Settings, Payment methods; on in the sandbox since 29 Dec 2026). Coming back, the page says
Confirming, then Paid.

- The code opens our page and not Stripe's directly. A Stripe page closes after an hour, but a texted link has to work that
  evening. And phones fetch a texted link to preview it, which must never open a payment.
- The paid page is the receipt: company, date, what for, amount and number. The link keeps working. When the customer's
  email is on file, the receipt email from 5A goes too, under the homeowner-messages switch as today.
- The page never shows the customer's name, address, phone or email, since anyone holding the link can open it, and
  Stripe's page isn't given their email for the same reason.
- The paid page has Print or save.

## 8. Rules that keep the money right

1. **One live total per job.** Changing it voids the old invoice and makes a new one; an amount never changes in place.
2. **Changing or calling off closes Stripe's page first.** If the customer has just paid, the change is refused and the
   screen says Paid.
3. **The amount comes from the database.** The link's key only says which invoice.
4. **Everything in 5A §7 still holds:** one open Stripe page per invoice, only Stripe moves an online payment, repeats and
   old messages change nothing, received money is never edited.
5. **Cards only online, and John's card limit doesn't apply.** The limit is for large contract payments, and with none set
   it would block every quick job.
6. **Paid quickly enough to wait for.** The screen checks every few seconds. If Stripe's message is slow, the server asks
   Stripe itself instead of leaving someone standing in a kitchen.
7. **When it is paid, the job becomes Complete** and leaves the map. If it is refunded or the money is taken back, the job
   stays Complete and Money shows it.
8. **Tries are limited per link** (10 in 10 minutes), counted in Postgres.

## 9. Who can do what

| | Owner | Office | Crew going | Other crew, trade partners | Customer |
| --- | --- | --- | --- | --- | --- |
| Make a quick job, call it off | Yes | Yes | No | No | No |
| Type or change the total, show the code | Yes | Yes | Yes, that job | No | No |
| Record or take back a check or cash | Yes | Yes | No | No | No |
| Refund | Yes | No | No | No | No |
| See the total and whether it is paid | Yes | Yes | That job only | No | By the link |
| See fees, payment details, Money | Yes | Yes | No | No | No |

Postgres enforces every row, not only the screens. Someone taken off the job loses it at once.

## 10. Data (migration 0053 on)

- `quick_jobs`: one row per quick job: the job, when, called off (when, by whom, why). Its presence is what makes a job
  quick. The name, details, notes, address, customer and people stay where every job keeps them.
- `invoices`: the contract, revision and place in the schedule become optional **together**: all three for a contract
  invoice, none for a quick job's. A quick job's invoice has a link key (64 hex characters, never audited), is open from the
  start, is due that day, and has no PDF. At most one that isn't void per job.
- Payments, reversals, refunds and Stripe's messages are unchanged.
- 5A functions that reach through the contract and must handle none: `invoice_totals`, `lock_invoice`,
  `invoice_money_json`, `money_list`, `record_payment_state` and what it calls (`payment_arrived`,
  `void_if_contract_cancelled`), `queue_payment_emails`, `queue_refund_emails`, the invoice notifications,
  `record_offline_payment`, `take_back_payment`, `void_invoice`, `raise_overdue_invoices` and
  `homeowner_message_still_due`. The plan re-reads each one before changing it.
- New functions: make a quick job (one transaction with its customer, house, people and total), change its time, set its
  total, call it off, read it for the person going (address, customer's name and phone, when, total, state; nothing else),
  and, for the server key only, start and read a payment by link key.
- A job called off is Complete, tagged Called off, with its unpaid total voided. It is refused once money is received or
  on its way.
- Audit entries for `quick_jobs` and every total. Notifications: `payment_received` as in 5A, and `quick_job_unpaid` to
  owners and office the next morning, once. `quick_job_moved` and `quick_job_called_off` to the crew going.
- `delete_job` and `delete_customer` need no new path: a quick job with an invoice is a record to keep, and is refused.

## 11. Security and tests

- The link key is random and says nothing. A wrong one gets the same "not found" as a missing one. The page asks search
  engines not to list it and sends no address to other sites.
- One new package, for drawing the QR code, used on the server only.
- Isolated database tests: every existing 5A money test still passes unchanged; every row of §9; two totals set at once;
  changing the total against an open page and against a payment landing at the same moment; a person removed mid-payment.
- Unit tests: the `/pay` page shows no personal details; amounts typed oddly; the states' words; the code holds the right
  address.
- Browser tests: office makes one, crew takes the payment, a signed test message turns the screen to Paid; change the
  total; call off; the link after payment. Stripe's own page isn't automated.
- **By hand:** a test card scanned from one phone to another, added to the held test run with John.

**Acceptance.** Office sets up a call from a phone in under a minute. A crew person who isn't John finds the house, types
the total and shows the code. The customer pays with a test card without signing in, and the crew phone says Paid. There is
one invoice, one payment and the right balance, and the crew person can see no other money anywhere.

## 12. Calls made here, approved with the design

- Anyone going, crew lead or crew, can type the total and take the payment, because either may be there alone.
- Crew can't record a check or cash; office does, so whoever takes the money isn't the one who records it.
- Payment marks the job Complete.
- Calling a job off marks it Complete and tagged Called off, since jobs have no cancelled status.
- An unpaid quick job shows as overdue the next day and notifies owners and office once.

## 13. Before the build

1. Chris approves this design.
2. Mockups, locked before any code: New quick job, the Today card, Take payment and its states, the customer's page, the
   job panel's Quick job card, and the Money row.
3. The plan, approved by Chris. Native execution, no subagents.

## 14. Left to the builder

Function names, the task split, the QR package, how often the screen checks, and exact wording within the house style.
