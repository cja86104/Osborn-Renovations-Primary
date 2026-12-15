# Handoff · 15 Dec 2026 · Phase 3A estimating built and tested

Read `CLAUDE.md` first. Spec `docs/superpowers/specs/2026-12-14-phase-3a-estimating-design.md`, plan
`docs/superpowers/plans/2026-12-14-phase-3a-estimating.md`, locked mockups `docs/design/2026-12-14-phase-3a-mockups/`.

## Start here
0. **Apply 0036** (Chris, 15 Dec): a cost code's "What goes in it". Run `npm run db:push:test`, then `npm run db:types` (expect no diff), then `npm run db:test` and `npx playwright test tests/e2e/cost-library.spec.ts`.
1. **Phone check on a Vercel preview** (Chris), the 3A acceptance:
   - build a three-option kitchen estimate from assemblies;
   - save two versions, then reopen the first and check it is unchanged;
   - win the lead and see the estimate on the job panel.
2. **Committed and pushed** (Chris): b6fc035 "Build Phase 3A estimating screens" is on origin/main. Only this
   handoff and CLAUDE.md are uncommitted.
3. **Sign off 3A** (Chris): add the acceptance row to the blueprint's decision history and set 3A to accepted.
4. **Next piece of work: Phase 3B**, the homeowner side (sending, proposal page and PDF, expiry, acceptance, Win
   carrying the accepted proposal). It starts with design choices made with Chris before any build. Phase 2B (the
   public website) is being built separately in the OSBORN-RENOVATIONS-SITE folder.

## Where things stand
- **Migration 0035** (cost library, estimates with draft and frozen versions, templates, Win, delete_customer) is
  applied to Osborn Testing. 0036 (cost code description) is written; the next migration is 0037.
- **Screens:**
  - Cost library (account menu; More on phones), with a kind filter, template rename and delete;
  - the estimate builder, phone first with the desktop layout from the BuilderDesktop mockup;
  - the Estimate card on the lead panel and on the job panel.
- **Final whole-branch review:** 0 Critical, 9 Important, 14 Minor, all fixed.
- **Fixes from Chris's e2e runs (14–15 Dec):**
  - The builder no longer rebuilds itself when the page reloads after a save, which had wiped text typed in that
    moment. It takes in the stored draft with `draftOnReload` (unit-tested).
  - The Show archived checkbox ticks at once.
  - The phone Versions button has a fixed name ("v1, open versions").
  - Test fixes: exact labels, the visible copy of lines that are drawn twice (phone and desktop), and waiting for saves
    to land before moving on.

## Checks
- Here (Linux copy): typecheck, lint, `npm test` (89 files, 907 tests) and build all exit 0.
- Chris: `npm run db:test` 19 files, 200 tests passed; the e2e specs pass after the fixes.

## Notes for the next session
- Work in a cloud copy and run the isolated tests as an ordinary user (CLAUDE.md). Copy files back only after checking
  Chris's copy hasn't changed since it was read.
- No formatter config is committed: don't run Prettier over whole files (it reformats lines that weren't touched).
- The final review and every ruling with its cost-if-wrong are recorded in the git-ignored ledger
  `.superpowers/sdd/2026-12-14-phase-3a-estimating/progress.md`, in the cloud copy only.
