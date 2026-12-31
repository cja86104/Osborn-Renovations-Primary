# Phase 5B handoff · Quick jobs (29 Dec 2026)

Spec `docs/superpowers/specs/2026-12-29-phase-5b-quick-jobs-design.md`, locked mockups
`docs/design/2026-12-29-phase-5b-mockups/`, plan `docs/superpowers/plans/2026-12-29-phase-5b-quick-jobs.md`. Built
natively, task by task, with no subagents (Chris). The standing rules are in `CLAUDE.md`: "Quick jobs in the ledger",
"Quick job functions", "The quick job pay page", "Quick jobs in the office" and "Take payment".

**Not signed off yet.** Steps 1 to 3 below are done (Chris, 30 Dec 2026: both test runs green, committed as f6990f4); step 4 waits for John. Nobody has paid on Stripe's page yet: every Stripe answer so
far is a stand-in in a test.

## What is built

- **New quick job** (`/office/projects/quick`): what's wrong, customer, address, who's going, when, and a total if it's known.
- **Today** for crew: their quick jobs first, soonest first, with directions, the customer's number and Take payment.
- **Take payment**, for crew on that job and for the office: type the total, check it, show the code or copy the link, and
  watch it turn to Paid. With no signal it says it can't tell, and never shows an old answer as current.
- **The customer's page** (`/pay/<key>`): no login, one button, Stripe's page, then the receipt. It never says who they are.
- **The job panel's Quick job card**: when, who's going, the total and the payment; change the time or total, record or take
  back a check or cash, refund (owners), call it off.
- **Money** lists quick jobs with everything else. One left unpaid tells owners and office once, from 7 the next morning.

## Migrations

| Migration | What | Osborn Testing |
| --- | --- | --- |
| 0053 | Invoices without a contract, and paying by link | Applied |
| 0054 | Quick jobs: make, move, call off, the total, Today | Applied |

Next migration: 0055.

## Chris's steps to sign off

1. `npm run db:test`: the permission proof has a new quick jobs section.
2. The full `npm run test:e2e` (about an hour lately). Switch email off in Your account first, or every test job emails you.
3. Commit. A push is needed only for step 4, which runs on the Vercel preview.
4. **Held for the meeting with John: the acceptance on two phones, in test mode**, with Stripe's test cards, never real ones:
   - Office sets up a call from a phone in under a minute.
   - A crew person who isn't John opens it on Today, types the total and shows the code.
   - The customer's phone scans it and pays with a declined test card first (4000 0000 0000 0002): both phones say declined.
     Note what Stripe leaves on the page, which the build could only read from Stripe's types.
   - They pay with a working test card (4242 4242 4242 4242): both phones say Paid, and the job is Complete.
   - One payment with Apple Pay on an iPhone and one with Google Pay on an Android phone.
   - Change a total while the old code is on the other phone: the old one says it changed.
   - Put the crew phone in airplane mode while the customer pays: it can't tell, then says Paid when it is back.
   - Each leaves one invoice, one payment and the right balance, and the crew person sees no other money anywhere.

## Before John's first real payment

Everything in the 5A handoff's list, and:

- In John's live Stripe account, Settings, Payment methods, all five on: **Cards, ACH Direct Debit, Link, Apple Pay, Google
  Pay**. Quick jobs use only the card ones.
- Migrations through 0054 on the production project.
- `PUBLIC_ORIGIN` is what every code and link points at: check one on a real phone before the first call.
- The company phone in settings. Without it nothing offers to call the office.

## Final review

A self-review by the author (no subagent, Chris's instruction) against the spec, the mockups and the plan's Review Focus. Every
Review Focus item has a test. It found three things, all fixed:

- Take payment opened behind another tab could show its first answer as current until the next one came.
- New quick job sent with no signal replaced the page and everything typed. It now says so and keeps the form.
- The states arrived together with their panel, so a screen reader could miss "Paid". One line that is always there says them.

## Known limits

- The customer opening Stripe's page and walking away leaves "is paying now" on the crew screen for up to an hour. Show the
  code again and Change total both still work.
- The app's other forms still lose what was typed when they are sent with no signal, as before 5B.
- Finished jobs of every kind are off the crew's Today screen (Chris told, 29 Dec); a notification still opens one.
- **Not explained yet:** once, on 29 Dec, Send on a contract invoice answered "The invoice couldn't be sent" after 2 seconds on
  Osborn Testing. It passed on the rerun. The reason is only in the server's log ("Invoice <id> couldn't be sent."); it wasn't
  kept. Look there first if it happens again.
- **Osborn Testing is sometimes very slow** (a job page took 16 s on 29 Dec and 31.7 s on 28 Dec). Chris
  puts it down to other work running on his laptop during the tests (30 Dec); a run with the laptop left alone was green.

## Next

Phase 6, messaging first (Chris, 30 Dec 2026). 5C, QuickBooks Online, is parked until Chris meets with John. It needs from John: his QuickBooks Online account and accountant.
