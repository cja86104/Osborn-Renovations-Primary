# Phase 4 handoff · Contracts and e-sign (26 Dec 2026)

Spec `docs/superpowers/specs/2026-12-17-phase-4-contracts-design.md` (approved 17 Dec), locked mockups
`docs/design/2026-12-17-phase-4-mockups/`, plan `docs/superpowers/plans/2026-12-17-phase-4-contracts.md`. Built
natively, task by task, with no subagents (Chris). The standing rules are in `CLAUDE.md`: "Customers on jobs",
"Contract template", "Signing and contracts", "Homeowner contract screens" and "Office contract screens".

**Signed off by Chris on 27 Dec 2026** (blueprint decision history). 0048 is applied to Osborn Testing and `npm run db:test`
is green (Chris, 28 Dec 2026).

## What is built

- **Customers on jobs**: every job made on New projects has a customer, with the portal invite sent or held; the job
  panel's Customer card.
- **Contract template** (Settings · Terms, owner): the company's wording in sections, each optionally "Initial here"; every
  save is a new version, and contracts already sent keep theirs.
- **Prepare contract** (owner and office, jobs won from a lead): the price from the accepted proposal, or the version and
  options agreed in person; a payment schedule in dollars or percent that must add up to the price to the cent; dates,
  one to four homeowners, insurance and trade partners.
- **Send** freezes a revision, makes and stores its PDF with a SHA-256 fingerprint, and opens a signing link for each
  homeowner. Emails follow the homeowner-messages switch; Copy link always works.
- **The homeowner signs** at `/sign/<key>` → `/portal/contracts/<id>`: email-link sign-in, initials on marked sections and
  the warranty, then a typed or drawn signature. Replaced, withdrawn, cancelled and wrong-account states. Your contracts
  on the portal home.
- **An owner countersigns** last, on the same screen. The server then makes the executed PDF with the signing record
  (who, how, when, IP, device, fingerprints), and each homeowner gets that one file by email and in the portal.
- **Contract card** (job panel): who has opened and signed, Resend for one person, Revise, Withdraw, and once executed the
  signed PDF, deliveries, and Cancel (owner).
- **`contract_billing_open(job)`** is true only for an executed contract that isn't cancelled. Phase 5 asks it before
  requesting any payment.

## Migrations

| Migration | What | Osborn Testing |
| --- | --- | --- |
| 0042 | Customers on jobs, held job invites | Applied |
| 0043 | Contract template versions | Applied |
| 0044 | Signing engine and contracts | Applied |
| 0045 | The warranty is the last section, always initialed | Applied |
| 0046 | Resend to one person; `delete_job` knows contracts | Applied |
| 0047 | `delete_customer` finds a customer's history by index | Applied |
| 0048 | Homeowners signing at the same moment; unsent proposal PDF clean-up | Applied |

Next migration: 0049.

## Chris's steps to sign off

1. `npm run db:push:test` (applies 0048), then `npm run db:types`: expect no diff.
2. `npm run db:test`: the permission proof has a Phase 4 section, and `contract-pdf-sweep.test.ts` is new.
3. `npx playwright test tests/e2e/contract-office.spec.ts tests/e2e/contract-homeowner.spec.ts`. The full run on 26 Dec
   passed; since then one app file changed (`app/lib/contracts.server.ts`, the cron's PDF clean-up, which no screen uses).
   **Browser tests passed (Chris, 27 Dec 2026):** a new full run gave 464 passed and 3 failed on iPhone WebKit. Two were app
   bugs, now fixed (a project picked on the portal before the page was running was lost; the job form's address lookup
   waited for a reload of the whole page), and the reruns passed. Committed (a3f68ea).
4. Commit and push, then the phone check on the Vercel preview (blueprint acceptance), with two email addresses that aren't
   staff logins as the homeowners:
   - Settings · Terms: save a contract template with at least one section marked "Initial here".
   - On a won job, Prepare contract. Leave the payments a cent short: Send stays off. Make them add up, then send.
   - Open the first homeowner's link on a phone, initial, and sign by typing. The job's card says one has signed.
   - Revise and send again. The old link says the contract was replaced and can't be signed.
   - Sign the new revision as both homeowners, one typed and one drawn with a finger on an iPhone.
   - Countersign as the owner. The card says Executed, and both homeowners' portals and yours open the same signed PDF
     (the fingerprint on the card and in the signing record).
   - Cancel it as the owner: who agreed, why, and the settlement stay on the card.

## Before John's first real contract

- Apply 0042–0048 to the production project with the go-live steps (production is never touched by tooling here).
- John's own contract wording, approved by whoever he uses for that, saved in Settings · Terms, with "Initial here" on the
  scope of work (it is off by default). Still an open question in the blueprint: who approves the templates.
- Warranty terms, payment terms, insurer and policy number in Settings; a missing warranty leaves that section off.
- `PUBLIC_ORIGIN`, `EMAIL_FROM` and the production Auth redirect as confirmed on 17 Dec (3B). `/sign/<key>` uses the same
  settings.
- The homeowner-messages switch on, or each link copied by hand.

## Rulings made in the build (each in the ledger)

- The signing pages say the signed copy "will be here", not that it was emailed: emails may be held.
- The typed name starts empty; a drawn signature is recorded with the signer's name.
- No "Your contracts" item in the portal's navigation: the list is on Home, beside Your proposals.
- The signed-out page and the dialogs use the app's shared cream frames, not the dark ones drawn.
- New contracts start with every trade partner on the job ticked, and insurance ticked when it is set.
- The Contract card leaves out "Deposit can be requested" until Phase 5.
- A character no font has prints as "?"; nothing refuses to send (Chris, 26 Dec).
- If the executed PDF fails, the signatures stand, the contract stays signed and the 5-minute cron finishes it.

## Final review

A self-review by the author (no subagent, Chris's instruction) against the plan's Review Focus list; every item has a
test. It found and fixed two things, both with a test that failed first (0048):

- Two homeowners signing at the same moment: nobody told the owner it was ready to countersign.
- The unsent PDF clean-ups (contracts, and proposals since 3B) would have deleted a contract or estimate PDF filed on a job
  or shared by hand, an hour after it was added. No screen files one yet, so nothing was lost.

## Known issues

- Once, in the 27 Dec full run, the Cost library page didn't answer within 5 s on iPhone WebKit. It passed on the rerun with no
  change; the cause wasn't found.
- Once, "the job is pinned at its address even when the small map never loads" stayed on New projects after Create job
  (the dev server cancelled the job panel's code request). It passes alone and passed in the 26 Dec full run.
- With an empty dev-server cache (`node_modules\.vite` deleted, or after `npm ci`), the first page opened reloads once and can
  fail the first browser test. Run it again.
- `npm run test:clean-leftovers` doesn't remove cost library items or estimate templates an interrupted run left.

## Next

Phase 5 after sign-off: Payments and QuickBooks Online, with Quick jobs, per the blueprint. It starts with design choices
made with Chris before any build. Open questions it needs from John: his usual deposit and milestone structure, card
fees passed on or absorbed, and his QuickBooks Online account and accountant.
