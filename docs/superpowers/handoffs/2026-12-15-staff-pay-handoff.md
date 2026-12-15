# Handoff · 15 Dec 2026 · Staff pay and Add staff (migration 0037) done

Read `CLAUDE.md` first. Spec `docs/superpowers/specs/2026-12-15-staff-pay-design.md`, plan
`docs/superpowers/plans/2026-12-15-staff-pay.md`, locked mockups `docs/design/2026-12-15-staff-pay-mockups/` (design
canvas https://claude.ai/artifact/Je4bMLeKk3EMjEfh6BGMgh).

## Start here
1. **Nothing is waiting on 0037.** It is applied to Osborn Testing; Chris's `npm run db:test` and
   `npx playwright test tests/e2e/people.spec.ts` are green; committed and pushed as 5240942
   "Add owner-only staff pay and Add staff". The next migration is 0038.
2. **Carried over from the Phase 3A handoff** (`2026-12-14-phase-3a-handoff.md`), if not done yet: Chris's phone check
   of 3A on a Vercel preview, then the 3A sign-off row in the blueprint's decision history.
3. **Next piece of work: Chris's choice.** The planned next phase is Phase 3B, the homeowner side (sending, proposal
   page and PDF, expiry, acceptance, Win carrying the accepted proposal). It starts with design choices made with Chris
   before any build. Phase 2B (the public website) is being built separately in the OSBORN-RENOVATIONS-SITE folder.

## What was built (Chris, 15 Dec 2026)
- **Staff pay, owner only, at every layer.** The owner enters each staff member's real pay (Hourly, Daily, Weekly,
  Monthly, Yearly salary, Per job or contract):
  - in a Pay box on Invite when inviting a staff role;
  - on Add staff;
  - with Edit pay (Save pay, Clear pay) on People › Staff.
  Rows show "$37.00 an hour" or "uses the Crew rate ($25.00 an hour)". Office sees no pay, no Add staff, no Edit pay.
- **The real number rule.** `staff_pay_now(person, day)` answers the pay in force on a day; anything that needs what a
  person costs falls back to the role's labor rate when it answers nothing. Nothing calls it yet: Phase 10 job costing
  is the first caller (Phase 10 text unchanged, Chris). Estimates still price labor by role. Payroll stays in
  QuickBooks (no pay history screen).
- **Add staff (owner only).** Puts a staff member in without an invitation, no email sent; they are active at once
  (Chris) and sign in by email link. Staff shows NO SIGN-IN YET with Send sign-in email until they first sign in.
- **Data (0037).** `staff_pay` (dated entries, one per person per company day) and `invitation_pay` (kept apart because
  office reads invitations); no direct writes. Functions: `set_staff_pay`, `staff_pay_now`, `invite_staff_with_pay`,
  `add_staff_member`, `staff_never_signed_in`, `sweep_expired_invitation_pay` (cron). The `invitations_pay_follow`
  trigger drops pay on revoke or replace and moves it on accept (never over pay already recorded). Notification kind
  `staff_added`. `create_invitation` now checks for an existing account under its lock. Details in CLAUDE.md's
  "Staff pay and Add staff" rule.

## Review and checks
- Final whole-branch review (fresh reviewer): 0 Critical, 4 Important, 8 Minor, all fixed with tests.
- Here (Linux copy): typecheck, lint, `npm test` (93 files, 966 tests) and build all exit 0.
- Chris: `npm run db:test` and the People e2e spec green after 0037 was applied.

## Rulings made in the build (each cheap to change)
- `staff_pay_now` is owner only until Phase 10 decides how job costing calls it.
- Pay with an invitation goes through `invite_staff_with_pay`, which wraps `create_invitation_with_email`; invites
  without pay are unchanged.
- Pay can't be entered on an invitation to someone who already has an account; their pay is changed on People › Staff.
- Add staff's clean-up (delete the login if anything after it fails) is `addStaffWith(ports, input)`, unit-tested
  without Supabase. E2E tests record logins made by Add staff with `trackUser`.

## Notes for the next session
- Work in a cloud copy and run the isolated tests as an ordinary user (CLAUDE.md). Copy files back only after checking
  Chris's copy hasn't changed since it was read.
- No formatter config is committed: don't run Prettier over whole files.
