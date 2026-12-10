# Handoff · Osborn Renovations · Task 11: people, job panel, trade partners

**Date:** 9 December 2026, night · **Repo:** `cja86104/Osborn-Renovations-Primary` (local: `C:\Users\cjall\Desktop\Osborn-Renovations-Primary`)
**Read first:** `CLAUDE.md`, this file, then `docs/superpowers/handoffs/2026-12-08-role-screens-handoff.md` for how the work is done (VM mirror, sync, who runs what).

## Where things stand
- Spec: `docs/superpowers/specs/2026-12-09-people-jobs-trade-partners-design.md` (approved 9 Dec). Plan: `docs/superpowers/plans/2026-12-09-people-jobs-trade-partners.md`. Ledger (gitignored): `.superpowers/sdd/2026-12-09-people-jobs-trade-partners/progress.md` holds every Ruling and the final-review fixes.
- Tasks 1–8 done and their e2e specs passed on Chris's machine. Task 9: sign-off screenshots added; fresh final review done (no Critical, 5 Important, 13 Minor); every finding fixed (see the ledger's "Final" lines).
- Migrations: **0018 applied** to Osborn Testing. **0019 applied** (9 Dec, 21:32). **0020 (job notification links) applied** (9 Dec, confirmed 22:18). Next migration number: **0021**.
- Chris commits. Commits so far: d8407b6, 6b18761, 84ef2cf; Tasks 6–9 and the review fixes are uncommitted.

## What Task 11 delivered
- Jobs have an address and a map pin; the Command Center map shows every job but Complete as columns (Warranty short and teal) with a filter (All / Active / Upcoming / Warranty, remembered per device; on phones the filter sits in a strip above the map).
- Job panel `/office/jobs/:jobId` (layout B): details, edit with address and pin, Move pin, people on the job (add / remove), Invite, Delete (empty Pre-construction jobs only).
- Rail: Job map, New projects, Trade partners (Schedule 7, Money 5, Crew 7, Leads 2, Suppliers 10 join with their phases; Plans moves inside New projects in Phase 7; Archive is off the rail).
- New projects: New job form and the not-started list. Trade partners: Active / Not on a project / Removed, remove and add back, disable people, Invite person. People (account menu): staff roles and status, homeowners, open invitations with revoke, invite form.
- Notifications to the other owners and office: job created, trade partner added / removed / added back. Nothing for changes made with no signed-in person.

## Chris's steps for Task 11 (all done 9 Dec: 0019 and 0020 applied, db:test and e2e green, committed)
1. `npm run db:push:test` (applies 0019)
2. `npm run db:types`
3. `npm run typecheck`
4. `npm run db:test`
5. Stop `npm run dev`, then `npx playwright test tests/e2e/job-panel.spec.ts tests/e2e/people.spec.ts tests/e2e/trade-partners.spec.ts tests/e2e/new-projects.spec.ts`
6. `npx playwright test --grep @signoff` and compare `test-results\signoff\` with `docs\design\2026-12-09-task-11-mockups\`; every difference listed gets fixed.
7. Commit.

## Open notes
- E2E invitations go to Resend's test inbox (`delivered+osborn-<run>-<label>@resend.dev`); they show in the Resend dashboard as delivered test emails.
- Intermittent map→panel navigation seen once on desktop right after a sync into a running dev server; 5/5 reruns passed. Watch for it in full runs.
- Map town labels stay Noto Sans (no confirmed serif glyph font on OpenFreeMap).

## Next work (Phase 1 plan `docs/superpowers/plans/2026-12-07-phase-1-foundation.md`)
- **Task 12: done** (commit b66aa9f, 9 Dec). Installed app from company settings; icons only from the uploaded App icon (no monogram, Chris's call); opens at `/`. Same commit: show/hide password button (`PasswordInput`) and an always-visible scroll bar on the phone settings sections (`ScrollIndicator`). All checks and e2e green.
- **Phone lag (10 Dec):** cause found: Vercel functions in Washington, D.C. (`iad1`), Osborn Testing Supabase in Oregon (`us-west-2`), several cross-country trips per tap. Chris moved Vercel's Function Region to Portland (`pdx1`) and is checking it through the day. At go-live: production Supabase in `us-east-1`, Vercel back to `iad1`. Still to propose with before/after timing: an instant progress line on tap, and one sign-in check per request instead of one per screen layer.
- **Task 13 (start here, 10 Dec):** permission proof (`tests/integration/permission-proof.test.ts`), full verification run, iPhone check with Chris on a Vercel preview against Osborn Testing, Phase 1 report. Then stop for Chris's Phase 1 sign-off.
- Parked: direct-to-storage full-resolution photo uploads.
