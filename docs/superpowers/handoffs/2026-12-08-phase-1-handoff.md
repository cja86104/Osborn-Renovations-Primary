# Handoff · Osborn Renovations · Phase 1 (Foundation), after Task 9

**Date:** 8 December 2026 · **Repo:** `cja86104/Osborn-Renovations-Primary` (local: `C:\Users\cjall\Desktop\Osborn-Renovations-Primary`)
**Read first, in this order:** `CLAUDE.md` → `CONTRACTOR-OS-BLUEPRINT.md` (canonical; see its Decision history) →
`docs/superpowers/specs/2026-12-07-osborn-platform-and-foundation-design.md` (approved design) →
`docs/superpowers/plans/2026-12-07-phase-1-foundation.md` (13-task plan) → this file.
The execution ledger with every ruling is `.superpowers/sdd/2026-12-07-phase-1-foundation/progress.md` (gitignored, on Chris's disk).

## Design: Command Center approved (update, 8 Dec 2026 afternoon)
The rejected sidebar shell is replaced. Chris approved the "Command Center" direction (mockup: private Design artifact
"Osborn Command Center — Mockup", https://claude.ai/artifact/8uoDcc6tXCwVNWaHGguv56); spec §5.3, blueprint Visual system row,
decision history and `CLAUDE.md` are updated. It was built by `docs/superpowers/plans/2026-12-08-command-center-shell.md`
(ledger `.superpowers/sdd/2026-12-08-command-center-shell/progress.md`):
- Owner/office: dark navy HUD — title bar (wordmark, live clock in company time zone, user, sign-out), isometric icon rail,
  MapLibre job map on OpenFreeMap tiles with a 3D company beacon (react-three-map + R3F + Drei), panels Today /
  Notifications / Jobs / Team from real data. Crew lead, crew, sub, homeowner: daylight field shell (48 px targets).
- Migrations 0007 (company map view) and 0008 (its column UPDATE grant) are applied to Osborn Testing.
- The root loader now emits company brand colors (pulled forward from Task 10). `/` redirects to `/office` until Phase 2B.
- Dev server gotchas: map/3D packages are in `vite.config.ts` `optimizeDeps.include`; MapLibre's worker URL is set
  explicitly (`setWorkerUrl` + `?url` import) or tiles never load in dev or production. After adding packages: `npm ci`
  and delete `node_modules\.vite`.
- Build prints one chunk-size warning for the lazy map chunk (~565 kB gzip); Chris chose to keep it visible.
- Osborn Testing for review: brand set to #0F2340/#C8A878 and a map location near Carlisle (Chris ran the SQL).

Other decisions recorded in the blueprint today: in-app messaging for every role (Phase 6: office inbox, job/sub/homeowner/
direct threads, owner private channels, 1-minute edit/unsend, email/SMS after 10 minutes unread); PITR dropped for cost in
favour of Supabase daily backups plus an encrypted 6-hourly off-site `pg_dump` + private-storage copy (GitHub Actions cron to
R2/S3), set up before production holds real data. Chris plans to make the repository private (GitHub Pro).

## Where Phase 1 stands
| Task | Status | Commit |
|---|---|---|
| 1 Scaffold, toolchain, env, CLAUDE.md | done | fb922fa |
| 2 Direction-B tokens + components | done | 5b5d001 |
| 3 Test harness + production guard | done | 9249741 |
| 4 Migration 0001 identity/company | done | c49bf7c |
| 5 Migrations 0002–0003, auth + invitations | done | f15ff54 |
| 6 Migrations 0004–0005, files/storage | done | 191cfd5, 838f2c1 |
| 7 Migration 0006 audit/notifications/outbound + Resend | done | 61d738d |
| 8 First-owner bootstrap | done | 5ea728a |
| 9 Signed-in shell, nav, notifications, account | done; UI rebuilt as Command Center (see above) | d23dfe3, 7c20145 + later |
| 10 Company settings screens (brand colors already wired; add map location field) | next | |
| 11 People / invitations / jobs screens (+ live email check) | not started | |
| 12 PWA manifest + icons | not started | |
| 13 Permission proof + iPhone check + Phase 1 report | not started | |

Test totals at handoff: unit 93/93 · integration 77 across 9 files (Chris-run) · e2e 10/10 (Chris-run).
All six migrations are applied to **Osborn Testing only**. Production has nothing yet.

## Environments
- Production Supabase: `cggyplbjclillyggwuts` — never touched by tests or tooling; migrations + bootstrap happen at commissioning.
- Osborn Testing: `xyxmvyqemvuffzfceodn` — previews, local dev, all tests.
- Domain: `johnosbornrenovations.com` (www canonical), registered, Chris has DNS. Resend account set up; domain verification
  and the sender address (`EMAIL_FROM`) to be confirmed in Task 11's live check.
- Chris keeps settings in `.env.local` (template: `.env.example`). Its `SUPABASE_*` are production; `npm run dev` ignores them
  and maps `TEST_*` instead (scripts/dev.ts refuses production).

## How work runs (important)
- **Chris runs every Supabase-touching command himself** (network policy blocks supabase.co, api.resend.com, ui.shadcn.com
  and codeload.github.com from Claude's shells). Claude writes code/tests, runs typecheck/lint/unit/build offline, then gives
  exact PowerShell lines: `npm run db:test` (RED first) → `npm run db:push:test` (type y) → `npm run db:types` → `npm run db:test`
  → `npm run typecheck` → `npm run lint` → `npm run build`. Ask Chris to paste summary blocks.
- **When a task adds an npm package, the steps must start with `npm ci`** (missed twice: sharp, resend).
- Claude worked in a Linux mirror (`$HOME/work/osborn` on the linked device shell) and rsynced source into the repo,
  excluding node_modules/build/.react-router/.env*/database.types.ts (Chris regenerates types on Windows). A new session
  must rebuild the mirror from the repo (`rsync` repo → mirror, `npm ci`) or work directly in the repo with Linux-safe care.
- Offline SQL checks: pglast (pip) parses migrations; a PGlite (Postgres-in-WASM) harness with Supabase-like stubs
  reproduced and verified RLS behaviour (found the 0004 derivative-policy bug). It lived outside the repo
  (`$HOME/work/pgrepro`); recreate from `stubs.sql` idea if needed: roles anon/authenticated/service_role, `auth.users`,
  `auth.uid()` from `request.jwt.claim.sub`, `storage.buckets/objects/foldername`, Supabase default privileges.
- Superpowers workflow: brainstorming → design doc → writing-plans → executing-plans (native, Chris's choice) with TDD.
  Chris commits; never branch/commit/push. Stop at each task checkpoint for his commit.

## Key rulings (full list in the ledger)
- React Router **7.18.7** (not 8.x — `@vercel/react-router` peers v7 only), **Vite 7** (RR7 warns on Vite 8), all `v8_*`
  future flags on. Supabase CLI 3.5 uses `--remote=<url>` (old `--db-url` flags gone).
- Components are owned shadcn-pattern source on radix-ui/cva (registry blocked); own SVG icons, sonner toasts.
- Migrations: 0003 made `create_invitation`'s job/sub-company optional; 0005 fixed 0004's derivative insert policy
  (unqualified column inside a policy subquery). Plan's later migration numbers shift by +2 (next is 0007).
- Files: pending→ready status; type from bytes; homeowners get only EXIF-free derivatives (photos) and shared PDFs.
- Outbound: payload (holds the one-time invite link) unreadable by all signed-in users and erased when done; queue key is
  Resend's idempotency key; retries 2→60 min, fail after 8.
- Invitations: 7-day expiry; newer invite to the same email+job revokes the open one; redeem only by the invited email.
- Auth callback accepts token_hash+type and PKCE code. **To do (Task 11):** Supabase Auth on Osborn Testing → custom SMTP
  = Resend; email templates (Magic Link + Confirm signup) link to `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email`
  (verify `type=email` works for both during the live check); add `http://localhost:5173/**` and the production URL to
  Redirect URLs.

## Open items
- Design direction — resolved 8 Dec 2026 (Command Center).
- Off-site backup job (blueprint Deployment section) — build at production commissioning.
- `EMAIL_FROM` value and Resend domain verification (Task 11 live check).
- Sentry DSN; John's logo; blueprint client questions per phase.
- Phase 2B launch gate: minimum number of real showcase projects.
- LICENSE is proprietary (drafted) — Chris to have a lawyer review.

## Next step
Phase 1 Task 10 (company settings screens in the Command Center design, including the map location field — the owner pans
the map and saves its center and zoom), then Tasks 11–13. The plan's later migration numbers start at 0011 (0009 and 0010 hold the third-party review fixes).
