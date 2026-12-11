# Phase 1 · Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the blueprint's Phase 1 (auth, roles, job membership, company settings, audit log, notifications, file storage) on React Router v7 + Supabase, in the direction-B visual system, with the permission proof passing against the Osborn Testing project.

**Architecture:** One React Router v7 framework-mode app (Vite, Vercel preset). Authorization lives in Postgres: RLS on every table, security-definer functions for every privileged change, storage policies that call `can_read_file`. Server code (`*.server.ts`) talks to Supabase with the signed-in user's cookie session; the secret key is used only by the bootstrap script, the outbound delivery worker, the invitation token lookup and test fixtures.

**Tech Stack:** React Router v7 (framework mode), Vite, TypeScript strict, Tailwind CSS, shadcn/ui (restyled), Supabase (Postgres, Auth, Storage) via `@supabase/supabase-js` and `@supabase/ssr`, Zod, Resend, sharp, Vitest, Playwright, ESLint (flat config, typescript-eslint strict), Supabase CLI.

**Spec:** `docs/superpowers/specs/2026-12-07-osborn-platform-and-foundation-design.md`, read together with `CONTRACTOR-OS-BLUEPRINT.md` (Phase 1, Users and roles, Security, Data model).

## Global Constraints

- TypeScript `strict: true`. Never `@ts-ignore`, `as any`, `eslint-disable`, `ignoreBuildErrors`. Fix at root cause.
- No mock data, placeholders, sample pricing, demo mode, fake success paths or simulated provider responses in product code. Missing company data shows "Not set yet" in settings and is hidden elsewhere.
- Zod validates every action input, loader param and resource-route body.
- Exact package versions are read with `npm view <pkg> version` at install time and pinned in `package-lock.json`. Do not write version numbers from memory.
- Package manager: npm.
- Production Supabase `cggyplbjclillyggwuts` is never touched by tests or by this plan's commands. All migrations and tests run against Osborn Testing `xyxmvyqemvuffzfceodn`. Chris applies migrations to production himself.
- Keys: publishable keys may reach the browser; `SUPABASE_SECRET_KEY`, `RESEND_API_KEY`, `CRON_SECRET` only in `*.server.ts` files and `scripts/`. No key, password, email address of a real person, phone number or other Osborn data appears in tracked files. `.env*` (except `.env.example`) is gitignored.
- Secret-bearing modules are named `*.server.ts`.
- Money in integer cents; rates in basis points or `numeric` with explicit precision; instants `timestamptz` (UTC); company timezone is an IANA name in `company_settings.timezone`.
- Every table: `alter table … enable row level security; alter table … force row level security;`. No table without policies.
- Migrations: numbered files `supabase/migrations/NNNN_name.sql`, applied in order with `npm run db:push:test`. Never edit an applied migration; add a new one.
- Visual system (direction B): Instrument Serif for display, Hanken Grotesk for interface, self-hosted; tabular figures on amounts; field targets ≥ 48 px; light theme only. Banned: Inter or system-font headings, default shadcn neutral theme, purple/blue gradients, large soft shadows, glow, emoji icons, card accent bars.
- Every new item raises an in-app notification (blueprint standing rule).
- Git: never create a branch. Never run `git commit` or `git push`. Each task ends at a **Checkpoint** where the implementer stops and reports changed files and command results; Chris reviews and commits.
- Each task's report lists: files changed, exact commands run, their results, anything unverified.

## Review Focus

1. **Tests aimed at production.** If `TEST_SUPABASE_URL` is the production project, every integration suite must refuse to start. Pinned in Task 3.
2. **Invitation redeemed by the wrong person.** A valid invitation link opened by someone signed in with a different email must be rejected and leave the invitation unused. Pinned in Task 5.
3. **Disabled or removed users with live sessions.** A user set to `disabled`, or removed from a job, must lose access on their next request, even with an unexpired session. Pinned in Tasks 4 and 5.
4. **Direct storage requests.** A homeowner requesting an original photo's storage path, or a sub requesting another company's file, by URL must be refused by storage policy, not only by the app. Pinned in Task 6.
5. **Partially filled company settings.** With only the bootstrap minimum set, no screen renders `null`, `undefined`, `NaN` or an empty label; unset items read "Not set yet" in settings and are absent elsewhere. Pinned in Task 10.

---

## File structure

```
app/
  root.tsx                         document shell, fonts, brand CSS vars, Toaster
  routes.ts                        route config
  styles/app.css                   Tailwind entry + direction-B tokens
  styles/fonts.css                 @font-face for self-hosted fonts
  components/ui/*                  shadcn components, restyled
  components/shell/*               AppShell, RoleNav, NotificationBell, NotSetYet
  lib/env.server.ts                server env parsing (Zod)
  lib/env.public.ts                PublicEnv type + serializer for root loader
  lib/supabase/server.server.ts    cookie-session client + admin client
  lib/supabase/browser.ts          browser client from PublicEnv
  lib/database.types.ts            generated, never hand-edited
  lib/auth/roles.ts                AppRole, JobRole, role rules (pure)
  lib/auth/session.server.ts       requireUser / requireRole
  lib/auth/invitations.server.ts   token creation, invite + redeem orchestration
  lib/theme/brand.ts               hex parsing, contrast, CSS variable output (pure)
  lib/outbound/queue.server.ts     enqueue + deliver with leases
  lib/outbound/resend.server.ts    Resend transport
  lib/email/templates.ts           invitation email (pure)
  lib/files/derivatives.server.ts  sharp: rotate, strip metadata, resize
  lib/files/upload.server.ts       validation, sha256, storage writes, rows
  lib/notifications.server.ts      list, mark read, unread count
  lib/company.server.ts            settings read/write helpers, public projection
  lib/pwa/monogram.ts              monogram letters from company name (pure)
  routes/auth.*.tsx                sign-in, magic link, callback, sign-out
  routes/invite.$token.tsx         invitation landing + accept
  routes/office/*.tsx              dashboard, settings, people, jobs, notifications
  routes/api.files.upload.ts       upload resource route
  routes/api.files.$id.url.ts      signed URL resource route
  routes/api.cron.outbound.ts      outbound delivery cron
  routes/manifest[.]webmanifest.ts PWA manifest
  routes/icons.$size[.]png.ts      icon from logo or monogram
supabase/migrations/0001…0005_*.sql
scripts/bootstrap-owner.ts
tests/unit/*.test.ts
tests/integration/support/*.ts
tests/integration/*.test.ts
tests/e2e/*.spec.ts
vercel.json  .env.example  CLAUDE.md  eslint.config.js  vitest.config.ts  playwright.config.ts
```

---

### Task 1: Scaffold, toolchain, env validation, CLAUDE.md

**Files:**
- Create: project from the official React Router framework template in the repo root (keep existing `CONTRACTOR-OS-BLUEPRINT.md`, `LICENSE`, `README.md`, `docs/`, `.gitattributes`)
- Create: `react-router.config.ts` (with `vercelPreset()` from `@vercel/react-router/vite`, `ssr: true`), `eslint.config.js`, `vitest.config.ts`, `playwright.config.ts`, `.env.example`, `.gitignore`, `CLAUDE.md`, `vercel.json`
- Create: `app/lib/env.server.ts`, `app/lib/env.public.ts`
- Test: `tests/unit/env.test.ts`

**Interfaces:**
- Produces: `parseServerEnv(raw: Record<string, string | undefined>): ServerEnv` (throws `ConfigError` listing every missing or invalid name); `getServerEnv(): ServerEnv` (memoized over `process.env`); `ServerEnv = { SUPABASE_URL: string; SUPABASE_PUBLISHABLE_KEY: string; SUPABASE_SECRET_KEY: string; PUBLIC_ORIGIN: string; RESEND_API_KEY: string; EMAIL_FROM: string; CRON_SECRET: string }`; `toPublicEnv(env: ServerEnv): PublicEnv` where `PublicEnv = { supabaseUrl: string; supabasePublishableKey: string; publicOrigin: string }`; `class ConfigError extends Error { missing: string[] }`.
- npm scripts: `dev`, `build`, `start`, `typecheck` (`react-router typegen && tsc --noEmit`), `lint` (`eslint .`), `test` (`vitest run tests/unit`), `db:test` (`vitest run tests/integration`), `test:e2e` (`playwright test`), `db:push:test` (`supabase db push --db-url "$TEST_DATABASE_URL"`), `db:types` (`supabase gen types typescript --project-id xyxmvyqemvuffzfceodn > app/lib/database.types.ts`).

- [ ] **Step 1:** Create the app with `npx create-react-router@latest` into a temp folder, move its files into the repo root, `npm install`. Add dev deps `@vercel/react-router`, `vitest`, `@playwright/test`, `eslint`, `typescript-eslint`, `supabase`; deps `zod`, `@supabase/supabase-js`, `@supabase/ssr`. Read each version with `npm view` first.
- [ ] **Step 2:** Set `tsconfig.json` `strict: true`, `noUncheckedIndexedAccess: true`. ESLint flat config: `typescript-eslint` `strictTypeChecked`, rule `@typescript-eslint/no-explicit-any: error`, ignore `build/`, `.react-router/`, `app/lib/database.types.ts`.
- [ ] **Step 3: Write failing tests** in `tests/unit/env.test.ts`:
  - `parseServerEnv rejects missing names and lists all of them` → `expect(() => parseServerEnv({})).toThrow(ConfigError)` and `err.missing` equals all seven names.
  - `parseServerEnv rejects a PUBLIC_ORIGIN that is not https` (except `http://localhost:*`).
  - `parseServerEnv rejects EMAIL_FROM without an @`.
  - `toPublicEnv exposes only the three public fields` → `Object.keys(toPublicEnv(valid))` equals `['supabaseUrl','supabasePublishableKey','publicOrigin']`.
- [ ] **Step 4:** Run `npm test` → FAIL (module not found).
- [ ] **Step 5:** Implement `env.server.ts` / `env.public.ts` with a Zod object schema.
- [ ] **Step 6:** Run `npm test` → PASS.
- [ ] **Step 7:** `.env.example` lists every variable name from `ServerEnv` plus `TEST_SUPABASE_URL`, `TEST_SUPABASE_PUBLISHABLE_KEY`, `TEST_SUPABASE_SECRET_KEY`, `TEST_DATABASE_URL`, each with an empty value and a one-line comment. `.gitignore` covers `.env`, `.env.*` but not `.env.example`.
- [ ] **Step 8:** `vercel.json` declares the cron `{ "path": "/api/cron/outbound", "schedule": "*/5 * * * *" }`.
- [ ] **Step 9:** Write `CLAUDE.md`: what this repo is (one paragraph), the npm scripts above, the Global Constraints of this plan in short form, where specs and plans live, "Chris commits; never branch; never touch production Supabase from tests".
- [ ] **Step 10: Verify** `npm run typecheck && npm run lint && npm test && npm run build` all exit 0.
- [ ] **Checkpoint:** stop and report.

### Task 2: Direction-B visual system

**Files:**
- Create: `app/lib/theme/brand.ts`, `app/styles/app.css`, `app/styles/fonts.css`, `app/components/ui/*` (button, input, label, textarea, select, checkbox, switch, dialog, sheet, dropdown-menu, badge, table, tabs, toast), `app/components/shell/NotSetYet.tsx`
- Modify: `app/root.tsx`
- Test: `tests/unit/brand.test.ts`

**Interfaces:**
- Produces: `parseHexColor(value: string): string | null` (accepts `#RGB`/`#RRGGBB`, returns uppercase `#RRGGBB`); `contrastRatio(a: string, b: string): number` (WCAG 2.x relative luminance); `brandCssVariables(brand: { primary: string; secondary: string }): string` (returns a `:root{…}` declaration block with `--brand-primary`, `--brand-primary-ink` (`#FFFFFF` or `#111111`, whichever contrasts more with primary), `--brand-secondary`, `--brand-secondary-ink`); `<NotSetYet label: string />`.
- Fixed tokens in `app.css` (product design system, not brand): `--paper: #F7F2EA`, `--paper-deep: #EFE6D6`, `--ink: #16191D`, `--ink-muted: #5D636B`, `--line: #E1D7C5`, `--success: #2F6B4F`, `--warning: #9A6A12`, `--danger: #A3342B`, radius `--radius: 6px`, pill buttons on public/portal surfaces via `variant="pill"`.

- [ ] **Step 1: Write failing tests:** `parseHexColor('#0f2340') === '#0F2340'`; `parseHexColor('#c8a') === '#CCAA88'`; `parseHexColor('navy') === null`; `contrastRatio('#FFFFFF','#000000')` ≈ 21 (±0.01); `contrastRatio('#0F2340','#FFFFFF') > 14`; `brandCssVariables({primary:'#0F2340',secondary:'#C8A878'})` contains `--brand-primary:#0F2340` and `--brand-primary-ink:#FFFFFF` and `--brand-secondary-ink:#111111`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement `brand.ts`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Install Tailwind for Vite and run `npx shadcn@latest init`; add the components listed. Replace shadcn's default color tokens with the tokens above mapped to `--brand-*`; remove default shadows larger than `0 1px 2px`.
- [ ] **Step 6:** Self-host fonts: confirm with `npm view @fontsource/instrument-serif version` and `npm view @fontsource-variable/hanken-grotesk version` (if either package is absent, download the font files from the Google Fonts repository under the OFL into `public/fonts/` and declare `@font-face` in `fonts.css`; report which path was used). Headings use Instrument Serif; body, inputs, buttons use Hanken Grotesk; `.tabular` sets `font-variant-numeric: tabular-nums`.
- [ ] **Step 7:** `root.tsx` injects `brandCssVariables(...)` in a `<style>` element in `<head>` from the root loader's company brand (Task 10 supplies the loader data; until then pass the value through as a loader field typed `{ primary: string; secondary: string } | null` and emit nothing when null).
- [ ] **Step 8: Verify** `npm run typecheck && npm run lint && npm test && npm run build` exit 0; `grep -rn "Inter\|font-sans" app/styles` returns no default-font usage.
- [ ] **Checkpoint.**

### Task 3: Integration test harness and production guard

**Files:**
- Create: `tests/integration/support/env.ts`, `tests/integration/support/identities.ts`, `tests/integration/support/company.ts`, `tests/integration/guard.test.ts`
- Modify: `vitest.config.ts` (separate `integration` project, `fileParallelism: false`, timeout 30 s)

**Interfaces:**
- Produces: `getTestEnv(): { url: string; publishableKey: string; secretKey: string }` (throws if any is missing or if `url` contains `cggyplbjclillyggwuts`); `adminClient(): SupabaseClient<Database>`; `createIdentity(input: { role: AppRole; displayName?: string; subCompanyId?: string }): Promise<TestIdentity>` where `TestIdentity = { id: string; email: string; password: string; role: AppRole }` (email `t-<uuid>@example.test`, random 24-char password, profile row created through the admin client); `signInAs(identity: TestIdentity): Promise<SupabaseClient<Database>>`; `disposeIdentities(): Promise<void>` (deletes every identity created in this process); `ensureCompanySettings(): Promise<void>` (inserts the single settings row with neutral test values `legal_name 'Test Company'`, `timezone 'America/New_York'`, brand colors `#222222`/`#DDDDDD` if absent).

- [ ] **Step 1: Write failing test** `guard.test.ts`: `getTestEnv refuses the production project` → with `TEST_SUPABASE_URL='https://cggyplbjclillyggwuts.supabase.co'` it throws an error whose message names the production ref.
- [ ] **Step 2:** `npm run db:test` → FAIL.
- [ ] **Step 3:** Implement the support files. `getTestEnv` is called at the top of every integration test file's `beforeAll`.
- [ ] **Step 4:** `npm run db:test` → PASS.
- [ ] **Checkpoint.** (`createIdentity` depends on the `profiles` table and becomes exercised from Task 4.)

### Task 4: Migration 0001 — roles, profiles, company, sub companies

**Files:**
- Create: `supabase/migrations/0001_identity_and_company.sql`
- Regenerate: `app/lib/database.types.ts` (`npm run db:types`)
- Create: `app/lib/auth/roles.ts`
- Test: `tests/unit/roles.test.ts`, `tests/integration/identity.rls.test.ts`

**Interfaces:**
- SQL types: `app_role` enum (`owner`,`office`,`crew_lead`,`crew`,`sub`,`homeowner`); `user_status` enum (`active`,`disabled`).
- SQL tables (columns per spec §6.2): `profiles`, `profile_contacts`, `sub_companies`, `company_settings` (single row: `id boolean primary key default true check (id)`; `legal_name text not null`, `timezone text not null`, `brand_primary text not null`, `brand_secondary text not null`, every other spec field nullable), `company_identifiers` (rows with `show_on_website = true` readable by `anon` for the public site), `company_financial_settings` (single row, all nullable; read owner and office, write owner), `labor_rates` (`role app_role`, `rate_cents_per_hour integer check (>= 0)`, `effective_from date`, unique `(role, effective_from)`). `profiles.sub_company_id` FK, check: `sub_company_id is not null` iff `role = 'sub'`.
- SQL functions (security definer, `set search_path = ''`, `stable` where read-only): `public.app_role() returns app_role` (null when no active profile), `public.is_staff() returns boolean`, `public.is_org_staff() returns boolean`, `public.current_sub_company() returns uuid`, `public.set_user_role(p_user uuid, p_role app_role) returns void` (owner only), `public.set_user_status(p_user uuid, p_status user_status) returns void` (owner; office may disable crew/crew_lead/sub/homeowner only), `public.company_public` view (name, dba, phone, email, address, logo file id, brand colors, timezone) readable by `anon` and `authenticated`.
- Policy rule: every policy's first condition requires an `active` profile (via `app_role() is not null`).
- `roles.ts`: `type AppRole`, `type JobRole = 'crew_lead'|'crew'|'sub'|'homeowner'`, `ORG_ROLES`, `STAFF_ROLES`, `canInvite(inviter: AppRole, target: AppRole): boolean`, `jobRoleFor(role: AppRole): JobRole | null`.

- [ ] **Step 1: Write failing unit tests** `roles.test.ts`: `canInvite('office','crew') === true`; `canInvite('office','office') === false`; `canInvite('owner','office') === true`; `canInvite('crew_lead','crew') === false`; `jobRoleFor('owner') === null`; `jobRoleFor('sub') === 'sub'`.
- [ ] **Step 2: Write failing integration tests** `identity.rls.test.ts`:
  - `crew cannot read company_financial_settings or labor_rates` → selects return 0 rows / permission error.
  - `homeowner reads company_public but not company_settings full row`.
  - `office cannot change a role` → `rpc('set_user_role')` errors; `owner can` and the profile shows the new role.
  - `office can disable crew but not office`.
  - `disabled user loses access on next request` → sign in as crew, owner disables them, the same client's next select on `company_public`-restricted tables returns nothing / errors (Review Focus 3).
  - `sub sees own sub_company, not another`.
  - `nobody can insert into profiles directly` (no insert policy for authenticated).
- [ ] **Step 3:** `npm test && npm run db:test` → FAIL.
- [ ] **Step 4:** Write `0001_identity_and_company.sql`; `npm run db:push:test`; `npm run db:types`; implement `roles.ts`.
- [ ] **Step 5:** `npm test && npm run db:test` → PASS.
- [ ] **Step 6: Verify** `npm run typecheck && npm run lint`.
- [ ] **Checkpoint:** report includes the migration for Chris's table-by-table review before he applies it anywhere else.

### Task 5: Migration 0002 — jobs, membership, invitations; auth flows

**Files:**
- Create: `supabase/migrations/0002_jobs_membership_invitations.sql`
- Create: `app/lib/supabase/server.server.ts`, `app/lib/supabase/browser.ts`, `app/lib/auth/session.server.ts`, `app/lib/auth/invitations.server.ts`
- Create routes: `auth.sign-in.tsx`, `auth.magic-link.tsx`, `auth.callback.tsx`, `auth.sign-out.tsx`, `invite.$token.tsx`
- Test: `tests/unit/invitations.test.ts`, `tests/integration/jobs.rls.test.ts`, `tests/integration/invitations.test.ts`

**Interfaces:**
- SQL: `job_role` enum; `jobs` (`id`, `name text not null`, `status text not null default 'pre_construction'`, audit columns); `job_members` (`job_id`, `user_id`, `job_role`, `added_by`, `created_at`, `removed_at`; partial unique index on `(job_id,user_id) where removed_at is null`; trigger check that `job_role` matches the member's `profiles.role`, and for subs records `sub_company_id`); `invitations` (spec §6.2; `email citext`, unique partial index on open invitations per `(email, job_id)`).
- SQL functions: `job_contacts(p_job uuid) returns table(user_id uuid, display_name text, job_role job_role, phone text)` (security definer; returns the crew lead's phone to members of that job and all members' phones to org staff; nothing else from `profile_contacts`); `is_job_member(p_job uuid) returns boolean` (active membership, or a sub whose company has an active member on the job); `add_job_member(p_job uuid, p_user uuid) returns void` and `remove_job_member(p_job uuid, p_user uuid) returns void` (org staff only; job role derived from profile); `create_invitation(p_email text, p_role app_role, p_job uuid, p_sub_company uuid, p_token_hash text, p_expires_at timestamptz) returns uuid` (enforces `canInvite` rule in SQL); `revoke_invitation(p_id uuid) returns void`; `redeem_invitation(p_token_hash text) returns uuid` (job id or null) — requires `auth.uid()` whose auth email equals the invitation email case-insensitively, not expired, not revoked, not redeemed; creates the `profiles` and `profile_contacts` rows and the job membership in one transaction.
- TS: `createSupabaseServerClient(request: Request): { supabase: SupabaseClient<Database>; headers: Headers }`; `createSupabaseAdminClient(): SupabaseClient<Database>` (server-only; used only by the outbound worker, the bootstrap script and the invitation landing lookup by token hash); `requireUser(request: Request): Promise<{ user: SessionUser; supabase: SupabaseClient<Database>; headers: Headers }>` (redirects to `/auth/sign-in` when no session or no active profile); `requireRole(request: Request, roles: readonly AppRole[])` (403 response otherwise); `SessionUser = { id: string; email: string; role: AppRole; displayName: string; subCompanyId: string | null }`; `createInvitationToken(): { token: string; tokenHash: string }` (32 random bytes base64url; SHA-256 hex); `ServerCtx = { supabase: SupabaseClient<Database>; user: SessionUser }` (every later `ctx` parameter is this type); `INVITATION_TTL_DAYS = 7` (Claude's call, recorded in the report for Chris); `createInvitation(ctx: ServerCtx, input: { email: string; role: AppRole; jobId: string | null; subCompanyId: string | null }): Promise<{ invitationId: string; acceptUrl: string }>` (creates the row and returns the link; Task 7 adds `inviteUser`, which calls this and sends the email).
- Flows: staff sign in with password or magic link; homeowner/sub magic link only (`signInWithOtp` with `shouldCreateUser: false`). `invite.$token`: loader verifies the token hash exists and is open (admin client, returns only `{ valid: boolean; companyName: string; role: AppRole }`); action sends a magic link with `shouldCreateUser: true` and `emailRedirectTo` = `${PUBLIC_ORIGIN}/auth/callback?next=/invite/<token>`; on return the signed-in user is shown an Accept button whose action calls `redeem_invitation`.

- [ ] **Step 1: Write failing unit tests:** `createInvitationToken` returns a 43-char base64url token and a 64-char hex hash equal to SHA-256 of the token; two calls never return the same token.
- [ ] **Step 2: Write failing integration tests** `jobs.rls.test.ts`: `unassigned crew cannot read the job or its members`; `crew reads their crew lead's phone through job_contacts but no other member's phone`; `assigned crew reads job and co-members' display names but not their profile_contacts`; `removed member loses access on next request` (Review Focus 3); `homeowner on job A cannot read job B`; `office can add members; crew_lead cannot`; `adding a homeowner as crew is rejected by the role-match check`.
  `invitations.test.ts`: `office cannot invite office`; `owner can invite office`; `redeem creates profile with the invited role and job membership`; `expired invitation cannot be redeemed`; `revoked invitation cannot be redeemed`; `second redeem of the same token fails`; `user signed in with a different email cannot redeem and the invitation stays open` (Review Focus 2).
- [ ] **Step 3:** run → FAIL.
- [ ] **Step 4:** Write the migration, push to test, regenerate types, implement TS modules and routes. Sign-in screens use direction B (serif heading with company name from `company_public`, paper background).
- [ ] **Step 5:** `npm test && npm run db:test` → PASS.
- [ ] **Step 6: Verify** `npm run typecheck && npm run lint && npm run build`.
- [ ] **Checkpoint.**

### Task 6: Migration 0003 — files, grants, storage; upload and download

**Files:**
- Create: `supabase/migrations/0003_files_and_storage.sql`
- Create: `app/lib/files/derivatives.server.ts`, `app/lib/files/upload.server.ts`, `app/routes/api.files.upload.ts`, `app/routes/api.files.$id.url.ts`
- Test: `tests/unit/derivatives.test.ts`, `tests/integration/files.rls.test.ts`

**Interfaces:**
- SQL: `file_audience` enum (`staff`,`job_team`,`job_shared_homeowner`,`named_users`); `files` and `file_grants` per spec (`file_grants` check: exactly one of `user_id`, `sub_company_id`); `can_read_file(p_file uuid) returns boolean` implementing: org staff → true; `staff` → staff who are members of the job (or org staff); `job_team` → job members except homeowners; `job_shared_homeowner` → job members, but for a homeowner only when the row is a document (`mime_type = 'application/pdf'`) or a derivative (`derivative_of is not null`); `named_users` → grant to the user or to their sub company. Buckets `private-files` (private) and `public-site` (public read, writes org staff only). Storage object path `private-files/<file_id>/<variant>`; storage select policy: `public.can_read_file(((storage.foldername(name))[1])::uuid)`. No direct insert into `private-files` by authenticated users (upload goes through the server route using the user's session against an insert policy limited to org staff and job members writing to a `files` row they created in the same request).
- TS: `type FileAudience = Database['public']['Enums']['file_audience']`; `ALLOWED_TYPES = ['image/jpeg','image/png','image/webp','application/pdf']`, `MAX_UPLOAD_BYTES = 25 * 1024 * 1024` (Claude's calls, reported); `makeImageDerivatives(input: Buffer): Promise<{ width: number; variant: 'w1600' | 'w400'; data: Buffer; mimeType: 'image/webp' }[]>` (auto-rotate from EXIF, then strip all metadata, resize without enlargement); `uploadFile(ctx: ServerCtx, input: { file: File; jobId: string | null; audience: FileAudience; grants?: { userId?: string; subCompanyId?: string }[] }): Promise<{ fileId: string; derivativeIds: string[] }>` (validates type and size, computes SHA-256, writes original and derivative rows and objects); `api.files.$id.url` returns `{ url: string; expiresIn: 300 }` from `createSignedUrl` called with the user's session client (so storage policy decides).

- [ ] **Step 1: Write failing unit tests:** a JPEG fixture generated in-test with sharp carrying EXIF GPS and orientation 6 → derivatives have no EXIF/GPS (`sharp(d).metadata()` has no `exif`), are rotated (width < height for a landscape source with orientation 6), widths ≤ 1600 and ≤ 400, and a 300-px source is not enlarged.
- [ ] **Step 2: Write failing integration tests** `files.rls.test.ts`: `sub 1 opens a file granted to their company; sub 2 on the same job cannot`; `homeowner gets a signed URL for a shared derivative but storage refuses the original's path` (Review Focus 4, request the object path directly with the homeowner's client); `homeowner gets a shared PDF`; `homeowner cannot read staff or job_team files`; `homeowner on job A cannot read job B's shared files`; `unassigned crew cannot read job_team files`; `field roles cannot write to public-site`.
- [ ] **Step 3:** run → FAIL.
- [ ] **Step 4:** Install `sharp` (version via `npm view`), write migration, push, regenerate types, implement modules and routes.
- [ ] **Step 5:** run → PASS.
- [ ] **Step 6: Verify** typecheck, lint, build.
- [ ] **Checkpoint.**

### Task 7: Migration 0004 — audit, notifications, outbound queue; Resend delivery

**Files:**
- Create: `supabase/migrations/0004_audit_notifications_outbound.sql`
- Create: `app/lib/outbound/queue.server.ts`, `app/lib/outbound/resend.server.ts`, `app/lib/email/templates.ts`, `app/lib/notifications.server.ts`, `app/routes/api.cron.outbound.ts`
- Test: `tests/unit/email-templates.test.ts`, `tests/integration/audit.test.ts`, `tests/integration/outbound.test.ts`, `tests/integration/notifications.rls.test.ts`

**Interfaces:**
- SQL: `audit_log`, `audit_field_policy (table_name text primary key, columns text[] not null)`, generic trigger `audit.capture()` attached to every business table from migrations 0001–0003 (not to `audit_log`/`audit_field_policy`); captures `actor_type` = `user` when `auth.uid()` present, else `system`; credential tables record identity and time only. `revoke update, delete, truncate on audit_log from public, anon, authenticated, service_role`. Seed `audit_field_policy` rows for each audited table listing every column except secrets (`invitations.token_hash` is the only Phase 1 secret column).
- SQL: `notifications`, `notification_prefs` (primary key `(user_id, kind)`), `outbound_operations` per spec; `notify(p_recipient uuid, p_kind text, p_title text, p_body text, p_link text, p_entity_type text, p_entity_id uuid) returns uuid` (security definer, callable by server code only through the admin client or other definer functions); triggers: invitation redeemed → notify inviter; job member added → notify the added user.
- TS: `enqueueEmail(admin: SupabaseClient<Database>, input: { operationKey: string; to: string; template: 'invitation'; data: InvitationEmailData }): Promise<{ id: string; created: boolean }>` (idempotent on `operationKey`); `deliverDue(admin, opts: { now: Date; limit: number; leaseSeconds: number }): Promise<{ sent: number; failed: number; deferred: number }>` (claims rows with a lease, sends, backoff `min(2^attempts, 60)` minutes, terminal `failed` after 8 attempts, records `last_error` without the message body); `sendEmail(msg: { to: string; subject: string; html: string; text: string; idempotencyKey: string }): Promise<{ providerId: string }>` (Resend; passes the operation key as the provider idempotency key); `type InvitationEmailData = { companyName: string; inviterName: string; roleLabel: string; acceptUrl: string; expiresAt: Date; timezone: string }`; `renderInvitationEmail(data: InvitationEmailData): { subject: string; html: string; text: string }`; `inviteUser(ctx: ServerCtx, input: Parameters<typeof createInvitation>[1]): Promise<{ invitationId: string }>` (calls `createInvitation`, then `enqueueEmail` with `operationKey = 'invitation:' + invitationId`); `api.cron.outbound` requires `Authorization: Bearer ${CRON_SECRET}` else 401, runs `deliverDue({ limit: 50, leaseSeconds: 120 })`; `inviteUser` also calls `deliverDue` for its own operation immediately and leaves retries to cron.
- `listNotifications(ctx: ServerCtx, opts: { limit: number; before?: string }): Promise<NotificationRow[]>`, `unreadCount(ctx: ServerCtx): Promise<number>`, `markRead(ctx: ServerCtx, ids: string[]): Promise<void>`, `markAllRead(ctx: ServerCtx): Promise<void>`, where `NotificationRow = Database['public']['Tables']['notifications']['Row']`.

- [ ] **Step 1: Write failing unit tests:** invitation email text contains company name, role label, the accept URL, and the expiry rendered in the company timezone; HTML escapes `<script>` in `companyName`.
- [ ] **Step 2: Write failing integration tests:** `audit.test.ts` — `role change writes an audit row with actor, before and after role`; `token_hash never appears in audit rows`; `audit_log rejects update and delete from authenticated and from the secret key`. `outbound.test.ts` (uses a recording transport injected through a `transport` parameter on `deliverDue`, not the real Resend) — `enqueue twice with one key creates one row`; `failed send schedules a retry with backoff`; `eight failures end in failed`; `two concurrent deliverDue calls never send the same row twice`; `cron route rejects a missing or wrong bearer`. `notifications.rls.test.ts` — `user reads only own notifications`; `redeeming an invitation notifies the inviter`; `user cannot insert notifications directly`.
- [ ] **Step 3:** run → FAIL.
- [ ] **Step 4:** Install `resend` (version via `npm view`). Implement. `deliverDue(admin, opts, transport = resendTransport)` signature keeps the real transport as default.
- [ ] **Step 5:** run → PASS.
- [ ] **Step 6: Live check (Chris present):** with Resend's domain verified, send one invitation from the test environment to Chris's own address; record the Resend message id and inbox arrival in the report. If SPF/DKIM are not verified yet, record that and stop here; do not mark this step done.
- [ ] **Step 7:** Configure Supabase Auth SMTP on the **test** project to Resend (dashboard; Chris or implementer with his credentials) and record it; production is configured by Chris at commissioning.
- [ ] **Checkpoint.**

### Task 8: First-owner bootstrap script

**Files:**
- Create: `scripts/bootstrap-owner.ts`
- Test: `tests/integration/bootstrap.test.ts`

**Interfaces:**
- CLI: `npx tsx scripts/bootstrap-owner.ts --email <e> --name <display name> --company "<legal name>" --timezone <IANA> --primary <hex> --secondary <hex>`; reads `SUPABASE_URL` and `SUPABASE_SECRET_KEY` from the environment only; refuses if any owner profile already exists; validates timezone with `Intl.supportedValuesOf('timeZone')` and colors with `parseHexColor`; creates the auth user (no password; the owner signs in by magic link and sets a password in settings), the `owner` profile, contacts, and the single `company_settings` row; prints only the new user id.
- Export for tests: `bootstrapOwner(admin, input): Promise<{ userId: string }>`.

- [ ] **Step 1: Write failing tests:** `refuses when an owner exists`; `rejects an invalid timezone`; `rejects an invalid hex color`; `creates owner and settings in one run` (against test project, cleaned up after).
- [ ] **Step 2:** run → FAIL. **Step 3:** add dev dependency `tsx` (version via `npm view`) and implement. **Step 4:** run → PASS.
- [ ] **Step 5:** Add a "Commissioning" section to `CLAUDE.md` with the command shape (no real values).
- [ ] **Checkpoint.** Chris runs it against production himself with John's details.

### Task 9: Signed-in shell, role navigation, notification center

**Files:**
- Create: `app/components/shell/AppShell.tsx`, `RoleNav.tsx`, `NotificationBell.tsx`; routes `office._index.tsx` (signed-in home per role), `office.notifications.tsx`, `office.account.tsx` (display name, password for staff, notification prefs)
- Modify: `app/routes.ts`, `app/root.tsx`
- Test: `tests/unit/role-nav.test.ts`, `tests/e2e/shell.spec.ts`

**Interfaces:**
- `navItemsFor(role: AppRole, flags: { hasUnread: boolean }): { label: string; to: string; badge?: 'new' }[]` (pure). Phase 1 items: owner → Home, Jobs, People, Settings, Notifications; office → Home, Jobs, People, Notifications; crew_lead/crew → Home, Notifications; sub → Home, Notifications; homeowner → Home, Notifications. No item for a later phase.
- Layout: navy sidebar on ≥ 1024 px, bottom tab bar on phones (≥ 48 px targets), paper workspace, serif page titles. Notification preferences show email toggles working and SMS toggles disabled with "Text messages aren't available yet".

- [ ] **Step 1: Write failing unit tests** for `navItemsFor` per role (exact arrays above); unread flag adds `badge: 'new'` to Notifications.
- [ ] **Step 2: Write failing e2e test** `shell.spec.ts` (WebKit iPhone and desktop Chromium projects, test project data via Task 3 identities with password sign-in): `crew sees only Home and Notifications`; `unread badge clears after opening notifications`; `owner sees Settings`; `sign-out returns to sign-in`.
- [ ] **Step 3:** run → FAIL. **Step 4:** implement. **Step 5:** run → PASS.
- [ ] **Step 6: Verify** typecheck, lint, build.
- [ ] **Checkpoint.**

### Task 10: Company settings screens (owner)

**Files:**
- Create: `app/lib/company.server.ts`; routes `office.settings._index.tsx` (company profile, brand), `office.settings.identifiers.tsx`, `office.settings.financial.tsx` (markup, overhead, tax), `office.settings.labor-rates.tsx`, `office.settings.terms.tsx` (contract boilerplate, warranty, payment terms, deposit rules), `office.settings.notifications.tsx` (company defaults), logo upload via Task 6 `uploadFile` with audience `staff` plus a published copy in `public-site`
- Modify: `app/root.tsx` (root loader supplies `company_public` brand to `brandCssVariables`)
- Map location (added 8 Dec 2026, Command Center plan Task 2): the company profile screen gets a map location field — the owner pans and zooms the office map and presses "Use this view", which saves `map_center_lat`, `map_center_lng` and `map_zoom` together (migration 0007); until set it reads "Not set yet". Screens use the Command Center design (spec §5.3).
- Test: `tests/unit/company-schemas.test.ts`, `tests/e2e/settings.spec.ts`

**Interfaces:**
- Zod schemas exported from `company.server.ts`: `companyProfileSchema`, `identifierSchema`, `financialSchema` (markup/overhead as percent strings converted to integer bps, 0–10000), `laborRateSchema` (dollars string → cents, effective date ≥ today unless owner confirms backdating), `termsSchema`.
- `getCompanyPublic(supabase: SupabaseClient<Database>): Promise<CompanyPublic>` where `CompanyPublic = Database['public']['Views']['company_public']['Row']`; `getCompanySettings(ctx: ServerCtx): Promise<CompanySettings>` where `CompanySettings = Database['public']['Tables']['company_settings']['Row']` (owner/office); writes only through owner-gated actions.

- [ ] **Step 1: Write failing unit tests:** `financialSchema` turns `'18.5'` into `1850` bps and rejects `'-1'` and `'101'`; `laborRateSchema` turns `'42.50'` into `4250` and rejects three decimals; `companyProfileSchema` rejects an unknown timezone and a bad hex.
- [ ] **Step 2: Write failing e2e tests:** `with bootstrap-only settings, every settings page shows "Not set yet" for unset fields and no page text contains "null", "undefined" or "NaN"` (Review Focus 5); `owner changes primary color and the shell's sidebar color changes on reload`; `office sees financial settings read-only and its save action returns 403`; `crew gets 403 on every settings route`.
- [ ] **Step 3:** run → FAIL. **Step 4:** implement. **Step 5:** run → PASS.
- [ ] **Checkpoint.**

### Task 11: People, invitations and job membership screens

> **Superseded (9 Dec 2026):** built from `docs/superpowers/plans/2026-12-09-people-jobs-trade-partners.md` and its spec `docs/superpowers/specs/2026-12-09-people-jobs-trade-partners-design.md`. The list below is kept for history.

**Files:**
- Create routes: `office.people._index.tsx` (users, status, role; invitations list with revoke), `office.people.invite.tsx`, `office.jobs._index.tsx`, `office.jobs.new.tsx`, `office.jobs.$jobId.tsx` (name, members add/remove), `office.sub-companies.tsx` (create minimal sub company for invitations)
- Test: `tests/e2e/people.spec.ts`

**Interfaces:**
- Consumes `inviteUser` (Task 7), `add_job_member`, `remove_job_member`, `set_user_role`, `set_user_status`, `revoke_invitation`.
- Invite form fields: email, role (options filtered by `canInvite` for the signed-in role), job (required for sub and homeowner), sub company (required for sub).

- [ ] **Step 1: Write failing e2e tests:** `office's role menu has no owner or office option`; `inviting a sub without a sub company shows a field error`; `invitation appears in the list as Sent, then Revoked after revoke`; `full invite path`: owner invites a homeowner to a job → the test reads the magic link through the admin `generateLink` API (not email) → homeowner accepts → homeowner sees that job only; `removing a crew member hides the job from them on reload`.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS.
- [ ] **Checkpoint.**

### Task 12: PWA manifest and icons

**Files:**
- Create: `app/lib/pwa/monogram.ts`, `app/routes/manifest[.]webmanifest.ts`, `app/routes/icons.$size[.]png.ts`
- Modify: `app/root.tsx` (manifest link, `apple-touch-icon`, `theme-color` from brand primary)
- Test: `tests/unit/monogram.test.ts`, `tests/e2e/pwa.spec.ts`

**Interfaces:**
- `monogramLetters(companyName: string): string` — first letters of the first two words that start with a letter, uppercase (`'Osborn Renovations' → 'OR'`, `'Acme' → 'A'`, `'  the 3 builders '` → `'TB'`).
- Icons: sizes `192`, `512`, `180` (Apple); from the published logo when set, else a monogram in Instrument Serif, `--brand-secondary-ink` on brand primary, rendered with sharp from SVG. Manifest `name` and `short_name` from `company_public`, `display: standalone`, `start_url: /office`.

> **Revised 9 Dec 2026 (Chris):** the icon comes from the **App icon** slot in company settings (added by the role-screens redesign), not the logo. With no App icon uploaded the app has no icon: no `apple-touch-icon`, no manifest `icons`, `/icons/*` answers 404 (missing company data is hidden). No monogram, so `monogram.ts` is not built. `start_url` and `scope` are `/` (each role lands in its own area). Files instead: `app/lib/pwa/manifest.ts` (`ICON_SIZES`, `shortNameFor`, `iconVersion`, `iconHref`, `buildManifest`), `app/lib/pwa/icon.server.ts` (`renderIcon`), `app/routes/manifest[.]webmanifest.ts`, `app/routes/icons.$file.ts`; tests `tests/unit/pwa-manifest.test.ts`, `tests/unit/pwa-icon.test.ts`, `tests/e2e/pwa.spec.ts`. Icons are PNG at 180, 192 and 512, cover-fit and laid on the brand primary (iPhones turn transparency black). `short_name` is the display name when it fits 12 characters, else its first word.

- [ ] **Step 1 (superseded, see revision above):** failing unit tests for `monogramLetters` (cases above). **Step 2:** failing e2e: manifest returns JSON with the company name; `/icons/192.png` returns a 192×192 PNG.
- [ ] **Step 3:** run → FAIL. **Step 4:** implement. **Step 5:** run → PASS.
- [ ] **Checkpoint.**

> **Phase 1 signed off (Chris, 10 Dec 2026, 18:23)** at `1ac88b9`; report `docs/superpowers/reports/2026-12-phase-1-report.md`. Open by Chris's decision: real-email sign-in (Resend as Supabase Auth's sender), on hold for John's sender address.

> **Added before Task 13 (10 Dec 2026):** job pins from the address, `docs/superpowers/plans/2026-12-10-job-address-pin.md` (spec `docs/superpowers/specs/2026-12-10-job-address-pin-design.md`, migration 0021). Phase 1 sign-off includes it.

### Task 13: Permission proof run and Phase 1 report

**Files:**
- Create: `tests/integration/permission-proof.test.ts` (one file that runs the spec §6.7 matrix end to end with fresh identities, reusing earlier helpers)
- Create: `docs/superpowers/reports/2026-12-phase-1-report.md`

- [ ] **Step 1:** Write `permission-proof.test.ts` covering, with direct table queries and direct storage requests per identity: unassigned crew denied job/members/files; sub 1 vs sub 2 file access; homeowner on two jobs sees only shared derivatives and PDFs on each own job; field roles denied `company_financial_settings` and `labor_rates`; only owner changes roles or invites owner/office; invitation expiry, reuse and revocation; `audit_log` update/delete refused.
- [ ] **Step 2:** `npm run db:test` → PASS (all integration files).
- [ ] **Step 3: Full verification:** `npm run typecheck && npm run lint && npm test && npm run db:test && npm run test:e2e && npm run build`, each exit 0; paste the summary lines.
- [ ] **Step 4: Physical device check (with Chris):** on an iPhone in Safari against a Vercel preview linked to the test project: staff signs in with password, a homeowner and a sub sign in by magic link from real email, each sees only their own data; add to Home Screen and reopen signed in. Record device, iOS version, Safari version and outcome. Items not performed stay marked unverified.
- [ ] **Step 5:** Write the Phase 1 report: changed paths, migrations list, commands and results, device evidence, the Claude's-call values (`INVITATION_TTL_DAYS`, upload types and size, outbound retry policy, cron schedule), open items (Sentry DSN, sender address, logo), and anything unverified.
- [ ] **Checkpoint:** stop for Chris's Phase 1 sign-off. Phase 2 does not start until he accepts.
