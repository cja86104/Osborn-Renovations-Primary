# Phase 1 report · Foundation (Osborn Renovations · Contractor OS)

**Status:** **signed off by Chris, 10 Dec 2026, 18:23**, at commit `1ac88b9`, with one acceptance item left open by his decision: sign-in from a real emailed link (§6 item 1), on hold for John's approval of the sender address. Phase 2 may start. Nothing here is inferred: every result is a command output or a check Chris reported.
**Plan:** `docs/superpowers/plans/2026-12-07-phase-1-foundation.md` (Tasks 1–13) · **Spec:** `docs/superpowers/specs/2026-12-07-osborn-platform-and-foundation-design.md` (§6.7 permission proof, §6.8 acceptance).
**Builds included before sign-off:** Task 11 screens (`2026-12-09-people-jobs-trade-partners`), mockup fidelity (`2026-12-09-mockup-fidelity`), phone speed (handoff 10 Dec), job pins from the address (`2026-12-10-job-address-pin`).

## 1. Acceptance (spec §6.8)

| Requirement | Result |
| --- | --- |
| Staff signs in on a physical iPhone in Safari and sees only what the role allows | **Pass** (Chris, 10 Dec) |
| A homeowner and a sub sign in on the iPhone and see only their own data | **Pass for data isolation** (one-time links from `review:accounts`). **Pending:** sign-in from a real emailed link (§5) |
| Permission tests of §6.7 pass | **Pass**: `tests/integration/permission-proof.test.ts` in `npm run db:test` (Chris, 10 Dec) |
| `typecheck`, `lint`, `test`, `db:test`, `test:e2e`, `build` all pass | **Pass** (§3): every suite green on Chris's machine, 10 Dec |

## 2. Device evidence (Step 4, 10 Dec 2026, Chris)

Device: iPhone 16 Pro Max · iOS 27.2.1 · Safari (the iOS 27.2.1 build) · deployment `https://osborn-renovations-primary.vercel.app` against Osborn Testing.

| Check | Outcome |
| --- | --- |
| Staff (owner) signs in with a password | Pass |
| Add to Home Screen, close Safari, reopen from the icon: still signed in, opens full screen | Pass |
| Homeowner sees only their own project; trade partner sees only their own jobs | Pass (signed in by admin-generated one-time links, not a real inbox) |
| Homeowner and trade partner sign in from a link emailed to a real inbox | **Pending** — needs Resend as Supabase Auth's sender and John's approval of the sender address (§5) |

Found during the check and fixed the same day: homeowner notification rows that pointed at the screen already shown now open Notifications (`1ac88b9`).

## 3. Commands and results

| Command | Result |
| --- | --- |
| `npm run typecheck && npm run lint && npm test && npm run build` | All exit 0; `npm test` **482 passed** (Chris, 10 Dec, 18:01). |
| `npm run db:test` | **17 files, 180 tests passed** (Chris, 10 Dec, 18:03), including `permission-proof.test.ts`. |
| `npm run test:e2e` (iPhone WebKit + desktop Chromium) | Full run (Chris, 10 Dec, 18:01, 23.5 min): **310 passed, 32 skipped, 4 failed**. The 4 were two new tests in `job-panel.spec.ts`, each on both devices, failing on test faults, not app faults: a route pattern that missed fetcher requests (`/api/geocode.data`, read from the run's trace) and a heading locator that also matched the screen-reader "Command Center" heading. After those and an exact-match fix for the Edit button, `job-panel.spec.ts` alone: **40 passed** (18:19). Skipped tests are those written for the other device. Fixes changed test files only. |
| `npm run db:push:test` | 0001–0021 applied to Osborn Testing (0021 by Chris, 10 Dec). |

Test files: 57 unit, 5 isolated (throwaway Postgres), 17 integration (Osborn Testing), 19 browser specs.

## 4. What Phase 1 built

**Migrations (all applied to Osborn Testing; production untouched):**
0001 identity and company · 0002 jobs, membership, invitations · 0003 invitation optional arguments · 0004 files and storage · 0005 derivative policy fix · 0006 audit, notifications, outbound email · 0007–0008 company map view and grants · 0009 invitation replacement · 0010 access changes reconciled · 0011 settings review · 0012 re-check hardening (sign-in methods) · 0013 trade partner company access · 0014 audit hardening · 0015 notification email and job counts · 0016 brand assets and areas · 0017 public-site path grant · 0018 job site, deletion, membership guard, org-staff notifications · 0019 review fixes · 0020 job notification links · 0021 job pin source.

**Changed paths** (from `1240f29`, the blueprint commit, to `1ac88b9`): 354 files — `app/routes` 33, `app/components` 56, `app/lib` 65, `supabase/migrations` 21, `scripts` 13, `tests` 107, `docs` 34. The full list is `git diff --name-only 1240f29 1ac88b9`.

**Delivered:** sign-in by role (staff password; homeowners and subs by email link only, enforced in Postgres); invitations; job membership; company settings and labor rates; file uploads with EXIF-free published derivatives and named grants for priced documents; append-only audit log; notifications (in-app and email queue); first-owner bootstrap; the four role shells matching the locked mockups; Command Center with the 3D job map (light beams per job, HQ glow, flat fallback without WebGL), job panel, New projects, Trade partners, People; installed app (manifest and icons from company settings); phone-speed work; job pins from the address (US Census Geocoder).

## 5. Values Claude chose (Claude's call, recorded for Chris)

| Setting | Value | Where |
| --- | --- | --- |
| Invitation lifetime (`INVITATION_TTL_DAYS`) | 7 days (database accepts up to 30) | `app/lib/auth/tokens.server.ts`, 0013 |
| Upload types | JPEG, PNG, WebP images and PDF, checked by file contents | `app/lib/files/file-type.server.ts` |
| Upload size | 25 MB general (`MAX_UPLOAD_BYTES`); logos 4 MB (Vercel's 4.5 MB request limit) | `file-type.server.ts`, `app/lib/files/limits.ts` |
| Outbound email retries | 8 attempts; waits 2, 4, 8, 16, 32, then 60 minutes; failed after the 8th | `app/lib/outbound/rules.ts` |
| Outbound cron | Every 5 minutes, `Authorization: Bearer CRON_SECRET` | `vercel.json`, `app/routes/api.cron.outbound.ts` |
| Address lookup | US Census Geocoder, 6 s timeout, server only, street address only | `app/lib/geocode.server.ts` |

## 6. Open items

1. **Real-email sign-in (acceptance, pending).** Resend as Supabase Auth's custom SMTP on Osborn Testing (host `smtp.resend.com`, port 465, user `resend`), Magic Link and Confirm signup templates linking to `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email`, redirect URLs for the Vercel address and localhost, Vercel `EMAIL_FROM`/`RESEND_API_KEY`/`PUBLIC_ORIGIN`/`CRON_SECRET`. Waiting on John's approval of the sender address.
2. **Resend domain verification** for `johnosbornrenovations.com` (SPF/DKIM) — confirm when item 1 is done.
3. **Sender address** (`EMAIL_FROM`) — John's decision.
4. **Sentry DSN** — not set up; no error tracking in Phase 1.
5. **Column height on the job map** — spec says contract value (Phase 4); Chris said "money down"; settle in Phase 4.
6. Client questions the blueprint assigns to later phases (insurer, staff counts, terms, rates, warranty, review link, assistant name).

Resolved during Phase 1: John's logo and app icon uploaded through company settings (no monogram fallback, Chris 9 Dec).

## 7. Not verified

- Sign-in from a real emailed link (§6 item 1).
- After the last test-file fixes only `job-panel.spec.ts` was rerun, not the whole browser suite; no app code changed after the full run.
- Isolated and unit tests were not run in Claude's session (Windows-built `node_modules`); every run is Chris's.
