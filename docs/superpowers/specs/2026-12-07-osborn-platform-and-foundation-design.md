# Osborn Renovations · Platform amendments and Phase 1 Foundation design

**Date:** 7 December 2026 · **Author:** Claude for Allen Code Co · **Status:** Approved by Chris, 7 December 2026
**Governs:** `CONTRACTOR-OS-BLUEPRINT.md` stays canonical. Once this design is approved, its amendments go into the blueprint and its decision history, so the two never disagree.

## 1. Intent and why

Osborn Renovations (owner John Osborn, a general contractor in Carlisle, PA) is the first installation of Contractor OS. John runs on paper today and has no website. He is paying for a premium product, and the whole of it has to look like what he paid for: the public website, the homeowner portal, the office and the field screens. Allen Code Co keeps the source code so the same app can be licensed to other contractors later.

This design records what was settled in conversation on 7 December 2026. It also lays out Phase 1 (Foundation) in enough detail to plan and build from, including the table-by-table schema the blueprint requires before any SQL.

## 2. Goals, non-goals, anti-goals

**Goals**
- Ship Phase 1 exactly as the blueprint defines it (auth, roles, job membership, company settings, audit log, notifications, file storage), on the newly chosen stack.
- Set the visual system (§5.3: Command Center for office and field, direction B for website and portal) in Phase 1 so every later phase inherits it.
- Add a public website to the build as a new phase.

**Non-goals (this design)**
- Phases 2 to 13 detail. Each is designed at its own start, as the blueprint requires.
- Pennsylvania-specific contract behavior (blueprint: optional client work after the core).
- Budget, pricing and timeline (Chris's).

**Anti-goals (failure even if it works)**
- It looks AI-made or template-made: default shadcn look, Inter, purple, glowing cards, stock illustration.
- Any placeholder, sample price, fake success path or demo mode in the product.
- John's private details committed to the public repo.
- A crew member, sub or homeowner can read data that is not theirs by querying the database directly.

## 3. Constraints

- The blueprint's locked decisions stand, except where section 5 amends them with Chris's approval.
- No `@ts-ignore`, `as any`, `eslint-disable` or `ignoreBuildErrors`. TypeScript strict. Zod on every route, loader input and action.
- Only Chris commits and pushes; no branches are created.
- The repo `cja86104/Osborn-Renovations-Primary` is public. Client identity, credentials, rates, documents and photos live in the installation's database, storage and environment, never in tracked files.
- Safari on iPhone is the reference browser. The app installs as a PWA.
- Dedicated Supabase project for Osborn production: `cggyplbjclillyggwuts` (replaces `ekwgatchpwxydjzeqbar`, which belonged to the retired repo and is not used). A separate project, "Osborn Testing" (`xyxmvyqemvuffzfceodn`), serves previews and tests. Publishable keys are browser-safe; service-role keys are server-only and never pasted into chat or committed.

## 4. Approaches considered

### 4.1 Framework (Chris chose A)
| | Approach | Trade-off |
|---|---|---|
| **A** | **React Router v7 framework mode on Vite, Vercel preset** | Mature (the Remix line), server loaders/actions and resource routes in one repo, server rendering for the public site, full Vite plugin ecosystem. |
| B | TanStack Start on Vite | Excellent type safety, but stable only since 13 Oct 2026 and already patched for a server-function security issue. Too new for a live payments app. |
| C | Plain Vite SPA plus separate Vercel `/api` functions or Supabase Edge Functions | Most front-end freedom, but two codebases, known `/api`-versus-SPA routing friction, and a public site search engines read poorly. |

Chris prefers Vite/React over Next.js for "way more options." A keeps that while still having the server the blueprint needs for Stripe webhooks, QuickBooks OAuth, encrypted tokens, PDF signing, cron and AI keys.

### 4.2 Public website (Chris chose in-app)
| | Approach | Trade-off |
|---|---|---|
| **In-app** | **A public section of the same app, its own phase** | The intake form and portfolio feed it live. Server-rendered for search. One codebase. |
| Separate | Separate site (for example via AWP) embedding the intake form | Smaller app, but two things to maintain and the portfolio has to be copied across. |

### 4.3 Visual direction (Chris chose B)
| | Direction | Trade-off |
|---|---|---|
| A | Blueprint and kraft: drafting grid, line drawings, condensed lettering | Unmistakably construction, but can read rugged rather than high-end. |
| **B** | **Custom-builder brochure: photography leads, refined serif, navy panels over warm light tan** | Sells the price tag. Depends on good job photos. |
| C | Precision instrument: dark navy surface, tan only for money and actions | Superb for money screens, but the website reads as a tech company. |

Reference mockup: the private "Osborn Design Directions" artifact, board B.

**Amended 8 Dec 2026 (Chris):** the office shell built in direction B (Task 9) was rejected as a standard sidebar layout. Chris chose a "Command Center" layout, inspired by FanRuan's Smart Park Monitoring dashboard, for the office app and field screens. See §5.3. Direction B's palette and serif carry over; only the layout and theme changed.

## 5. Decisions (as decided)

### 5.1 Stack amendment (replaces "Next.js App Router" everywhere in the blueprint)
- **App:** React Router v7 in framework mode, Vite, TypeScript strict, Tailwind CSS, shadcn/ui components fully restyled to the visual system in §5.3.
- **Hosting:** Vercel with the official `@vercel/react-router` preset. www. remains the canonical host and stays in every webhook URL.
- **Server code:** route `loader`/`action` functions and resource routes (for example `app/routes/api.stripe.webhook.ts`). Modules that touch secrets are named `*.server.ts` so the bundler refuses to ship them to the browser.
- **Auth session:** Supabase Auth with cookie-based sessions through `@supabase/ssr`, read in loaders and actions. Long-lived refresh so crews stay signed in on their phones.
- **Unchanged:** Supabase (Postgres, RLS, Storage), Zod, Stripe, QuickBooks Online, OpenRouter (single client in `app/lib/ai/openrouter.server.ts`), Langfuse, Sentry, Vercel Cron, Vitest, Playwright.
- **Exact versions** of React Router, Vite, Tailwind and shadcn are read from the registry at scaffold time and pinned in the lockfile. None are assumed here.

Blueprint text that changes: the Locked decisions table (new "Framework" row), the Architecture intro and its App, Validation and Observability rows, the system diagram node "Next.js app…", the security bullet "server action", and the repository map (section 5.4).

### 5.2 Public website: new Phase 2B
Inserted after Phase 2 (Leads and CRM), because the site's main job is feeding the intake form. Existing phase numbers do not change.

**Pages:** Home; Services (an index plus one page per trade the company offers); Our work (gallery and project pages); About; Request an estimate (the Phase 2 intake form, native on the site); Contact; Privacy policy and Terms (needed once the site collects contact details and SMS consent).

**Content comes from the installation, not the code.** Company name, phone, address, registration identifiers, trades and brand colors come from company settings. Headlines, service descriptions, About copy and project entries are edited by owner or office in a Website area of the office app. Nothing about Osborn is hard-coded, so a second installation gets its own site from the same code.

**Our work before Phase 12 exists:** owner or office can add showcase projects directly (title, town, trade, before/after photos, description) with the homeowner's consent recorded first. Phase 12 later lets a closed-out job publish into the same gallery. Both paths use one `portfolio_items` table (blueprint Closeout area), introduced early in Phase 2B.

**Search and speed:** server-rendered pages, per-page title and description, `sitemap.xml`, `robots.txt`, and LocalBusiness/GeneralContractor structured data built from company settings. Published images are resized into several widths with EXIF removed.

**Honesty rules:** no invented testimonials, reviews, awards, years in business or project counts. Reviews appear only once Phase 12 links real Google reviews. Sections with no real content are hidden, not filled.

**Launch gate:** the site is not pointed at the public domain until John has supplied a hero photo, the copy is approved, and at least the minimum number of real showcase projects Chris sets (see open items) is in.

**Acceptance:** each page renders server-side on iPhone Safari and desktop; the estimate form creates a lead with its owner and next action; a showcase project appears only after consent is recorded; company detail changes appear on the site without a deploy.

### 5.3 Visual system: Command Center (approved by Chris 8 Dec 2026; replaces direction B for the office app and field screens)
**Locked mockups (Chris, 8 Dec 2026; supersede the first Design artifact):** `docs/design/2026-12-08-locked-mockups/` — `command-center.png` (owner, office), `homeowner-portal.png`, `trade-partner-portal.png`, `crew-field-phone.png` (crew lead, crew), `sign-in.png`. Every screen must end up looking like its mockup; elements whose data belongs to a later phase arrive with that phase, exactly as drawn (map in `docs/superpowers/specs/2026-12-08-role-screens-redesign-design.md` §5). Their photos are sample images. The cut corners stay as built. Osborn's wordmark (eagle as the O, Playfair Display) and icon are installation data uploaded in company settings, not code.
- **Colors** (Osborn installation, stored in company settings, applied as CSS variables at request time): navy `#0F2340`, tan `#C8A878`, light tan `#EFE6D6`, paper `#F7F2EA`. Product-level shades used by the dark theme: deep navy `#0A1830` and `#081426`, raised navy `#13305A`, secondary text `#A9B6C8`. Status colors (paired with a text label, never color alone), per the locked mockup: in progress tan, scheduled paper, punch list "finishing" green `#7FAE6E`, pre-construction/estimate `#6F8FB8`, on hold `#E58A3A`, complete and warranty muted `#A9B6C8`, overdue text `#F2A66A`.
- **Type:** Playfair Display (Chris's pick, 8 Dec 2026) for headings, titles and panel names, in roman and italic as the mockups draw them; Instrument Serif for display text that already matched; Hanken Grotesk for interface and body text; Chakra Petch (uppercase, letter-spaced) for HUD labels, panel headers, the clock and large figures. Tabular figures on every amount. All fonts self-hosted from the app's own assets.
- **Office app layout (owner and office, desktop first):** title bar with "Command Center" in the italic heading serif, the company wordmark centered, a 12-hour clock with the date line in the company timezone and the account circle; a left rail of isometric icon tiles (job map 1, schedule 7, money 5, crew 7, leads 2, plans 7, suppliers 10, archive 12; each appears only when its phase delivers it); on phones a bottom bar (Home, Job Map, More; Schedule and Team in Phase 7); a central stage, whose home view is a 3D job map of the service area where each job is a column (height = contract value, color = status) that opens a detail card when selected; data panels with cut corners and tan header bars framing the stage. Panels stack on narrow screens. The 3D map uses MapLibre GL via react-map-gl with OpenFreeMap tiles, 3D through react-three-map + React Three Fiber + Drei, and always has a 2D map fallback for devices without WebGL2 (MapLibre 6 requires WebGL2): the same OpenFreeMap data and colors drawn flat by Leaflet + protomaps-leaflet, with a marker at the company's map center (Chris, 8 Dec 2026). Terrain relief comes from the AWS Open Data Terrain Tiles (Terrarium, attribution shown); the map draws without relief when they fail. HQ pin, north arrow and mile scale (browsers cannot detect low-power mode; motion follows `prefers-reduced-motion`).
- **Field screens (crew lead and crew; phone first; locked `crew-field-phone.png`):** the daylight variant of the same family: paper background, navy title bar with tan rule, cut-corner panels, Chakra Petch labels, 2 px navy outlines, highest contrast, 48 px minimum targets (56 px for primary actions), one main action per screen, no 3D.
- **Glow:** allowed only as a tan accent on HUD elements (header rules, map columns, active icon tiles). Never on body text or form fields.
- **Homeowner and trade partner portals:** the dark Command Center family, per the locked `homeowner-portal.png` and `trade-partner-portal.png` (Chris, 8 Dec 2026; replaces "decided in Phase 6"). **Public website:** stays on direction B (photo-led on paper/light tan, navy panels, pill buttons).
- **Sign-in:** locked `sign-in.png`: the company's sign-in picture and wordmark on navy beside a paper form; the email link first for everyone, "Staff password sign-in" second.
- **Banned in code review:** default shadcn neutral theme, Inter or system-font headings, purple gradients, electric-blue sci-fi palettes (the glow is tan, not blue), large soft shadows, emoji icons, decorative card accent bars, stock illustrations, icons or artwork copied from other products.
- **Re-theming:** brand colors are installation settings, so a second contractor gets their own colors. Type, layout and the dark/daylight surfaces are the product's design system and stay shared.
- **Themes:** dark (office) and daylight (field) are both part of the core build; this replaces the earlier light-theme-only call.

### 5.4 Repository map (replaces the blueprint's Next.js paths)
| Path | Responsibility |
|---|---|
| `app/routes.ts` | Route configuration |
| `app/routes/site/*` | Public website (Phase 2B) |
| `app/routes/office*.tsx`, `portal*.tsx`, `sub*.tsx`, `field*.tsx` | Role areas: `/office` (owner, office), `/portal` (homeowner), `/sub` (sub), `/field` (crew lead, crew). Each layout checks the role (`requireArea`) and sends others to the same page in their own area or their home (`app/lib/auth/areas.ts`) |
| `app/routes/api.*` | Resource routes: webhooks, OAuth callbacks, uploads, cron, confirmation routes |
| `app/lib/auth/`, `app/lib/domain/`, `app/lib/integrations/` | Authorization, business transactions, provider boundaries (`*.server.ts` where secret) |
| `app/lib/ai/config.server.ts`, `app/lib/ai/openrouter.server.ts` | Validated AI route config and the sole AI transport |
| `app/lib/offline/`, `public/` | Device queue, manifest, icons, service worker |
| `app/styles/` | Design tokens and fonts for the visual system (§5.3) |
| `supabase/migrations/` | Numbered, reviewed SQL |
| `tests/unit/`, `tests/integration/`, `tests/e2e/` | As in the blueprint |
| `scripts/` | Private operational scripts (for example owner bootstrap) that read secrets from the environment only |
| `CLAUDE.md` | Repo instructions: commands, rules, where things live |

### 5.5 Company details and missing information
- John's details (name, phone, address, PA registration number, brand colors) are loaded into company settings at commissioning, not written into code or tracked docs.
- Anything John has not supplied yet (logo, insurer, terms, rates, domain) stays empty. The app shows an honest "Not set yet" state in settings and hides that item elsewhere. No filler values.

### 5.6 AI voice
`AI_MODEL_TTS_VOICE=Erinome` for the Osborn installation (answers the blueprint's open question on voice; the assistant's name is still open). It is set as an environment variable, not hard-coded.

### 5.7 Tooling
- Package manager: npm (Claude's call: nothing extra to install on Windows/PowerShell).
- Scripts established in Phase 1: `dev`, `build`, `typecheck` (`react-router typegen && tsc --noEmit`), `lint` (ESLint flat config with typescript-eslint strict), `test` (Vitest), `test:e2e` (Playwright WebKit iPhone and desktop Chromium), `db:test` (RLS integration suite).
- `CLAUDE.md` created in Phase 1 with these commands and the standing rules.

## 6. Phase 1 · Foundation design

### 6.1 Auth and onboarding
- **First owner bootstrap:** `scripts/bootstrap-owner.ts`, run by Chris locally with the service-role key from his environment. It creates the owner's auth user and profile and writes the company's minimum settings (legal name, timezone). There is no public sign-up route.
- **Staff sign-in:** email plus password, or magic link. **Homeowners and subs:** magic link only, enforced in the app and in Postgres: `app_role()` is null for their session unless every sign-in method in the JWT's `amr` claim is an email-link method (`otp`, `magiclink`, `invite`, `email/signup`, plus `token_refresh`), so a password session reads nothing (migration 0012).
- **Invitations:** office can invite crew lead, crew, sub and homeowner; only the owner can invite owner or office (enforced in a database function, not only the UI). Each invitation is bound to its recipient's email, carries an intended role and an optional job, expires, can be revoked, and can be redeemed once. The token is stored hashed. Its email is built from trusted data only: `create_invitation_with_email` takes the raw token, hashes it itself, and reads the company name, timezone and inviter from the database; the queued payload holds no link, and the server builds the link from its own `PUBLIC_ORIGIN` when it sends (migration 0012).
- **Sessions:** cookie sessions refreshed server-side so crews are not signed out each morning.

### 6.1a Roles and job roles (Claude's call, from the blueprint's role table)
- Each user holds exactly one company role in `profiles.role` (blueprint: "Each user holds one company role"). Someone who is both a sub and a homeowner gets two separate logins.
- **Org-wide access:** owner and office only. **Staff** means owner, office, crew lead and crew. Crew leads and crew reach jobs only through membership.
- `job_members.job_role` is one of `crew_lead`, `crew`, `sub`, `homeowner`, and must match the member's company role (a database check, so a homeowner can never be added as crew).
- **Subs are companies.** A `sub_companies` row (name, trade) has one or more sub users (`profiles.sub_company_id`). Job access and file grants for subs are given to the sub company, so everyone at that plumbing company sees the plumbing scope and nobody at the electrician does. Phase 7 extends `sub_companies` into the full sub directory.

### 6.2 Schema (Phase 1 tables)
All tables: UUID primary keys (except where noted), `created_at`, `created_by`, and `updated_at` on mutable rows. RLS enabled and forced on every table. Money in integer cents, rates in basis points or explicit numeric precision.

| Table | Purpose and key columns | Who can read / write |
|---|---|---|
| `profiles` | One per auth user. `id` (= auth user), `role` (enum: owner, office, crew_lead, crew, sub, homeowner), `display_name`, `status` (active, disabled) | Read: self; staff read all staff; job co-members read each other's display name. Role and status change only through owner-only functions. |
| `profile_contacts` | Private contact details: `profile_id`, `email`, `phone` | Read: self, owner, office; job co-members only through a projection that exposes what the job needs (crew lead's phone to their crew). |
| `company_settings` | Single row (`id` boolean, always true). Legal name, DBA, phone, email, address, IANA timezone, logo file, brand colors (hex, validated), trades offered, insurer name and policy number, notification defaults, contract boilerplate, warranty terms, payment terms, deposit rules (text) | Read: all signed-in users get a public projection (name, contact, logo, colors); full row owner and office. Write: owner only. The insurer and policy number are edited on the owner's company profile and shown read-only to office; they are never in the public projection. |
| `company_identifiers` | Registration identifiers: `label`, `value`, `show_on_documents`, `show_on_website` | Read: everyone, including the public site, for rows marked shown; write owner. |
| `company_financial_settings` | Single row: default markup bps, overhead bps, tax settings | Owner and office only. Never visible to field, sub or homeowner. |
| `labor_rates` | Effective-dated rate per role: `role`, `rate_cents_per_hour`, `effective_from`, `created_by` (set by the database, 0012) | Owner and office read; owner writes. A rate that has started (by the company's date) is history: the delete policy refuses it (migration 0011), and the screen reports a removal only when a row was deleted. |
| `jobs` | Minimal job identity: `name`, `status` (Phase 7 extends), `created_by` | Read: staff with org-wide access; members of the job. Write: owner and office. |
| `job_members` | `job_id`, `user_id`, `job_role`, `added_by`, `removed_at`; unique active pair | Read: owner, office, and members of the same job. Write: owner and office through a function that records the change. |
| `invitations` | `email`, `intended_role`, `job_id` (nullable), `token_hash`, `expires_at`, `redeemed_at`, `redeemed_by`, `revoked_at`, `invited_by` | Read and write: owner and office, limited by the role policy in 6.1. Redemption through a function, never by direct update. |
| `files` | `bucket`, `path`, `job_id` (nullable), `uploaded_by`, `mime_type`, `byte_size`, `sha256`, `audience` (staff, job_team, job_shared_homeowner, named_users), `derivative_of` (for resized or EXIF-stripped copies) | Read follows audience. For photos, homeowners only ever receive the resized, EXIF-stripped derivative, never the original, under every audience including a named grant. Documents (PDFs) have no derivative; a document marked `job_shared_homeowner` is shared as the file itself with everyone on the job. Anything that carries a price (contracts, estimates, change orders, invoices, bids) is shared only through `named_users` grants, never `job_shared_homeowner` or `job_team` (third-party review, 8 Dec 2026). Such a file carries `document_kind` (contract, estimate, change_order, invoice, bid), and the database refuses a kind under any other audience (migration 0012). |
| `file_grants` | `file_id`, plus either `user_id` or `sub_company_id`, for `named_users` audience | Owner and office write; grantee (or anyone at the grantee sub company) reads. A grant on a job's file also needs current access to that job: removal from the job ends it. |
| `sub_companies` | Minimal sub company identity: `name`, `trade`, `status` (`active`, `inactive`, `removed`) | Read: owner, office, and that company's own users. Write: owner and office. `inactive` means not used on a project and changes nothing; `removed` cuts off everyone at the company (no data, no invitations in, none accepted) and keeps their job memberships so adding it back restores them (migration 0013, Chris 8 Dec 2026). The remove / add-back controls are part of Task 11's people screens. |
| `notifications` | `recipient_id`, `kind`, `title`, `body`, `link_path`, `entity_type`, `entity_id`, `read_at` | Recipient reads and marks read; written by server functions only. |
| `notification_prefs` | `user_id`, `kind`, `in_app`, `email`, `sms` | Self. A person's effective choice per channel is resolved in Postgres, the same way for display and delivery: their own row, then `company_settings.notification_defaults`, then on (`notification_channel_enabled`, `my_notification_prefs`; migration 0011). |
| `outbound_operations` | Durable queue for every external send: `operation_key` (unique), `channel`, `payload_ref`, `status`, `attempts`, `next_attempt_at`, `lease_until`, `last_error` | Server and owner (status page) only. Used for email and SMS once a provider is approved. |
| `audit_log` | `id` bigint identity, `occurred_at`, `actor_type` (user, system, integration, ai), `actor_id`, `table_name`, `row_id`, `action`, `before`, `after` (allowed fields only), `ai_model`, `ai_tool` | Read: owner. Insert: trigger only. Update and delete revoked from every role. |
| `audit_field_policy` | Per table, which columns may be captured | Owner read; changed only by migration. |

**Helper functions** (security definer, stable, fixed `search_path`): `app_role()` (not `current_role`, which is reserved in Postgres), `is_staff()`, `is_org_staff()` (owner or office), `is_job_member(job_id)`, `can_read_file(file_id)`. Storage policies call `can_read_file` so private file requests are checked in the database, not only in the app.

**Buckets:** `private-files` (every original and everything job-related), `public-site` (only EXIF-free derivatives: the company logo in Phase 1, consented portfolio images from Phase 2B). The database refuses an original or a job file in `public-site` (migration 0010), and the storage policy refuses any `/original` object there. Uploads go through a server route that validates type and size, computes SHA-256, and produces resized derivatives. A company image that fails part-way, or that the company row then refuses, is removed again by its uploader (`can_discard_file`, migration 0011: own company image, under 15 minutes old, never the current logo). Anything posted through a route action must fit Vercel's default 4.5 MB request limit, so logos are capped at 4 MB (`app/lib/files/limits.ts`); larger files need direct-to-storage uploads (open item before field photo screens).

### 6.3 Audit
A generic trigger writes to `audit_log` on insert, update and delete for every business table, capturing only the columns named in `audit_field_policy`; each entry's row id is built from the policy's `key_columns` (`id` by default, `profile_id` for contacts, `user_id:kind` for notification preferences). Only the triggers write audit entries: no role, the server key included, can insert, update or delete them (migration 0014). Credential changes record identity and time only: a trigger on Supabase Auth's `auth.users` adds an entry for a password or login-email change naming the account and which credential changed, never the value; a login-email change also updates the person's contact email (Chris, 8 Dec 2026). The audit tables are excluded from their own trigger, and `notifications` and `outbound_operations` are deliberately not audited (the change that raised each is). An isolated test fails when any table or column lacks an explicit audit decision. **Requirement for the integration phases and Phase 13:** changes made by an integration or by AI must be recorded with actor type `integration` or `ai`; an `ai` entry must name its model and tool (enforced by a check since 0014). The Phase 1 trigger only records `user` and `system`.

### 6.4 Notifications
An in-app notification center with an unread badge in navigation. Every new item in the app raises a notification (blueprint standing rule). Email is delivered through Resend via `outbound_operations` (section 8): `notify()` queues a notification email in the same transaction when the person's email channel is on (each channel follows its own preference), to their contact address; the payload holds the title, text and a site path, and the sender builds the link from its own `PUBLIC_ORIGIN` (unsafe paths go home). Notification links in the database must be paths on this site (no `//`, no backslash) (migration 0015). SMS has no approved provider wiring in Phase 1, so its preference toggle is shown as unavailable, not as working, until the phase that adds Twilio.

### 6.5 Office shell
Phase 1 delivers the signed-in shells per the locked mockups (§5.3) in four areas (§5.4): navigation for each role (rail tiles per delivered phase; notifications, account, settings and sign out in the account circle or More), company settings screens (owner), user and invitation management, the notification center, and the honest "Not set yet" states. No screen for a later phase appears until that phase delivers it.

### 6.6 PWA
Web app manifest and install icons generated from the App icon in company settings; until one is uploaded the app has no icon (revised 9 Dec 2026, Chris: missing company data is hidden, no monogram). The installed app opens at `/`, which sends each role to its own area. The service worker that queues field captures is Phase 8.

### 6.7 Permission proof (blueprint, adapted to Phase 1 data)
Integration tests sign in as owner, office, an assigned crew member, an unassigned crew member, two subs on one job, and a homeowner on two jobs, then query tables and request storage objects directly:
- Unassigned crew cannot read the job, its members or its files.
- Sub 1 can open a file granted to them; sub 2 on the same job cannot.
- The homeowner sees only shared derivatives on each of their own jobs, never the other job's or internal files.
- Field roles cannot select `company_financial_settings` or `labor_rates`.
- Only owner can change roles or invite owner/office; invitations fail after expiry, after use and after revocation.
- `audit_log` rejects update and delete from every role.
The blueprint's "two properties" case is proved with two jobs in Phase 1 and repeated with real properties and proposals in Phases 2 and 3.

### 6.8 Phase 1 acceptance
Staff, a homeowner and a sub each sign in on a physical iPhone in Safari and see only what their role allows; the permission tests in 6.7 pass; `typecheck`, `lint`, `test`, `db:test`, `test:e2e` and `build` all pass, with commands and results recorded in the phase report.

## 7. Left to the builder
- Exact component breakdown, file names under the map in 5.4, and query code.
- Index choices, after the table-by-table review.
- Image derivative widths and formats.
- Test fixture identities (created per test run, never against live data).

## 8. Decided after the reviewer's check (Chris, 7 Dec 2026)
- **Email provider: Resend.** Used both as Supabase Auth's custom SMTP (magic links, invitations, password resets) and for app notifications through `outbound_operations`. Email delivery is therefore in Phase 1 scope, including the sending domain's SPF and DKIM records. This answers the blueprint's open email-provider question.
- **Domain: johnosbornrenovations.com**, with `www.johnosbornrenovations.com` as the canonical host. App, public site and the email sender all use it. The value is set in environment configuration and company settings, not hard-coded.
- **Crew sign-in: email only.** Every staff, sub and homeowner login uses an email address. No SMS sign-in in Phase 1; Twilio stays reserved for SMS notifications in later phases as the blueprint says.
- **License:** replace the repo's MIT `LICENSE` with a proprietary, all-rights-reserved Allen Code Co license, matching the blueprint (Allen Code Co owns the source; clients receive a license to use their installation). The repo stays public to view. Claude drafts the notice; Chris should have a lawyer review it before relying on it.

## 9. Environments and remaining open items
**Environments (Claude's call, following the blueprint's rule that previews use a separate Supabase project):**
- Production: Supabase `cggyplbjclillyggwuts`, Vercel production at `www.johnosbornrenovations.com`.
- Preview and test: Supabase "Osborn Testing" `xyxmvyqemvuffzfceodn` (created by Chris 7 Dec 2026). Vercel preview deployments, local development and the `db:test` / `test:e2e` suites run against it. No test ever touches production.
- Auth redirect URLs are configured per environment: the production domain, Vercel preview URLs, and `localhost` for local development.
- No Docker requirement on Chris's machine.

**Resolved 7 Dec 2026:** `johnosbornrenovations.com` is registered and Chris has DNS access; the Osborn Testing Supabase project exists; the Resend account is set up.

**Still open (none blocks planning):**
1. Resend domain verification (SPF/DKIM records live and verified) is confirmed during Phase 1 and recorded in the phase report.
2. The sender address for app email (for example a no-reply or office address at the domain).
3. Sentry project DSN for error tracking.
4. John's logo files (until then the monogram icon is used).
5. The blueprint's other client questions (insurer, staff counts, terms, rates, warranty, review link, assistant name), each due at the phase the blueprint names.
6. Phase 2B launch gate: the minimum number of real showcase projects before the site goes live.
