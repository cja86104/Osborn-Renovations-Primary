# Phase 5A handoff · Getting paid on contracts (28 Dec 2026)

Spec `docs/superpowers/specs/2026-12-27-phase-5a-payments-design.md`, locked mockups
`docs/design/2026-12-28-phase-5a-mockups/`, plan `docs/superpowers/plans/2026-12-28-phase-5a-payments.md`. Built natively,
task by task, with no subagents (Chris). The standing rules are in `CLAUDE.md`: "Billing screens", "Payment ledger",
"Stripe", "Homeowner payment screens", "Refunds, returns and disputes" and "Money".

**Not signed off yet.** Built and waiting for the steps below. Nobody has paid on Stripe's page yet: every Stripe answer so
far is a stand-in in a test.

## What is built

- **Invoices**: one per contract payment, from 1001. The signing payment is billed when the contract is executed, a dated one
  on its date, a stage one when owner or office taps Stage reached. Held for review, or sent by themselves (Settings ·
  Payments). Each has a PDF, stored once.
- **Homeowners** see Payments on the portal home and each invoice's page, and pay the full balance on Stripe's page: bank
  transfer first, cards only up to the limit the owner sets.
- **Stripe**: a signed webhook, and a 5-minute check for anything a message missed. The state always comes from asking
  Stripe, never from the browser coming back.
- **Checks, cash and other** recorded by owner or office with a reference and a photo; taken back with a reason.
- **Refunds** by owners only. Returned bank payments and card disputes reopen the balance; a dispute won puts it back.
- **The job panel's Payments card** and **Money** (`/office/money`): what is owed, overdue, on its way and to review.

## Migrations

| Migration | What | Osborn Testing |
| --- | --- | --- |
| 0049 | Payment settings and invoices | Applied |
| 0050 | The payment ledger | Applied |
| 0051 | Refunds, returns and disputes | Applied |
| 0052 | Nothing more is due once a contract is cancelled | Applied |

Next migration: 0053.

## Chris's steps to sign off

Steps 1 to 4 are done (Chris, 29 Dec 2026, 1d96063); step 5 is left.

1. `npm run db:push:test` (applies 0052), then `npm run db:types`: expect no diff.
2. `npm run db:test`: the permission proof has a new invoices and payments section.
3. The full `npm run test:e2e`. Switch email off in Your account first, or every test job emails you.
4. Commit and push.
5. **Held for the meeting with John (28 Dec): the acceptance on a phone, in test mode.** Test accounts with their own
   email addresses, test bank and card details from Stripe, never real ones:
   - Pay a deposit by bank transfer: Processing, then Paid.
   - Pay one by card, under the limit set in Settings · Payments.
   - Resend one of those messages from Stripe's dashboard (Developers, Webhooks): nothing changes.
   - Record a check on another invoice.
   - Refund part of an online payment as an owner: it shows on the card, and the amount isn't due again.
   - Each leaves one invoice, one payment per receipt and the right balance.

## Before John's first real payment

- John's own Stripe account. The sandbox now belongs to Chris's login: transfer the account to John, who enters his own
  business, bank and identity details and turns on live payments himself. Chris stays on as a developer.
- In live mode: cards and ACH Direct Debit on, the logo and colors set, and Link as in the sandbox.
- A live webhook to `https://app.johnosbornrenovations.com/api/stripe/webhook`, typed exactly, with the same ten events:
  `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`,
  `checkout.session.expired`, `charge.refunded`, `refund.updated`, `refund.failed`, `charge.dispute.created`,
  `charge.dispute.updated`, `charge.dispute.closed`.
- `app.johnosbornrenovations.com` in DNS and Vercel, `PUBLIC_ORIGIN`, and the production Supabase Auth site URL and
  `/auth/callback` redirect.
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_MODE=live` in Vercel's production settings only, once production
  uses the production Supabase project. **Never set live mode while the deployment uses Osborn Testing.**
- Migrations through 0052 on the production project, with the other go-live steps.
- John's largest card payment in Settings · Payments (no cards until it is set), and whether invoices send themselves.
- The homeowner-messages switch on, or each invoice's link copied by hand.

## Final review

A self-review by the author (no subagent, Chris's instruction) against the spec and the plan's Review Focus. Every Review
Focus item has a test. It found one bug, fixed with a test that failed first (0052):

- A contract cancelled after part of an invoice was paid still counted the rest as owed and overdue for the office, on the
  job and on Money, with no way to pay, record or void it. The homeowner was already told nothing more was due.

Also added: View PDF on a cancelled contract's invoices, and `tests/isolated/payment-permissions.test.ts`, which fails if a
later invoice or payment function arrives open to people who shouldn't run it.

## Known limits

- Bank details typed by hand can take days to confirm, and that invoice can't be paid another way meanwhile (Stripe can't
  cancel it, up to 10 days).
- A bank payment made through Link reads Card.
- Check photos are JPG, PNG or WebP, not PDF. One uploaded but never recorded stays on the job.
- A dispute lost again after being won isn't recorded a second time.
- A refund in Stripe's own dashboard shows with the reason "Refunded in Stripe".
- Overdue is covered by unit and database tests, not a browser test: a sent invoice's due date never changes.
- Test runs email real owner and office accounts on Osborn Testing. Made-up addresses are never sent to (28 Dec).

## Next

5B, quick jobs, after sign-off, then 5C, QuickBooks Online. 5C needs from John: his QuickBooks Online account and
accountant.
