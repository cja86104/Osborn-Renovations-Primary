# Handoff · Osborn Renovations · Third-party code review, after Section 3

**Date:** 8 December 2026, afternoon · **Repo:** `cja86104/Osborn-Renovations-Primary` (local: `C:\Users\cjall\Desktop\Osborn-Renovations-Primary`)
**Read first, in this order:** `CLAUDE.md` → this file → `docs/superpowers/handoffs/2026-12-08-phase-1-handoff.md` (Phase 1 status,
Command Center, decisions) → `CONTRACTOR-OS-BLUEPRINT.md` and `docs/superpowers/specs/2026-12-07-osborn-platform-and-foundation-design.md`
as each finding needs them. The ledger with every ruling and finding is `.superpowers/sdd/2026-12-07-phase-1-foundation/progress.md`
(gitignored, on Chris's disk). Its review entries are headed "Third-party review".

## What is happening
Phase 1 Tasks 1–10 are built and committed. The last commit is **21e84c1** (Task 10, company settings). Before Tasks 11–13, Chris has a
**third-party reviewer** going through the code section by section. Chris pastes each section's findings into the chat.
**Every finding gets fixed, minors included ("THESE ARE NOT SMALL ITEMS THAT SHOULD BE IGNORED. EVER").**
Chris's next message will be **Section 3's findings**.

Handle each section like this:
1. Use the superpowers receiving-code-review skill.
2. Check each finding against the actual files before changing anything. Never guess; report only what the files show.
3. Write a failing test first (TDD), then fix.
4. Put database changes in a **new numbered migration**. Never edit an applied one.
5. Update `CLAUDE.md` and the spec when a rule changes.
6. Add the finding, its fix and any `Ruling:` lines to the ledger.
7. Give Chris the exact commands to run, in order.

## Sections so far
**Section 1 — Auth and users: fixed, and green on Chris's machine.** Migration `0009_invitation_replacement.sql` is applied to
Osborn Testing. The fixes:
- Same-site redirect check (`app/lib/auth/redirects.ts`).
- Homeowners and subs sign in by email link only. This is enforced in `requireUser` from the session's `amr` claim and on the password form (`app/lib/auth/sign-in-method.ts`).
- Sign-out is this device only (`signOutThisDevice`).
- One open invitation per email and job: a unique index plus an advisory lock.
- The invitation and its email are created in one transaction (`create_invitation_with_email`).

**Section 2 — Roles and access: fixed. Migration `0010_access_changes.sql` is applied to Osborn Testing, and its `db:test` run was green.**
- F1: homeowners never receive an original photo under any audience, named grants included (`can_read_file`).
- F2: a named grant on a job's file also needs current job access. Removing a person, or a sub company's last member, ends it.
- F3: originals never enter `public-site`.
  - The upload route no longer takes a bucket.
  - `uploadFile(..., publishToSite: true)` keeps the original private and publishes only EXIF-free derivatives. Only owner or office can publish, and only a company image: no job, staff audience, no grants.
  - Check constraint `files_public_site_derivatives_only`, plus a storage policy that refuses any `/original` object in `public-site`.
  - The company logo (`logo_file_id`) now points at the published **w1600 derivative**. Task 12's PWA icons should use that file.
  - The one-off `npm run files:unpublish-originals` (Testing only) cleared the old public originals so 0010 could apply.
- F4: price-bearing documents (contracts, estimates, change orders, invoices, bids) are shared **only** through `named_users` grants.
  The tests prove that the homeowner reads them and that crew, both trades and the other homeowner can't. The rule is in `CLAUDE.md` and spec §files.
- F5: `set_user_role` updates the person's active `job_members.job_role`. A move to owner or office closes their memberships.
  Stale rows were reconciled once.
- F6: `set_user_role` and `set_user_status` take the shared `lock_active_owners()` advisory lock first.
  `tests/integration/owner-invariant.test.ts` sets aside other active owners in Testing (including the review owner) while it runs, then restores them.
  Its race is timing-based: before the fix, 2 of its 3 race shapes caught the bug.

**Follow-up after the 0010 e2e run (NOT yet verified by Chris).** Three e2e failures were fixed in the code but haven't been run since:
- The logo test failed in both browsers: "Logo saved." showed, but the page got no link for the published copy.
  - `getFileUrl` (`app/lib/files/upload.server.ts`) now returns the **public URL** for `public-site` rows. Private files still get 5-minute signed URLs.
  - It is not confirmed why `createSignedUrl` failed for the public copy; the change removes the signing step for public files.
  - New integration test: "staff get a working link to the published copy". The e2e now checks the DB first, then that the image actually loaded (`naturalWidth > 0`).
- The focus-ring test read `0px`. Sign-in ends with a mouse click, so Chromium's script `focus()` didn't match `:focus-visible`.
  The test now presses Tab first and asserts `:focus-visible`. The CSS is unchanged.

Chris was asked to run:
```
npm run typecheck; npm run lint; npm test; npm run build
npm run db:test        # expect 109 passing
npm run test:e2e       # expect fully green
```
If he reports failures, debug from the trace and output first (superpowers systematic-debugging) before changing code.
Playwright error snapshots land in `test-results/<test>/error-context.md`, readable through the device shell.

**Section 3 — Company settings: fixed in code, migration `0011_settings_review.sql` written and proven offline. NOT yet pushed or run on Chris's machine.**
- F1: notification choices resolve personal → company default → on in Postgres (`notification_channel_enabled`); `notify()` and the account screen (`my_notification_prefs`) both use it.
- F2: a failed company-image upload, or a logo the company row refuses, is removed again (`discardUpload`, 0011 `can_discard_file`: own company image, under 15 minutes old, never the logo). Published logo bytes are checked in integration and e2e.
- F3: settings e2e teardown removes only this run's rows (ids / unique keys), restores the map and every setting it changes, checks every result.
- F4: started labor rates can't be deleted in Postgres (company timezone, `company_today()`); the action returns 409 when no row went.
- F5: insurer and policy number on the owner profile form, read-only for office, not public.
- F6: blank or missing map coordinates are rejected; literal "0" is kept.
- Deployment: logos capped at 4 MB (`app/lib/files/limits.ts`). **Open:** the 25 MB `api.files.upload` route needs direct-to-storage uploads before field photo screens.
- Chris's rulings: 4 MB logo cap now; a replaced logo's files are kept.
- New tests: `tests/integration/settings-review.test.ts`, `tests/unit/logo-limits.test.ts`; unit now 171. Ledger entry "Third-party review — Section 3".
- PGlite harness rebuilt this session at `$HOME/work/pgrepro` (`harness.mjs`, `m0011b.mjs`); the old `m0010*.mjs` files are gone with the old VM.

**Recheck of sections 1–3 (reviewer, on f6aebd3): fixed in code, migration `0012_recheck_hardening.sql` written and proven offline. NOT yet pushed or run by Chris.**
- R-F1: homeowners and subs get no data access from a password session — `app_role()` requires an email-link `amr` method (`session_method_permitted`). `my_account()` lets the app explain instead of treating it as disabled. Integration homeowners/subs sign in by email link.
- R-F2: invitation emails are built in the database from the token, company and inviter; the server builds the link from `PUBLIC_ORIGIN` at send time (`deliverDue` needs `publicOrigin`). Old `create_invitation_with_email(…, p_email_payload …)` dropped.
- R-F3: owner race moved to `tests/isolated` on a throwaway embedded Postgres (new devDependencies `embedded-postgres`, `@types/pg`: run `npm ci`). `npm test` = unit + isolated.
- R-F4: `created_by` stamped by the database on labor rates and identifiers; e2e waits for the success message and tracks by `created_by`.
- Chris's rulings: throwaway Postgres for the race; priced-document kind now (`files.document_kind`, named_users only).

**Fresh review of sections 1–3 (Claude, at 6216012): fixed in code, migration `0013_sub_company_access.sql` proven offline, NOT yet pushed.**
- Sub's password session could still read its company row (`current_sub_company()`); fixed.
- Trade partner companies can be **removed and added back** by owner/office (`sub_companies.status = 'removed'`); inactive changes nothing. **Task 11 must add the remove / add-back controls** to the people screens.
- Every settings save, the identifier remove, the account name and the upload ready step now check the write took effect.
- Refresh keeps an email-link session's access (new test). Real sign-in link failures are logged.
- **Open, for the direct-to-storage upload design (with the 25 MB route):** only the server should create photo copies, check the stored bytes (type, size, EXIF-free), and mark a file ready only once its object exists. Today the database trusts what the uploader declares.

**Section 4 — Audit log (reviewer + fresh review): fixed in code, migration `0014_audit_hardening.sql` proven offline, NOT yet pushed.**
- Server key can no longer insert audit entries; triggers still record its changes.
- Password and login-email changes are recorded from `auth.users` (account and time, no values); the contact email follows the login email.
- Notification preferences are audited (`key_columns` give composite row ids).
- `tests/isolated/audit-coverage.test.ts` fails on any table or column without an audit decision.
- `ai` entries must name model and tool; recording integration/AI actors is a spec requirement for those phases.

**Fresh review of sections 5–7 (Claude): fixed in code, migration `0015_notification_email_and_counts.sql` proven offline, NOT yet pushed.**
- Notification emails are now sent when a person's email channel is on (queued by `notify()`, links built from `PUBLIC_ORIGIN`).
- Notification links must stay on the site (no backslash).
- Owner/office nav no longer shows Jobs and People (no screens yet); home job rows are plain until Phase 7. **Task 11 adds People back to `nav.ts`.** A unit test now fails on any nav item without a route.
- Home job counts come from one request (`job_status_counts()`).
- Next migration number: **0016**.

## Working tree: uncommitted
Sections 1 and 2 were committed as **2a0b246**, Section 3 as **f6aebd3**, the recheck as **6216012**. The fresh-review fixes are uncommitted on top of it.
Chris commits; check `git status`. Never commit `Osborn-Renovations-Primary.zip` or anything `.env*`.

## How the work is done here (tooling)
- Edit and test in the **mirror** `$HOME/work/osborn` on the device shell (`mcp__remote-devices__device_bash`; the repo mounts at
  `$HOME/mnt/Osborn-Renovations-Primary`). Then sync into the repo:
  `rsync -a --exclude node_modules --exclude build --exclude .react-router --exclude '.env*' --exclude .git --exclude app/lib/database.types.ts --exclude .superpowers --exclude '*.zip' --exclude CONTRACTOR-OS-BLUEPRINT.md --exclude docs/superpowers/handoffs --exclude test-results --exclude playwright-report ./ $HOME/mnt/Osborn-Renovations-Primary/`
  - The blueprint and the handoffs are edited **directly in the repo**.
  - Edit the ledger in the mirror's `.superpowers/...`. It is excluded from the sync, so also copy it to the repo's `.superpowers/` if Chris needs it there.
  - After Chris runs `db:types`, copy the repo's `app/lib/database.types.ts` into the mirror before typechecking.
- Before syncing, run these in the mirror; all must exit 0: `npm run typecheck`, `npm run lint`, `npm test` (unit, currently 162) and `npm run build`. The build's one chunk-size warning is accepted; Chris chose not to raise the limit.
- **Claude can't reach Supabase.** Chris runs every Supabase command: `db:push:test`, `db:types`, `db:test`, `test:e2e`, `review:*` and `files:*`.
  Check SQL offline first in the PGlite harness `$HOME/work/pgrepro`:
  - `m0010.mjs <migrations dir>` applies 0001–N with auth and storage stubs.
  - `m0010b.mjs` is a behaviour-matrix example to copy.
- Schema change order for Chris:
  1. pre-push `db:test` (expected failures are the RED evidence)
  2. `db:push:test` (type `y`; check it applies only the new file)
  3. `db:types`
  4. `db:test`
  5. the four checks
  6. `review:clean` and `review:accounts`
  7. `test:e2e`
- Next migration number: **0016** (0011 Section 3, 0012 recheck, 0013 fresh review, 0014 Section 4, 0015 sections 5–7). Tasks 11–13 number from there.
- New RPCs and columns fail typecheck until Chris pushes and runs `db:types`. Expect that and say so.

## Standing rules (from Chris and CLAUDE.md)
- Never create a branch, commit or push. Chris does.
- Never guess. Read the files. Ask when something is unclear.
- No `@ts-ignore`, `as any`, `eslint-disable` or `ignoreBuildErrors`, and no mock data or placeholders. Zod validates every input, and Zod stays server-side.
- Authorization lives in Postgres (RLS, security-definer functions, column UPDATE grants) and in storage policies.
- Production `cggyplbjclillyggwuts` is never touched. Osborn Testing is `xyxmvyqemvuffzfceodn`.
- Fix every review finding. Keep `CLAUDE.md` current. Use the superpowers workflow.
- Homeowners and subs sign in by email link only. Every screen matches its locked mockup (`docs/design/2026-12-08-locked-mockups/`): owner/office Command Center at `/office`, homeowner dark portal at `/portal`, sub dark trade partner portal at `/sub`, crew daylight at `/field`. Cut corners stay.

## After the review
1. Confirm the full suite is green.
2. Help Chris commit.
3. Continue Phase 1:
   - **Task 11:** People, invitations and job membership screens. Its e2e uses the admin `generateLink`. Invitations go through `create_invitation_with_email`, and role changes through `set_user_role`, which now reconciles memberships.
   - **Task 12:** PWA manifest and icons, from the published logo derivative.
   - **Task 13:** Permission proof, iPhone check and the Phase 1 report.
4. Later, at production commissioning: the off-site backup job.

## Role screens redesign (8 Dec 2026, evening)
Chris locked five mockups (Command Center, homeowner portal, trade partner portal, crew phone, sign-in). Spec `docs/superpowers/specs/2026-12-08-role-screens-redesign-design.md`, plan `docs/superpowers/plans/2026-12-08-role-screens-redesign.md`, ledger `.superpowers/sdd/2026-12-08-role-screens-redesign/progress.md` (all rulings there). Built natively, uncommitted:
- Role areas and guards (`app/lib/auth/areas.ts`, `area-guard.server.ts`), routes `portal`, `sub`, `field`; old `/office…` links land in the reader's own area.
- Migration **0016** `brand_assets_and_areas`: logo for dark backgrounds, app icon, sign-in picture (owner uploads in Company settings → Brand art); `company_public` shows their public paths; adopted art protected from the discard rule; job-added notifications link to the member's area. Next migration: **0018** (0017 grants EXECUTE on public_site_path so company_public works for anon and signed-in readers).
- Shells: Command Center title bar (wordmark centered, 12-hour clock, account circle), phone bar Home/Job Map/More; dark `PortalShell`; daylight field shell with side rail on desktop; new sign-in; Panel titles in Playfair Display. Terrain relief, HQ pin, north arrow, mile scale on the map.
- Osborn wordmark/icon PNGs for upload: `docs/design/2026-12-08-locked-mockups/osborn-wordmark-tan.png` (logo on dark), `osborn-wordmark-navy.png` (logo), `osborn-icon.png` (icon) — awaiting Chris's approval. Larger sign-in picture coming from Chris.
- Removed: `app/lib/theme/shell-theme.ts`, `tests/unit/shell-theme.test.ts`, `app/components/shell/YourJobsPanel.tsx`. Final whole-change review done; all 11 findings fixed (ledger).
