# Handoff · 10 Dec 2026 · Phone speed, then Task 13

Read `CLAUDE.md` first. This handoff supersedes `2026-12-09-task-11-handoff.md` for what comes next.

## Where things stand
- Phase 1 Tasks 1–12 are done and committed. Last commits: `024a32c` (Task 11 notifications), `b66aa9f` (Task 12 installed app, show/hide password, phone settings scroll bar).
- Migrations 0001–0020 are applied to Osborn Testing. 0021 (job pin source) is written 10 Dec and awaits `db:push:test`. Next migration number: **0022**.
- The work below (phone speed) is **not yet committed**. Chris runs the checks listed under "Chris's steps", then commits.

## Phone lag (10 Dec): what was found
Chris reported every screen on the phone lagging badly after taps, on the Vercel deployment `https://osborn-renovations-primary.vercel.app` (not the dev server).

- **Root cause, a settings mismatch:** Vercel functions ran in Washington, D.C. (`iad1`), and Osborn Testing's Supabase is in Oregon (`us-west-2`). Every tap made several cross-country round trips, one after another, before the screen changed.
- **Fix (Chris, 10 Dec):** Vercel Function Region moved to Portland (`pdx1`), beside Osborn Testing. Chris is checking it on the phone through the day.
- **Go-live plan:** production Supabase created in N. Virginia (`us-east-1`), then Vercel's Function Region switched back to `iad1`. Keep the function region beside whichever database the deployment uses.
- **Not measured from here:** this session's network settings block `osborn-renovations-primary.vercel.app`, so there are no before/after timings in this handoff. Chris's phone is the measure.

## Code fixes made (uncommitted)
1. **One sign-in check per request** (`app/lib/auth/session.server.ts`):
   - Before: every loader in a request (area shell, screen, panel) ran `requireUser` separately. Each run made three trips to Supabase in a row: `getUser`, then `my_account`, then `getClaims`.
   - Now: `requireUser` keeps one promise per request object (`WeakMap<Request, …>`), so every loader in that request shares it.
   - It verifies the token with a single `getClaims()` and reads `amr` from the same claims. `getUser` is no longer called.
   - Per tap this is now one `getClaims` (no network trip when the project signs with asymmetric keys, one trip with the legacy shared secret) plus one `my_account`.
   - An expiring session is now refreshed once per request instead of once per layer, which also removes a possible refresh race.
   - Access is still decided by `my_account()` (disabled, removed company) and by Postgres RLS, unchanged.
   - Sharing relies on React Router passing the same `Request` object to every loader of one request; its server code does (`callLoaderOrAction` receives the query's request). If it ever didn't, each loader would simply check on its own, as before.
2. **Progress line** (`app/components/NavigationProgress.tsx`, `app/lib/navigation-busy.ts`, styles in `app/styles/app.css`, mounted in `app/root.tsx`):
   - A 3 px accent line along the top of the screen while a navigation or a form save waits on the server.
   - It respects the iPhone safe area. With reduced motion, the line shows without the sweep.

Tests:
- `tests/unit/session-once.test.ts`: 5 tests. Failed first (4 of 5), now pass.
- `tests/unit/navigation-busy.test.ts`: 3 tests. Failed first, now pass.
- `tests/e2e/navigation-progress.spec.ts`: holds the next screen's data and checks that the line shows, then goes away. Not yet run.

Mirror checks: typecheck 0, lint 0, `npm test` 429/429, build 0. Synced to the repo.

Docs updated: `CLAUDE.md` (regions, the sign-in check rule, progress line, latest handoff), `CONTRACTOR-OS-BLUEPRINT.md` decision history (10 Dec row).

## Results (10 Dec, Chris)
- Full e2e: 291 passed, 1 failed (job-panel crew removal timed out closing a browser window under load; its checks had passed). Re-run alone: passed.

## Chris's steps, in order
1. `npm run typecheck && npm run lint && npm test && npm run build` (all exit 0).
2. `npm run db:test`.
3. Stop `npm run dev`, then run the whole browser suite, because the sign-in check runs on every page: `npm run test:e2e`.
4. Commit.
5. Redeploy on Vercel if you haven't since moving the region, then try the phone. Report how it feels.
6. Optional, Supabase dashboard → Osborn Testing → JWT Keys: if the project still uses the legacy JWT secret, moving to the new asymmetric signing keys lets `getClaims` verify without a network trip. Ask before switching; it affects every session.

## Next work
- **Task 13** (Phase 1 plan `docs/superpowers/plans/2026-12-07-phase-1-foundation.md`, last task of Phase 1):
  1. `tests/integration/permission-proof.test.ts`: the spec §6.7 permission matrix, run with fresh identities against the database and storage directly.
  2. Full verification run.
  3. iPhone check with Chris on the Vercel deployment against Osborn Testing: staff password sign-in, homeowner and trade partner email links, each sees only their own data, add to Home Screen and reopen signed in.
  4. Phase 1 report at `docs/superpowers/reports/2026-12-phase-1-report.md`.
  5. Stop for Chris's Phase 1 sign-off.
- Ledger: `.superpowers/sdd/2026-12-07-phase-1-foundation/progress.md` (gitignored). Task 12 is complete there; the phone-speed lines follow it.

## Working notes for the next session
- The workspace is a mirror at `$HOME/work/osborn` on Chris's computer, synced into the repo by `$HOME/work/sync.sh`. The sync excludes docs, the blueprint and CLAUDE.md: edit those in the repo directly, then copy CLAUDE.md into the mirror. Run the build before every sync.
- Chris runs every Supabase command and every e2e run; give him the exact commands in order.
- Don't run prettier on route files: the repo isn't formatted with it and it rewraps whole files.
