# Handoff · 14 Dec 2026 · Phase 3A estimating built

Read `CLAUDE.md` first. Spec `docs/superpowers/specs/2026-12-14-phase-3a-estimating-design.md`, plan
`docs/superpowers/plans/2026-12-14-phase-3a-estimating.md`, locked mockups `docs/design/2026-12-14-phase-3a-mockups/`.

## Start here
1. **Apply 0035 to Osborn Testing** (Chris): `npm run db:push:test`, then `npm run db:types` (expect no diff).
   Then in the SQL editor: `select has_table_privilege('service_role', 'public.estimate_version_lines', 'insert');`
   should say `false`.
2. **Database tests**: `npm run db:test` (the permission proof now covers every 3A table and function).
3. **Browser tests**: the full `npm run test:e2e` (phase sign-off). The new and changed specs are
   `cost-library`, `estimate-builder`, `leads` and `job-panel`; none of them has been run yet.
4. **Phone check on a preview** (3A acceptance):
   - build a three-option kitchen estimate from assemblies;
   - save two versions, then reopen the first and check it is unchanged;
   - win the lead and see the estimate on the job.
5. **Commit and push** (Chris), then sign off 3A. The next phase is 3B: sending, the proposal page and PDF, and acceptance.

## What was built
- **Migration 0035** adds:
  - the cost library: cost codes, items, assemblies;
  - estimates with a draft and frozen versions;
  - templates;
  - Win carries the estimate to the job;
  - `delete_customer` removes estimates.
- **Screens:**
  - Cost library (account menu, or More on phones);
  - the estimate builder, phone first, with a desktop layout;
  - the Estimate card on the lead panel and on the job panel.
- **Final whole-branch review: 0 Critical, 9 Important, 14 Minor.** Every finding is fixed. The ledger lists each fix
  and each ruling (`.superpowers/sdd/2026-12-14-phase-3a-estimating/progress.md`, which is git-ignored).

## Checks run here (Linux copy, isolated tests as an ordinary user)
`npm run typecheck`, `npm run lint`, `npm test` (89 files, 904 tests) and `npm run build` all exit 0. The builder,
library and Estimate cards were rendered offline at 375 px and 1440 px with no sideways scrolling. Brand colours don't
show in that render.

## Not verified here
- Anything that needs Osborn Testing: `db:test`, Playwright and `test:clean-leftovers`.
- `test:clean-leftovers` needs `TEST_SUPABASE_PUBLISHABLE_KEY` in `.env.local` when it finds test customers.
