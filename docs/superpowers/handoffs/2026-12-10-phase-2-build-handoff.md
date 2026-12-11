# Handoff · 10 Dec 2026 · Phase 2 · Leads built, waiting on Chris's runs

Read `CLAUDE.md` first. This handoff supersedes `2026-12-10-phase-1-signoff-handoff.md`.

## Where things stand
- **Phase 2 is built** to spec `docs/superpowers/specs/2026-12-10-phase-2-leads-crm-design.md` and plan `docs/superpowers/plans/2026-12-10-phase-2-leads-crm.md`. Locked mockups: `docs/design/2026-12-10-phase-2-mockups/` (canvas https://claude.ai/artifact/PJZFF9dwXnhnmoQzyMJZc7).
- A fresh final review found 12 issues (1 critical, 4 important, 7 minor); all 12 are fixed, each with a test.
- **Verified in a Linux copy of the repo:** typecheck, lint, build, and `vitest` unit + isolated (72 files, 575 tests).
- **Not yet verified:** `npm run db:test` (Osborn Testing) and Playwright. The new screens have not been seen running yet. The build workspace cannot reach Supabase, so the first look is on Chris's phone and laptop.
- **Migrations 0022–0027 are new.** 0024 moves every job's address and pin onto a property and drops those columns from `jobs`. Next migration: 0028.
- `app/lib/database.types.ts` was edited by hand to match the migrations. Run `npm run db:types` after `db:push:test`; a formatting-only diff is fine if typecheck passes.

## What Phase 2 added
- **Data** (0022–0027):
  - the `office` file audience;
  - `customers` and `properties` (address + pin; `address_key` generated);
  - `jobs.property_id`, `customer_id` and `lead_id` (unique);
  - `leads`, `lead_activities`, `site_visits` and `company_lead_settings`;
  - `files.lead_id`.
  Every lead write goes through a security-definer function. `win_lead` makes one job, and a repeat returns the same job. Held homeowner invites. `raise_lead_reminders()` runs in the 5-minute outbound cron. Homeowner messages (visit confirmation, day-before reminder, proposal nudge) are built but off.
- **Screens:**
  - Leads tile on the rail (New tag on unread lead news); Leads and Site visits in the phone More sheet;
  - phone home: New lead, Next steps today and lead counts;
  - `/office/leads` (board; All / Mine / Lost);
  - `/office/leads/new` (quick add with customer and house matching);
  - `/office/leads/:id` (stage, next step, visits, customer, property, photos, activity, Win and Lose, Send invite);
  - `/office/site-visits`;
  - `/office/settings/leads` (owner and office edit).
  - The job panel links to its lead and says when a homeowner invite is held.
- **Photos** go straight to storage (`/api/files/sign-upload` → PUT → `/api/files/:id/ready`).
- **Tests:**
  - isolated: `office-audience`, `customers-properties`, `leads`, `win-lead`, `lead-reminders`, `review-fixes-phase2`;
  - integration: `leads`, `direct-upload`, new rows in `permission-proof`, `jobs.rls` and `outbound`;
  - e2e: `leads.spec.ts`;
  - fixtures: `tests/integration/support/leads.ts`.

## Chris's runs, in order
1. `npm run db:push:test` (0022–0027)
2. `npm run db:types`, then `npm run typecheck`
3. `npm run lint && npm test && npm run build`
4. `npm run db:test`
5. `npx playwright test leads new-projects job-panel job-map settings command-shell` (Phase 2 touches the job screens, nav and settings)
6. On the phone (Vercel preview after push), try each of these:
   - add a lead from the home's New lead button;
   - open it from Next steps today;
   - book a visit, and check Site visits shows it with Call and Directions;
   - Win → the job panel shows "From a lead" and the job sits on the map at the address.

## Decisions made during the build (all in the ledger `.superpowers/sdd/2026-12-10-phase-2-leads-crm/progress.md`)
See the final message of the build session for the full list of rulings, with what each costs if wrong.

## Open items
- **Phase 1:** real-email sign-in, Resend domain, `EMAIL_FROM`, Sentry, beam height (Phase 4). These are unchanged.
- **Homeowner messages:** switch them on only after the sending address is approved. Switching on also sends held homeowner invites.
- **Phase 2B (public website):** adds the request form, which creates leads through the same path. It also adds timeline and budget fields.
