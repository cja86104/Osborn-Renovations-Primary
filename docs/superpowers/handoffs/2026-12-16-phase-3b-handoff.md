# Phase 3B handoff · Proposals (16 Dec 2026)

Spec `docs/superpowers/specs/2026-12-15-phase-3b-proposals-design.md` (approved 15 Dec), locked mockups
`docs/design/2026-12-15-phase-3b-mockups/`, plan `docs/superpowers/plans/2026-12-15-phase-3b-proposals.md`.
Built natively, task by task, with no subagents (Chris). The standing rule is "Proposals (Phase 3B, 0038–0041)" in
`CLAUDE.md`.

## What is built

- **Send to homeowner** (lead panel's Estimate card; the builder's saved version links to it): homeowner email, one
  price per option or every line with its price (default from Settings · Leads), payment schedule, approximate start and
  length, expiry date (today plus the Settings days), Preview drawn from the version. Send freezes it, renders the PDF
  and opens it; the email is held while homeowner messages are off.
- **Proposal card** (lead panel): status (Sent, Opened, Accepted, Declined, Expired, Replaced, Withdrawn), times, the
  decline reason and questions; Copy link, View PDF, Send email, Withdraw (asks first), Revive with a new date once
  expired.
- **The homeowner's proposal** at `/proposal/<key>` → `/portal/proposals/<id>`: email-link sign-in, the wrong-account
  page, pick options with a live total, Accept (tick and typed name), Decline with a reason, Ask a question, Download
  PDF, and the expired, replaced and withdrawn states. Your proposals on the portal home, for a homeowner with no job too.
- **Win**: carries the accepted proposal and its picks onto the job; with proposals sent and none accepted it asks which
  one was agreed in person and the option in each section, and records it as accepted in person by the signed-in person.
  The job panel's Estimate card then shows that version, its picks and the accepted total.
- **Settings · Leads**: Show homeowners (default price view) and Proposals expire after (1 to 180 days).
- **Privacy**: no cost, markup, margin or overhead anywhere a homeowner can reach, and never the estimate's notes
  (office only, Chris 16 Dec, migration 0041). The four proposal tables are owner and office only; the permission proof
  now covers them.

## Migrations

| Migration | What | Osborn Testing |
| --- | --- | --- |
| 0038 | Proposals: tables, send, homeowner functions, Win in person, delete_customer, email template | Applied |
| 0039 | One JSON builder for homeowner and office; PDF sweep split | Applied |
| 0040 | The JSON carries the PDF's file id | Applied |
| 0041 | Estimate notes stay off proposals | **To apply** |

Next migration: 0042.

## Chris's steps to sign off

1. `npm run db:push:test` (applies 0041), then `npm run db:types`: expect no diff.
2. `npm run db:test`: the permission proof has a new Phase 3B section (every role against the four tables and the
   proposal functions, a homeowner who isn't the recipient, and the PDF).
3. The full `npm run test:e2e` (portal and office layouts changed). Start `npm run dev` in its own window first and
   watch it: Playwright reuses it, and if Vite prints "new dependencies optimized" mid-run, send the line (see Known
   issues).
4. Go-live check (Vercel production settings, before any homeowner gets a real link):
   - `PUBLIC_ORIGIN` is the production address. Every proposal email link, Copy link and the sign-in link sent from
     the proposal page are built from it (`/proposal/<key>`, `/auth/callback?next=/proposal/<key>`).
   - Supabase (production project) Auth → URL Configuration: the Site URL is that address and the redirect URLs allow
     `<PUBLIC_ORIGIN>/auth/callback` with its `next` query. Without it the homeowner's sign-in email lands on the wrong
     site (on Osborn Testing it is set to local, as Chris noted on 15 Dec).
   - `EMAIL_FROM` is the sender John wants homeowners to see (now `John Osborn <chris@allencodeco.com>`, 14 Dec).
5. Phone check on a Vercel preview (blueprint acceptance): build a three-option kitchen estimate from assemblies, save
   a version, Send to homeowner; open the link on a second phone as the homeowner, sign in by email link, choose an
   option and accept; the office sees Opened, then Accepted with the picks; Win carries that exact proposal, and the
   job's Estimate card shows the accepted version and total.
6. Commit and push.

## Rulings made in the build (each in the ledger)

- One Send form, on the lead panel; the builder's version view links to it (`?send=<version>`).
- Preview is drawn from the saved version in the sheet; terms and license numbers are added at send time and the
  preview says so.
- A held proposal email is sent from the card's Send email, not automatically on a Settings · Leads save (an old held
  proposal may have expired or been replaced by then).
- View PDF for owner and office is `/office/proposals/:id/pdf`, a five-minute signed link like the homeowner's.
- The proposal page keeps its choices and buttons disabled until it runs in the browser, so a tap made before then is
  not lost.
- `vite.config.ts` pre-bundles the shell's packages (sonner, radix-ui, class-variance-authority, clsx, tailwind-merge):
  on a cold start the dev server found them late and reloaded every open page mid-test.

## Known issues

- **A second mid-run rebuild in the dev server.** In one full run the people page switched package builds mid-test
  (two copies of React). The five packages above removed the cold-start cause; a second trigger could not be
  reproduced in the cloud workspace. Vite's own window names it.
- **job-panel "removing a crew member…"** can hang closing the crew's second browser window after every check has
  passed (also seen 10 Dec); it passes alone.
- The final review was a self-review by the author (no subagent, Chris's instruction), against the plan's Review Focus
  list; every item has a test.

## Next

Phase 4 after sign-off: Contracts and e-sign, per the blueprint.
