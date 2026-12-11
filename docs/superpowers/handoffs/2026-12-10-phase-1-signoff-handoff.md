# Handoff · 10 Dec 2026 · Phase 1 signed off, Phase 2 next

Read `CLAUDE.md` first. This handoff supersedes `2026-12-10-phone-speed-handoff.md`.

## Where things stand
- **Phase 1 is signed off** (Chris, 10 Dec 2026, 18:23) at commit `1ac88b9`. Report: `docs/superpowers/reports/2026-12-phase-1-report.md` (status, acceptance, device evidence, test counts, values chosen, open items). A spreadsheet of the same status: https://claude.ai/artifact/3xCSvn2kvzeEJ41MKFpkLa.
- **One acceptance item is open by Chris's decision:** sign-in from a real emailed link (homeowner and trade partner). On hold until John Osborn approves the sender address. Do not set up or test it until Chris says so.
- Migrations 0001–0021 are applied to Osborn Testing. **Next migration: 0022.**
- Last counts (Chris, 10 Dec): `npm test` 482 passed; `npm run db:test` 180 passed (17 files); full `npm run test:e2e` 310 passed, 32 skipped, 4 failed on new-test faults, then `job-panel.spec.ts` alone 40 passed after test-only fixes; typecheck, lint, build pass.
- Uncommitted at handoff: the report's sign-off line, the Phase 1 plan note, the blueprint decision row, CLAUDE.md's pointer to this handoff, and this file. Chris commits.

## What changed on 10 Dec (all committed by `1ac88b9`)
- Task 13: `tests/integration/permission-proof.test.ts` (spec §6.7 matrix, fresh identities, every refusal paired with a control).
- Map view kept being wiped: `company-map.rls.test.ts` now saves and restores the company map view.
- Pin picker loop on pinned jobs fixed (`MapPicker` keyed by numbers, not the object).
- Phone bar: Home | New projects | More; no Job map item on phones at all.
- Job pins come from the address: spec `docs/superpowers/specs/2026-12-10-job-address-pin-design.md`, plan `docs/superpowers/plans/2026-12-10-job-address-pin.md`, migration 0021 `jobs.site_pin_source`, `app/lib/geocode.server.ts` (US Census Geocoder, server only), `/api/geocode` (owner and office). Fresh review done; all ten findings fixed. Rule 2 (Chris): a stored pin with a known source is kept while the address is unchanged.
- 3D map redrawn to the locked mockup: job light beams with pulsing ground rings in status colours, HQ pin with a ground glow, sizes in screen pixels (`app/lib/map/columns.ts`), so jobs 100 miles apart stay visible. No auto-fit (Chris).
- Homeowner home: a notification row that would only reshow the current screen opens Notifications (`app/lib/notification-link.ts`).
- Website plan note: Osborn's public site palette is built around greys ("Osborn grey"), set through brand colors (blueprint Phase 2B, decision row).
- CLAUDE.md: e2e policy (full run only at phase sign-off, before a production deploy, or after shared-code changes; otherwise targeted specs); test notifications briefly reaching real accounts is accepted.

## Open items (from the report)
1. Real-email sign-in (on hold): Resend as Supabase Auth custom SMTP on Osborn Testing (`smtp.resend.com`, port 465, user `resend`, password = API key), Magic Link and Confirm signup templates linking to `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email`, Site URL and Redirect URLs for `https://osborn-renovations-primary.vercel.app/**` and `http://localhost:5173/**`, Vercel `PUBLIC_ORIGIN`, `RESEND_API_KEY`, `EMAIL_FROM`, `CRON_SECRET`.
2. Resend domain verification for `johnosbornrenovations.com` (SPF, DKIM).
3. Sender address (`EMAIL_FROM`) — John.
4. Sentry DSN — not set up.
5. Job map beam height: spec says contract value (Phase 4); Chris said "money down" — settle in Phase 4.

## Next work: Phase 2 · Leads and CRM
Blueprint `CONTRACTOR-OS-BLUEPRINT.md` → "Phase 2 · Leads and CRM": intake (public request form, office adds by hand), pipeline stages (New → Won/Lost with reason), site visits on the owner's calendar with homeowner confirmation and reminder, follow-up reminders and proposal nudges (count in settings), customers with several properties and jobs, lead source on every lead, and atomic lead → job conversion with a unique conversion key. Acceptance: intake shows its owner and next action, reminders fire, two conversions of the same lead make one job with its property, photos and memberships.
- Phase 2B (public website) is separate in the blueprint and hosts the native intake form. **Chris, 10 Dec: the website is a serious custom-designed site to his own design ideas, not the blueprint's basic site; every design choice is made with him before it is built.** Phase 2's public intake form must therefore not lock in a look for the website.
- The Command Center rail's Leads tile (2) arrives with Phase 2 (`app/lib/auth/nav.ts`; locked mockup).
- Start the superpowers way: brainstorming → a Phase 2 spec in `docs/superpowers/specs/` → Chris's approval → a plan in `docs/superpowers/plans/` → build task by task, stopping at checkpoints. Ask Chris before guessing anything the blueprint leaves open (stage timing for reminders, nudge count, calendar provider for site visits, SMS vs email for homeowner confirmations — email is on hold).

## Working notes for the next session
- Only the repo folder `Osborn-Renovations-Primary` is connected; the `$HOME/work/osborn` mirror is not reachable. Work in the repo directly.
- This shell can run `npx eslint` and `npx tsc --noEmit`, but not `npm run typecheck` (route typegen), `npm test`, `npm run build` or vitest: `node_modules` holds Windows binaries (rollup). It cannot reach Supabase or Census. Chris runs every test, Supabase command and e2e run; give him exact commands in order.
- A new route's `./+types/<route>` file exists only after Chris's typecheck; to check it here, swap in `ActionFunctionArgs`/`LoaderFunctionArgs` from `react-router` for one `tsc` run, then restore.
- Pure modules can be exercised with Node's type stripping and a small resolve hook for extensionless imports (kept outside the repo in `$HOME/scratch`).
- React Router fetchers post to `<route>.data` (e.g. `/api/geocode.data`): match `**/route*` in Playwright.
- Chris's phone is often signed in as his own owner account `chris@allencodeco.com` (added 10 Dec); `review:accounts` makes throwaway accounts.
- Tests share Osborn Testing with the Vercel deployment: any test that changes a setting must save and restore it.
