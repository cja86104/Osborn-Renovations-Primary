# Osborn Renovations · Contractor OS

Contractor OS is Allen Code Co's all-in-one app for a residential general contractor: leads, estimates, contracts, payments, scheduling, field work, closeout and a public website. This repository is the Osborn Renovations installation. The source is proprietary (see `LICENSE`).

## Read first

Latest handoff: `docs/superpowers/handoffs/2026-12-09-task-11-handoff.md` (Task 11: people, job panel, trade partners). Earlier: `docs/superpowers/handoffs/2026-12-09-mockup-fidelity-handoff.md`.

- `CONTRACTOR-OS-BLUEPRINT.md` is the canonical specification. Its decision history records every approved change.
- `docs/superpowers/specs/` holds approved designs; `docs/superpowers/plans/` holds implementation plans. Work one phase at a time and stop for Chris's sign-off after each.

## Stack

React Router v7 (framework mode) on Vite, deployed to Vercel with `@vercel/react-router`. TypeScript strict, Tailwind CSS, shadcn/ui (restyled), Supabase (Postgres with RLS, Auth, Storage), Zod, Resend, Stripe and QuickBooks Online (later phases), OpenRouter for AI (Phase 13). Office job map: MapLibre GL (react-map-gl) on OpenFreeMap tiles, loaded only in a lazy client chunk; 3D with React Three Fiber + Drei through react-three-map. Devices without WebGL2 get a flat map of the same data (Leaflet + protomaps-leaflet).

## Commands (npm)

| Command | What it does |
| --- | --- |
| `npm run dev` | Local app on http://localhost:5173 against Osborn Testing |
| `npm run review:accounts` / `review:clean` | Throwaway sign-ins for every role in Osborn Testing (passwords for staff; one-time email sign-in links for trade partners and homeowners) |
| `npm run build` | Production build |
| `npm run typecheck` | Route typegen + `tsc --noEmit` |
| `npm run lint` | ESLint (typescript-eslint strict) |
| `npm test` | Unit tests (`tests/unit`) and isolated database tests (`tests/isolated`: a throwaway local Postgres from `embedded-postgres`, migrations applied, deleted afterwards; never touches Supabase) |
| `npm run db:test` | Integration tests against Osborn Testing (`tests/integration`) |
| `npm run test:e2e` | Playwright: iPhone WebKit + desktop Chromium (`tests/e2e`). Homeowners and subs sign in through an admin-generated email link (`signIn` in `tests/e2e/support/auth.ts`) |
| `npx playwright test --grep @signoff` | Screenshots of every area home and the sign-in page into `test-results/signoff/`, to compare with the locked mockups (not part of the normal run) |
| `npm run db:push:test` | Apply `supabase/migrations` to Osborn Testing; asks to confirm (`-- --dry-run` to preview). Reads `TEST_DATABASE_URL` from `.env` or `.env.local` |
| `npm run bootstrap:owner` | One-time first owner + company record for a new installation (see Commissioning) |
| `npm run db:types` | Regenerate `app/lib/database.types.ts` from Osborn Testing (reads `TEST_DATABASE_URL`) |
| `npm run files:unpublish-originals` | One-off for Osborn Testing before migration 0010: removes originals stored in `public-site` by the old logo upload (`-- --dry-run` to count) |
| `npm run test:clean-leftovers` | Removes what an interrupted test run left in Osborn Testing: `t-<uuid>@example.test` users, their files, and jobs only they belonged to (`-- --dry-run` to count). Never while tests are running |

Scripts in `scripts/` are TypeScript run directly by Node 22 (type stripping); they refuse any value that points at the production project.

Before handing back any work: `npm run typecheck && npm run lint && npm test && npm run build` must all exit 0.

## Standing rules

- Chris commits and pushes. Never create a branch, never commit, never push.
- Never guess. Read the actual files; report only what they show. Ask when something is unclear.
- TypeScript strict. Never `@ts-ignore`, `as any`, `eslint-disable` or `ignoreBuildErrors`; fix at the root cause.
- No mock data, placeholders, sample pricing, demo mode or simulated provider responses in product code. Missing company data reads "Not set yet" in settings and is hidden elsewhere.
- Zod validates every action input, loader param and resource-route body.
- Authorization is enforced in Postgres (RLS and security-definer functions) and storage policies, not only in the UI.
- Files: originals never enter the `public-site` bucket; only EXIF-free derivatives are published (`uploadFile` with `publishToSite`). A company image that fails part-way, or that the company row refuses, is removed again (`discardUpload`; Postgres `can_discard_file` limits this to the uploader's own company image under 15 minutes old that is not the logo). Anything carrying a price (contracts, estimates, change orders, invoices, bids) is shared with a homeowner or sub through `named_users` grants only, never `job_shared_homeowner` or `job_team`, which every job member can read. Upload a priced document with `documentKind` set: the database refuses a `document_kind` under any audience but `named_users`.
- Access that changes after it was granted is reconciled in the same transaction: a staff role change updates or closes that person's active job memberships, a named grant on a job file needs current job access, and changes that could lower the number of active owners take the shared `lock_active_owners()` lock first.
- Request bodies: anything posted through a route action must fit Vercel's default 4.5 MB limit. Logos are capped at 4 MB (`app/lib/files/limits.ts`), checked in the browser and on the server. The 25 MB general upload route (`api.files.upload`) needs direct-to-storage uploads before any screen sends field photos through it.
- Notification choices resolve in Postgres, the same way for display and delivery: the person's own choice, then the company default, then on (`notification_channel_enabled`, `my_notification_prefs`). Screens never apply their own fallback.
- A screen or helper reports success only when the database changed what it meant to change: read the affected rows back (`.select()`) and check the count. This covers every settings save, removals, the account name and the upload's ready step. Rules such as "started labor rates are history" are enforced in Postgres too, not only in the action.
- Invitation emails are built from trusted data: `create_invitation_with_email` takes the raw token and reads the company and inviter itself; the queued payload never holds a link. `deliverDue` builds the link from `PUBLIC_ORIGIN` (`publicOrigin`) at send time. Never add a link or sender detail chosen by a caller to a queued payload.
- Trade partner companies: `sub_companies.status` is `active`, `inactive` (not used on a project; changes nothing) or `removed`. Owner or office can remove a company and add it back. While removed, its people get no data access (`app_role()` is null; `requireUser` signs them out as inactive via `my_account().sub_company_removed`), nobody can invite into it, and its open invitations can't be accepted. Their job memberships are kept, so adding the company back restores them (0013).
- Audit: only the capture triggers write `audit_log` (the server key cannot insert since 0014). Every new table or column needs an audit decision in the same migration: add it to `audit_field_policy` (with `key_columns` when the key isn't `id`) or list it with a reason in `tests/isolated/audit-coverage.test.ts`, which fails otherwise. Credential changes are captured from `auth.users` (identity and time only). An `ai` entry must name its model and tool.
- Notifications: `notify()` raises the in-app item and, when the person's email channel is on, queues the email in the same transaction (template `notification`). Payloads hold paths, never URLs; `deliverDue` builds links from `PUBLIC_ORIGIN`. Test identities' queued emails are removed by `disposeIdentities`, `review:clean` and `test:clean-leftovers`.
- Task 11 screens (9 Dec 2026): the job panel `/office/jobs/:jobId` opens over the Command Center home (`office._home.tsx` is a layout; `office._index.tsx` renders nothing); New projects `/office/projects` and Trade partners `/office/trade-partners` are rail tiles; People `/office/people` is in the account menu (owner and office). The job panel's Invite and a company card's Invite person link to `/office/people?invite=1` with `job`, or `role=sub&company`, presets.
- Jobs and people in Postgres (0018, 0019): jobs carry an address and a map pin (both coordinates or neither). `delete_job` lets owner or office delete only a Pre-construction job that has never had a member, file or invitation. `add_job_member` refuses disabled people and people at a removed company, under a share lock. New jobs and trade partner companies added, removed or added back notify the other active owners and office (`job_created`, `trade_partner_added`, `trade_partner_removed`, `trade_partner_restored`); titles are shortened to fit the 160-character limit (`notification_title`). Job forms send `on_map`: ticked with no pin is refused, so a slow map never drops a saved pin. "You were added to <job>" links to `<area home>?job=<id>` (0020): the portal switches to that job; the trade partner and field homes scroll to its card and mark it (`useOpenedJob`, `aria-current`).
- Notifications in the bars (Chris, 9 Dec 2026): crew, trade partners and homeowners have a Notifications tile after their home, tagged "New" while anything is unread (`navItemsFor(role, { hasUnread })`); it stays in the account menu too. Owner and office keep it on the Command Center home and in the menu. Area layouts reload on the way to and from a notifications page (`shouldRevalidate = revalidateAroundNotifications`) so the tags clear once read.
- Navigation shows only screens that exist: `tests/unit/role-nav.test.ts` fails when a nav item has no route in `app/routes.ts`. New projects, Trade partners and People (Task 11) are added to `app/lib/auth/nav.ts` with their screens; home job rows link to the job panel once it exists.
- `labor_rates.created_by` and `company_identifiers.created_by` are set by the database (`stamp_created_by`), never by the caller.
- Don't edit Osborn Testing's settings while e2e tests run: specs snapshot company settings at the start and put them back at the end, so edits made during a run are undone. `brand-colors.spec.ts` sets the brand to forest green and copper for its run.
- Tests share the Osborn Testing installation: they delete only the rows they created (by id or a run-unique key), restore every setting they change in full, and check every cleanup result. Teardown runs every step even when one fails and reports all failures at the end, so one bad check never strands users or files. A test that needs the database to itself (the last-owner race) runs in `tests/isolated` on a throwaway Postgres, never against Osborn Testing.
- Sign-in methods: staff may use a password; homeowners and subs sign in by email link only, enforced at sign-in, on every protected request (`requireUser`) and in Postgres: `app_role()` is null for their session unless every `amr` method is an email-link method (`otp`, `magiclink`, `invite`, `email/signup`, plus `token_refresh`). The lists in `sign-in-method.ts` and 0012's `session_method_permitted()` must stay identical. `current_sub_company()` follows `app_role()`, so no policy can reach a sub's company through a refused session (0013). Read the caller's own account with `my_account()`, which answers whatever the method, so a refused session is told "use an email link" instead of being treated as disabled. Integration tests sign homeowners and subs in by email link (`signInByEmailLink`). Sign-out ends this device only (`signOutThisDevice`).
- Installed app (Phase 1 Task 12): `/manifest.webmanifest` and `/icons/{180,192,512}.png` come from company settings (`app/lib/pwa/`). Icons are made only from the uploaded App icon, PNG on the brand primary; with none uploaded there is no `apple-touch-icon`, no manifest `icons` and `/icons/*` answers 404 (no initials fallback). The app opens at `/`, which sends each role to its own area. `theme-color` is the brand primary. No service worker until Phase 8.
- Password fields use `PasswordInput` (`app/components/ui/password-input.tsx`, show/hide button). Sideways-scrolling strips on phones hide the native bar and draw `ScrollIndicator` (`app/components/ui/scroll-indicator.tsx`), which is visible from the start whenever the strip overflows (9 Dec 2026). Tests find the password field with `getByLabel("Password", { exact: true })`, since the button's name also contains "password".
- Modules that touch secrets are named `*.server.ts`.
- Supabase projects: production `cggyplbjclillyggwuts` (never touched by tests or tooling here); Osborn Testing `xyxmvyqemvuffzfceodn` for previews, local work and all tests.
- Secrets live only in `.env` (gitignored) and Vercel. Never put keys or client personal data in tracked files.
- Money in integer cents; rates in basis points; instants in UTC; the company timezone comes from company settings.
- Every new item in the app raises an in-app notification. New jobs and trade partner companies added, removed or added back notify the other active owners and office (`notify_org_staff`, 0018); a change made with no signed-in person (bootstrap, test fixtures, the secret key) notifies nobody. Tests that create a job or company through the app record it with `trackJob` / `trackSubCompany` so `disposeIdentities` removes it and every notification and queued email about it (those reach real owner and office accounts in Osborn Testing).
- Exact package versions come from the registry at install time and are pinned by `package-lock.json`.
- Migrations are numbered files in `supabase/migrations/`; never edit one that has been applied.
- Several tables grant UPDATE column by column (0001: `sub_companies`, `profiles`, `profile_contacts`, `company_settings`, `company_financial_settings`). A migration that adds a column users must write also grants UPDATE on that column; RLS policies alone are not enough.

## Design system (locked mockups, 8 Dec 2026)

**Every screen must match its locked mockup** in `docs/design/2026-12-08-locked-mockups/`: `command-center.png` (owner, office at `/office`), `homeowner-portal.png` (`/portal`), `trade-partner-portal.png` (`/sub`), `crew-field-phone.png` (crew lead, crew at `/field`), `sign-in.png`. Elements whose data belongs to a later phase arrive with that phase exactly as drawn — never a placeholder, "coming soon" or disabled tile. The element-to-phase map is in `docs/superpowers/specs/2026-12-08-role-screens-redesign-design.md` §5. **9 Dec 2026 additions:** `docs/design/2026-12-09-task-11-mockups/` (`job-map-filter.png`, `job-panel.png`, `new-projects.png`, `trade-partners.png`, `people.png`; the artifact they were drawn from loads Playfair and Chakra Petch, the PNGs show fallback fonts) are locked references too. The Command Center rail order is now Job map, Schedule 7, Money 5, Crew 7, Leads 2, New projects 1, Suppliers 10, Trade partners 1 (Plans moves inside New projects in Phase 7; Archive is off the rail); this supersedes the rail drawn in `command-center.png`. Jobs show on the map (all but Complete; Warranty as short teal columns; filter All / Active / Upcoming / Warranty) and open a full job panel; spec `docs/superpowers/specs/2026-12-09-people-jobs-trade-partners-design.md`. **Do not change the cut corners** (`panel-cut`). Spec: base design spec §5.3. Dark Command Center family for owner, office, homeowners and subs; daylight family for crew, whose job cards are the title bar's navy (Chris, 9 Dec 2026, replacing the mockup's cream cards). Playfair Display for headings (roman and italic), Instrument Serif for display text, Hanken Grotesk for interface text, Chakra Petch for HUD labels and figures, all self-hosted. Brand art (logo for light, logo for dark, icon, sign-in picture) and brand colors come from company settings — nothing installation-specific in code; Osborn's eagle wordmark files are in the mockups folder for upload. **Brand colors drive the screens:** `brandShades()` (`app/lib/theme/brand.ts`) turns the primary into the dark family's backgrounds (`--brand-midnight`, `-deep`, `-surface`, `-glow`, `-raised`) and the daylight ink (`--brand-ink`, `-ink-muted`) at fixed lightness, so any brand stays readable; every gold line, frame and highlight is the accent (`--color-line*` mix `--color-accent`); the job map's palette comes from `mapColors()`. Only the cream paper and text and the status colors are fixed. Never hard-code a brand hex in components or CSS. Desktop shells sit in a gold frame drawn as a fixed overlay (`ShellFrame`, `data-shell-frame`; the Command Center's uses `panel-cut`), so the page keeps the browser's own scrolling; title bars and rails are sticky inside it. Accents are adjusted to stay visible: `accentOnDark`, `accentOnLight` and `accentOnPrimary` (`--brand-accent-on-*`). Browser-only `.client` components are rendered only after the page runs in the browser (see `JobMapStage`), never during server rendering. Status colors always come with their label. Never: Inter or system-font headings, the default shadcn theme, purple gradients, blue sci-fi glow, large soft shadows, emoji icons, decorative card accent bars, icons or artwork copied from other products.

## Commissioning (first owner)

Run once per installation, after its migrations are applied, from the repo folder:

```
npm run bootstrap:owner -- --target production --confirm <production project ref> \
  --email <owner email> --name "<owner name>" --company "<legal name>" \
  --timezone <IANA zone, e.g. America/New_York> --primary "<#RRGGBB>" --secondary "<#RRGGBB>"
```

It refuses if an owner already exists, requires the explicit target and production confirmation, reads the
secret key from `.env`/`.env.local`, and deletes the new login again if any later step fails. The owner then
signs in with an email link and sets a password in their account.

## Local review

`npm run dev` always runs against Osborn Testing (it maps the `TEST_` values and refuses production).
`npm run review:accounts` creates throwaway sign-ins for every role plus a sample job and prints staff passwords and one-time email sign-in links for the trade partner and homeowner (they never get passwords: email links only);
`npm run review:clean` removes them. Browser tests need `npx playwright install webkit chromium` once.

Dev server notes (Command Center map, 8 Dec 2026): packages that are only imported lazily (the map, 3D and flat-map libraries) must be listed in `optimizeDeps.include` in `vite.config.ts`, or the dev server re-bundles them under a loaded page and React breaks ("Invalid hook call"). MapLibre's worker address is set explicitly in `JobMap.client.tsx` (`setWorkerUrl` with a `?url` import); without it map tiles never load, in dev or in production. After adding packages run `npm ci`, stop the dev server and delete `node_modules\.vite`. Zod stays server-side: importing it into a client-only module pulls it into the browser bundle and the build prints two Rollup "annotation" warnings from zod's own files; validate external data in browser code by hand.
