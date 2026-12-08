# Handoff · Osborn Renovations · Phase 1 (Foundation), after Task 9

**Date:** 8 December 2026 · **Repo:** `cja86104/Osborn-Renovations-Primary` (local: `C:\Users\cjall\Desktop\Osborn-Renovations-Primary`)
**Read first, in this order:** `CLAUDE.md` → `CONTRACTOR-OS-BLUEPRINT.md` (canonical; see its Decision history) →
`docs/superpowers/specs/2026-12-07-osborn-platform-and-foundation-design.md` (approved design) →
`docs/superpowers/plans/2026-12-07-phase-1-foundation.md` (13-task plan) → this file.
The execution ledger with every ruling is `.superpowers/sdd/2026-12-07-phase-1-foundation/progress.md` (gitignored, on Chris's disk).

## ⚠ Design is ON HOLD
Chris rejected the current office shell (Task 9 screenshot): "the standard sidebar everyone has… boring, no appeal."
He chose a React (Vite) stack specifically so the product can stand out, and he is researching a new design direction.
**Do not build or restyle any UI until Chris brings that direction.** Logic, data, tests and server work may continue.
Context for the redesign:
- Direction B (approved 7 Dec) is the *palette and type* (navy #0F2340, tan #C8A878, light tan #EFE6D6, paper #F7F2EA,
  Instrument Serif + Hanken Grotesk). The *layout* of the shell is what failed; expect a new layout/interaction idea.
- The sidebar in the screenshot is dark gray, not navy, because brand colors are not wired yet: the root loader returns
  `brand: null` until Task 10 reads `company_public` (Osborn Testing's settings row also holds neutral test colors
  #222222/#DDDDDD written by the test helper).
- Shell code to replace: `app/components/shell/AppShell.tsx`, `PageHeader.tsx`, `app/routes/office*.tsx` (markup only;
  their loaders/actions and `app/lib/auth/nav.ts` are tested and can stay).
- Mockup reference from the design phase: claude.ai artifact "Osborn Design Directions" (boards A/B/C).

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
| 9 Signed-in shell, nav, notifications, account | **logic done, e2e 10/10 passed (Chris); UI rejected — uncommitted at handoff** | — |
| 10 Company settings screens (wires brand colors) | not started (UI on hold) | |
| 11 People / invitations / jobs screens (+ live email check) | not started (UI on hold) | |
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
- Design direction (Chris researching) — blocks Tasks 9 UI, 10, 11.
- `EMAIL_FROM` value and Resend domain verification (Task 11 live check).
- Sentry DSN; John's logo; blueprint client questions per phase.
- Phase 2B launch gate: minimum number of real showcase projects.
- LICENSE is proprietary (drafted) — Chris to have a lawyer review.

## Next step when design arrives
Brainstorm the new shell/layout direction with Chris (visual companion → published artifact, since localhost servers
aren't reachable), amend the design doc's §5.3 and the blueprint's Visual system row + decision history, then redo
Task 9's markup and continue Tasks 10–13.
