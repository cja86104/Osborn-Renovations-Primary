# Handoff · Osborn Renovations · After the role screens redesign

**Date:** 8 December 2026, night · **Repo:** `cja86104/Osborn-Renovations-Primary` (local: `C:\Users\cjall\Desktop\Osborn-Renovations-Primary`)
**Read first, in this order:**
1. `CLAUDE.md`, including the **Design system (locked mockups)** section.
2. This file.
3. `docs/superpowers/handoffs/2026-12-08-third-party-review-handoff.md`, for review sections 1–4 and how review work is done.
4. `docs/superpowers/specs/2026-12-08-role-screens-redesign-design.md`. Its §5 maps every mockup element to the phase that delivers it.
5. `docs/superpowers/specs/2026-12-07-osborn-platform-and-foundation-design.md` and `CONTRACTOR-OS-BLUEPRINT.md`, as each task needs them.

**Ledgers** (gitignored, on Chris's disk):
- This work: `.superpowers/sdd/2026-12-08-role-screens-redesign/progress.md`. Every `Ruling:` and every final-review fix is recorded there.
- Phase 1: `.superpowers/sdd/2026-12-07-phase-1-foundation/progress.md`.

## Where things stand
- **Last commit: `4e93145`** ("Harden access, audit, and notifications"). Review sections 1–4 are in it, plus migrations 0011–0015.
- **The role screens redesign is uncommitted** (about 89 changed or new files). Chris commits it himself.
- **Everything is green on Chris's machine:** `db:test`, typecheck, lint, `npm test`, build, and the full `test:e2e` run on both projects. Migrations **0016 and 0017 are applied** to Osborn Testing.
- **Next migration number: 0018.**

## What the redesign did (8 Dec 2026, evening)
Chris locked five mockups in `docs/design/2026-12-08-locked-mockups/`: `command-center.png`, `homeowner-portal.png`, `trade-partner-portal.png`, `crew-field-phone.png` and `sign-in.png`.
- **Rule:** every screen must end up looking like its mockup. Anything whose data belongs to a later phase arrives with that phase, exactly as drawn. Never use a placeholder, "coming soon" or a disabled tile.
- **Do not change the cut corners.**

### Areas
| Area | Who | Shell |
|---|---|---|
| `/office` | owner, office | Command Center (dark) |
| `/portal` | homeowner | Dark portal |
| `/sub` | sub | Dark trade partner portal |
| `/field` | crew lead, crew | Daylight |

- The rules live in `app/lib/auth/areas.ts`.
- Each layout calls `requireArea` (`area-guard.server.ts`). Someone from another area goes to the same page in their own area (notifications, account) or to their home.
- `requireRole` also redirects people from another area. Office on an owner-only page still gets 403.
- Notifications and account pages are shared across areas via `areaPages()` in `app/routes.ts`.

### Navigation
- `navItemsFor(role)` gives the rail and phone-bar tiles, one per delivered phase screen.
  - Command Center rail as the phases arrive: Job map (1), Schedule (7), Money (5), Crew (7), Leads (2), Plans (7), Suppliers (10), Archive (12).
- `menuItemsFor(role, { hasUnread })` gives the account menu: Notifications, Account, Settings (owner only), Sign out. It opens from the initials circle (`AccountMenu`).
- On the Command Center phone layout the bottom bar is Home, Job Map and More (`MoreSheet.tsx`). Schedule and Team join it in Phase 7.

### Screens
- **Command Center:**
  - Title bar: "Command Center" in italic Playfair, wordmark centered, 12-hour clock with the date, account circle.
  - Home panels: Notifications, Recent Jobs (status badges) and Job Status. Today and Team come back in Phases 7–8 with real content.
  - Map: terrain relief (AWS Terrain Tiles, attribution shown, fails silently), HQ pin, north arrow, mile scale.
- **Homeowner portal:** the job name as the heading, a status badge, a project switcher (`?job=`, Zod-checked), "Contact the office" (company phone and email), Notifications.
- **Trade partner portal:** the trade in the title bar when set, one panel per job, contact, Notifications.
- **Field "Today":** the date, job cards, and the crew lead's phone for crew (via `job_contacts`). Side rail on desktop.
- **Sign-in:** the company's sign-in picture and wordmark on navy beside a paper form. Email link first; "Staff password sign-in" (`?method=password`).

### Look, brand and database
- **Look:** headings and panel titles in Playfair Display (Chris's pick). Status tones follow the mockup (`jobStatusTone`, `StatusBadge`).
- **Brand art** lives in company settings, never in code:
  - Logo for light screens, logo for dark screens, app icon, sign-in picture.
  - The owner uploads them in Company settings → Brand art (`saveBrandAsset`).
  - The shells read them with `getBrand()`. A missing slot falls back to the company name in the wordmark style.
- **0016 (brand assets and areas):**
  - The three new brand slots.
  - `company_public` gains `*_path` columns: public-site, ready files only, via `public_site_path`.
  - Adopted art is protected from the discard rule.
  - "Added to a job" notifications link to the member's own area (`home_path_for`).
- **0017:** grants EXECUTE on `public_site_path` to anon and authenticated. A view checks the functions it calls as the reader, so the sign-in page and signed-in users need this.

## Chris's next steps (in progress)
1. Upload the brand art in Osborn Testing, Company settings → Brand art. The files are in `docs/design/2026-12-08-locked-mockups/`. Chris has approved the wordmark.
   - Company logo → `osborn-wordmark-navy.png`
   - Logo on dark backgrounds → `osborn-wordmark-tan.png`
   - App icon → `osborn-icon.png`
   - Sign-in picture → `osborn-sign-in-picture.jpg` (a 0.7 MB JPEG of Chris's 1600 × 2000 house drawing)
2. Run `npx playwright test --grep @signoff`. It screenshots every area home and the sign-in page into `test-results\signoff\`. Compare them with the locked mockups. **Every difference Chris lists gets fixed.**
3. Commit.

## Open notes from the redesign (decided, see the ledger)
- Map town labels are Noto Sans, not the mockup's serif. Nobody could confirm that OpenFreeMap serves a serif glyph font. Switch if one is confirmed.
- The mile scale sits bottom-left, because MapLibre controls go in corners.
- The app icon is saved but not rendered anywhere until Task 12 (PWA).
- The paper and light-tan theme shades in `app/styles/app.css` stay as product tokens. Only `brand_primary` and `brand_secondary` come from settings.

## Next work after the commit (Phase 1, plan `docs/superpowers/plans/2026-12-07-phase-1-foundation.md`)
- **Task 11: people, invitations and job membership screens.**
  - Include the owner and office **remove / add-back controls for sub companies**: 0013 statuses `active`, `inactive`, `removed`. Removed means cut off; adding back restores the memberships.
  - People goes in the account menu or rail per the mockups. Check the design spec map before adding a nav item.
  - The e2e tests sign in homeowners and subs with `signIn()` (email link) in `tests/e2e/support/auth.ts`.
- **Task 12: PWA manifest and icons.** Use `icon_file_id` (the app icon slot) and fall back to the monogram (spec §6.6).
- **Task 13:** permission proof, the iPhone check and the Phase 1 report.
- **Parked:** direct-to-storage full-resolution photo uploads ("approach A"). This also covers the 25 MB upload route and the rule that only the server creates derivatives.
- **At production commissioning:** the off-site backup job.

## How the work is done here
- **Workspace:** edit in the device VM mirror `$HOME/work/osborn` and run the checks there. Then run `$HOME/work/sync.sh`, which rsyncs to the repo.
  - The sync excludes `node_modules`, `build`, `.react-router`, `.env*`, `.git`, `app/lib/database.types.ts`, `.superpowers`, `*.zip`, `CONTRACTOR-OS-BLUEPRINT.md`, `docs`, `test-results` and `playwright-report`.
  - Edit docs, the blueprint and ledgers directly in the repo. **Copy CLAUDE.md back to the mirror after editing it in the repo,** or the next sync overwrites it.
  - Copy new migrations to the repo explicitly.
  - Add stand-in types to the mirror's `database.types.ts` until Chris runs `db:types`.
- **Checks:** `npm run typecheck && npm run lint && npm test && npm run build` must all pass before handing back.
  - `npm test` includes the isolated Postgres tests, which can run in the VM.
  - **Isolated tests must also read as the app's roles** (`connectAs`, plus `set role anon`), not only as superuser. 0017 was the lesson.
- **Chris runs** every Supabase command (`db:test`, `db:push:test`, `db:types`) and every e2e run. Give him the exact commands in order, and list every expected pre-push failure accurately.
  - Single-file e2e: `npx playwright test tests/e2e/<file>.spec.ts`.
- **Workflow:** superpowers.
  - brainstorming, then writing-plans, then executing-plans (native, with one fresh reviewer at the end).
  - Use receiving-code-review for review findings. TDD always.
  - A reviewer subagent cannot reach the device. Stage a review package first: `git diff` plus new files, written to the plan's `.superpowers` folder and staged with `device_stage_files`.

## Standing rules (from Chris and CLAUDE.md)
- Chris commits and pushes. Never create a branch, never commit, never push.
- Never guess. Read the files and report only what they show. Ask when something is unclear.
- No `@ts-ignore`, `as any`, `eslint-disable` or `ignoreBuildErrors`. No mock data or placeholders. Zod on every input.
- Production `cggyplbjclillyggwuts` is never touched. Osborn Testing is `xyxmvyqemvuffzfceodn`.
- **Every review finding is fixed, minors included.** Keep `CLAUDE.md` current.
- Homeowners and subs sign in by email link only.
- Every screen matches its locked mockup. Cut corners stay.
