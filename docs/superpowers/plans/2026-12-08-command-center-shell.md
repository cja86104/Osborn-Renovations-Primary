# Command Center Shell Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Phase 1 Task 9's rejected sidebar markup with the approved Command Center shell (owner/office) and its daylight field variant (crew lead, crew, sub, homeowner), including a live MapLibre job-map stage with a React Three Fiber company beacon.

**Architecture:** The `/office` layout route picks a shell from the signed-in role (`command` or `daylight`). Both shells keep the existing loaders, actions and `navItemsFor` contract, so the Task 9 e2e suite keeps passing. The map stage is a client-only lazy chunk (MapLibre via react-map-gl, 3D via react-three-map + R3F + Drei) centered on a new owner-set company map view (migration 0007), with honest empty states and a no-WebGL fallback.

**Tech Stack:** React Router 7.18.7, React 19.3, Tailwind 4, Supabase, Zod 4, maplibre-gl 6.21.0, react-map-gl 8.1.3, react-three-map 1.0.2, three 0.187.0 (+ @types/three 0.187.0), @react-three/fiber 9.8.2, @react-three/drei 10.7.9, @fontsource/chakra-petch 5.3.1 (versions read from the npm registry 8 Dec 2026; install each with `npm install <pkg>@<version>` — `package-lock.json` pins them).

**Spec:** `docs/superpowers/specs/2026-12-07-osborn-platform-and-foundation-design.md` §5.3 (Command Center) and §6.5; mockup "Osborn Command Center — Mockup" (https://claude.ai/artifact/8uoDcc6tXCwVNWaHGguv56). Decisions from Chris, 8 Dec 2026: Phase 1 map shows a real empty state, never sample data; map library MapLibre with OpenFreeMap tiles; R3F + Drei installed now; the map center is an owner-set company setting; owner/office get `command`, every other role gets `daylight` (homeowner portal look revisited in Phase 6).

## Global Constraints

- Everything in `CLAUDE.md` § Standing rules holds: no `@ts-ignore`, `as any`, `eslint-disable`, `ignoreBuildErrors`; no mock data, placeholders or demo content in product code; Zod validates every loader/action input; authorization in Postgres.
- Chris commits and pushes. Never branch, commit or push. Each task ends at a checkpoint for his commit.
- Chris runs every Supabase-touching command (`db:test`, `db:push:test`, `db:types`, `test:e2e`, `dev`); Claude runs `typecheck`, `lint`, `test`, `build` offline and gives Chris exact PowerShell lines.
- A task that adds an npm package starts Chris's command list with `npm ci`.
- Migration numbering continues at `0007`; never edit `0001`–`0006`.
- Colors (spec §5.3): navy `#0F2340`, tan `#C8A878`, light tan `#EFE6D6`, paper `#F7F2EA`; deep navy `#0A1830`, `#081426`; raised navy `#13305A`; secondary text `#A9B6C8`; status: in progress tan, scheduled paper, punch list `#E58A3A`, estimate out `#6F8FB8`, overdue text `#F2A66A`. Glow is tan, HUD accents only.
- Fonts: Instrument Serif (wordmark, job names, display), Hanken Grotesk (interface), Chakra Petch 500/600/700 uppercase letter-spaced `0.08em` (HUD labels, panel headers, clock, large figures). All self-hosted via Fontsource.
- Field (daylight): 48 px minimum targets, 56 px primary actions, 2 px navy outlines, no 3D.
- Both shells keep a `navigation` landmark named `Main` whose links carry the `NavItem.label` text and the `New` accessible name suffix for unread notifications (Task 9 e2e depends on it).
- Map tiles: OpenFreeMap public instance (free, no key; provided as-is and may change). OpenStreetMap attribution stays visible.

## Review Focus

1. Company not set up yet (`getCompanyPublic` returns null): title bar shows "Office" and the clock uses the device's time zone — no crash, no "null" text. (Task 3)
2. A long company name (80 characters) on an iPhone: title bar truncates with an ellipsis, nothing scrolls sideways. (Task 3)
3. OpenFreeMap unreachable: the stage still shows its overlay text and panels, and the page logs no uncaught error. (Task 5)
4. The live clock must not cause a React hydration error (server and client render different times). (Task 3)
5. OpenStreetMap attribution must be visible on the map (license requirement). (Task 5)

---

### Task 1: Theme tokens, Chakra Petch, and the role → theme rule

**Files:**
- Modify: `package.json`, `package-lock.json` (add `@fontsource/chakra-petch@5.3.1`)
- Modify: `app/styles/fonts.css` (import `@fontsource/chakra-petch/500.css`, `600.css`, `700.css`)
- Modify: `app/styles/app.css` (add `--font-hud`; `[data-theme="command"]` and `[data-theme="daylight"]` token blocks; utilities `hud`, `panel-cut`, `glow-tan`)
- Create: `app/lib/theme/shell-theme.ts`
- Test: `tests/unit/shell-theme.test.ts`

**Interfaces:**
- Produces: `type ShellTheme = "command" | "daylight"`; `shellThemeFor(role: AppRole): ShellTheme`.
- Produces CSS: `--font-hud: "Chakra Petch", "Hanken Grotesk Variable", sans-serif`; under `[data-theme="command"]`: `color-scheme: dark`, `--color-paper: #081426`, `--color-surface: #0F2340`, `--color-ink: #EFE6D6`, `--color-ink-muted: #A9B6C8`, `--color-line: rgb(200 168 120 / 0.32)`, `--color-line-strong: rgb(200 168 120 / 0.55)`, `--cc-deep: #0A1830`, `--cc-raised: #13305A`; under `[data-theme="daylight"]`: `color-scheme: light`, `--color-paper: #F7F2EA`, `--color-surface: #FFFFFF`, `--color-ink: #0F2340`, `--color-ink-muted: #3B4A60`, `--color-line: #0F2340`. `@utility hud` = `font-family: var(--font-hud); text-transform: uppercase; letter-spacing: 0.08em`. `@utility panel-cut` = the 16 px cut-corner `clip-path` from the mockup. `@utility glow-tan` = `box-shadow: 0 0 14px rgb(200 168 120 / 0.45)`. Accent/brand variables keep coming from `brandCssVariables`.

- [ ] **Step 1: Write failing unit test** `tests/unit/shell-theme.test.ts`: `shellThemeFor("owner")` and `("office")` → `"command"`; `"crew_lead"`, `"crew"`, `"sub"`, `"homeowner"` → `"daylight"`; and a loop over `APP_ROLES` (`app/lib/auth/roles.ts`) asserting every role maps to one of the two themes.
- [ ] **Step 2:** `npm test -- shell-theme` → FAIL (module not found).
- [ ] **Step 3:** Implement `shellThemeFor` with an exhaustive `switch` (no default, so a new role is a type error). Install the font package; add the CSS above.
- [ ] **Step 4:** `npm run typecheck && npm run lint && npm test && npm run build` → all exit 0.
- [ ] **Checkpoint.** Chris: `npm ci` then the same four commands; commit.

### Task 2: Migration 0007 — company map view

**Files:**
- Create: `supabase/migrations/0007_company_map_view.sql`
- Modify: `app/lib/company.server.ts` (add `getMapView`), `tests/integration/support/company.ts` (add `setTestMapView`)
- Create: `app/lib/map/map-view.ts` (pure parser)
- Test: `tests/unit/map-view.test.ts`, `tests/integration/company-map.rls.test.ts`
- Modify: `docs/superpowers/plans/2026-12-07-phase-1-foundation.md` Task 10 (add the map location field to the owner's company profile screen: pan/zoom the map and "Use this view", saving the three columns)

**Interfaces:**
- Migration: `alter table public.company_settings add column map_center_lat numeric(8,6) check (map_center_lat between -90 and 90), add column map_center_lng numeric(9,6) check (map_center_lng between -180 and 180), add column map_zoom numeric(4,2) check (map_zoom between 3 and 18), add constraint company_settings_map_view_complete check ((map_center_lat is null) = (map_center_lng is null) and (map_center_lat is null) = (map_zoom is null));` then `update public.audit_field_policy set columns = columns || array['map_center_lat','map_center_lng','map_zoom'] where table_name = 'company_settings';`. Existing policies already give staff select and owner-only update; no policy changes. Not added to `company_public`.
- Produces: `type MapView = { lat: number; lng: number; zoom: number }`; `parseMapView(row: { map_center_lat: number | null; map_center_lng: number | null; map_zoom: number | null }): MapView | null` in `app/lib/map/map-view.ts` (Zod; null when any is null); `getMapView(supabase: AppSupabaseClient): Promise<MapView | null>` in `company.server.ts` (staff-only read; returns null for non-staff because RLS returns no row).
- Produces test helper: `setTestMapView(view: MapView | null): Promise<void>` (admin client).

- [ ] **Step 1: Failing unit tests** `map-view.test.ts`: all three null → `null`; `{40.2015, -77.1889, 11}` (as numbers) → same `MapView`; numeric strings from PostgREST (`"40.201500"`) parse to numbers; one null of three → `null`; lat `91` → throws.
- [ ] **Step 2: Failing integration tests** `company-map.rls.test.ts`: owner updates all three → reads back equal; owner update with only `map_center_lat` set → error code `23514`; office update → 0 rows changed (value unchanged on re-read); crew select on `company_settings` → no row; owner update creates an `audit_log` row whose `after` includes `map_zoom`.
- [ ] **Step 3:** `npm test -- map-view` → FAIL. Chris: `npm run db:test` → company-map FAIL (columns missing).
- [ ] **Step 4:** Implement migration, parser, `getMapView`, helper; amend the Phase 1 plan's Task 10 as listed.
- [ ] **Step 5:** Chris: `npm run db:push:test` (type y) → `npm run db:types` → `npm run db:test` → all pass. Claude: typecheck/lint/test/build against Chris's regenerated types.
- [ ] **Checkpoint.**

### Task 3: Command Center shell (owner, office)

**Files:**
- Modify: `app/lib/auth/nav.ts` (add `icon: NavIconKey` to `NavItem`), `tests/unit/role-nav.test.ts`
- Create: `app/lib/clock.ts`, `app/components/command/LiveClock.tsx`, `TitleBar.tsx`, `IconRail.tsx`, `RailIcons.tsx`, `Panel.tsx`, `CommandShell.tsx`
- Modify: `app/routes/office.tsx` (loader adds `theme` and `company: { name: string; timeZone: string } | null`; component picks the shell)
- Test: `tests/unit/clock.test.ts`, `tests/e2e/command-shell.spec.ts`

**Interfaces:**
- Produces: `type NavIconKey = "home" | "jobs" | "people" | "settings" | "notifications"`; `NavItem = { label: string; to: string; icon: NavIconKey; badge?: "new" }`.
- Produces: `formatClock(now: Date, timeZone: string | undefined): { time: string; date: string }` — `time` is 24-hour `HH:MM:SS`, `date` like `Tuesday, Dec 8, 2026`, via `Intl.DateTimeFormat("en-US", { timeZone })`; `undefined` = device zone.
- Produces: `<LiveClock timeZone={string | undefined} />` renders an empty `<time>` on the server and first client render, then ticks every second after mount (no hydration mismatch). `<Panel title={string} aside?={ReactNode}>` = cut-corner panel with tan header bar and `hud` title. `<CommandShell company user nav>{children}</CommandShell>`: title bar (company wordmark in Instrument Serif, `hud` "Command center" label, `LiveClock`), left `IconRail` (`<nav aria-label="Main">`, one link per `NavItem` with its isometric icon tile and label, active tile tan, `New` marker as in Task 9), content area. Below 1024 px the rail becomes a bottom bar.
- `office.tsx` sets `data-theme={theme}` on the shell's root element.

- [ ] **Step 1: Failing unit tests** `clock.test.ts`: `formatClock(new Date("2026-12-08T13:05:09Z"), "America/New_York")` → `{ time: "08:05:09", date: "Tuesday, Dec 8, 2026" }`; same instant with `"Pacific/Auckland"` → date `"Wednesday, Dec 9, 2026"`. `role-nav.test.ts`: every item for every role has an `icon`; owner icons are `["home","jobs","people","settings","notifications"]`.
- [ ] **Step 2: Failing e2e** `command-shell.spec.ts`: owner home has `[data-theme="command"]`; the banner shows a time matching `/^\d{2}:\d{2}:\d{2}$/` within 3 s; no console message contains `Hydration` or `did not match`; with `company_settings.dba` set (admin) to an 80-character name, on `iphone-webkit` the title bar's `scrollWidth <= clientWidth`; crew home has `[data-theme="daylight"]` (fails until Task 4 too).
- [ ] **Step 3:** Run → FAIL. **Step 4:** Implement. Rail icons are original inline SVG isometric tiles (diamond plinth + glyph), drawn for this product — nothing copied from the reference dashboard. **Step 5:** Claude: typecheck/lint/test/build. Chris: `npm run test:e2e` → `shell.spec.ts` (Task 9) and `command-shell.spec.ts` owner cases pass.
- [ ] **Checkpoint.**

### Task 4: Daylight field shell (crew lead, crew, sub, homeowner) and themed page parts

**Files:**
- Create: `app/components/field/FieldShell.tsx`, `app/components/shell/SignOutButton.tsx`
- Modify: `app/components/shell/PageHeader.tsx` (`PageHeader`, `EmptyState` use theme tokens only: no hard-coded colors), `app/routes/office.tsx`, `app/routes/office._index.tsx`, `office.account.tsx`, `office.notifications.tsx` (markup only: swap layout wrappers to `Panel` / theme tokens; loaders and actions unchanged)
- Delete: `app/components/shell/AppShell.tsx`
- Test: `tests/e2e/command-shell.spec.ts` (add cases)

**Interfaces:**
- Consumes: `Panel`, `LiveClock`, `NavItem.icon`, `shellThemeFor`.
- Produces: `<FieldShell company user nav>{children}</FieldShell>`: navy title bar with 3 px tan rule (wordmark, `hud` role line, `LiveClock`), paper content, bottom `<nav aria-label="Main">` of 60 px tiles (icon + `hud` label) over `env(safe-area-inset-bottom)`; `<SignOutButton className?>` (moved from AppShell, same form).

- [ ] **Step 1: Failing e2e cases**: crew home `[data-theme="daylight"]`; on `iphone-webkit`, every link in `navigation "Main"` has a bounding box height ≥ 48; the account page's "Sign out" button height ≥ 48; owner notifications page renders inside a `Panel` header reading "NOTIFICATIONS" (CSS uppercase; assert with `toHaveText(/notifications/i)`).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Claude: typecheck/lint/test/build; `rg "AppShell" app` → no matches. Chris: `npm run test:e2e` → all of `shell.spec.ts` and `command-shell.spec.ts` pass on both projects.
- [ ] **Checkpoint.** (Chris reviews both looks with `npm run review:accounts` + `npm run dev`.)

### Task 5: Job map stage (MapLibre, OpenFreeMap, empty states, fallback)

**Files:**
- Modify: `package.json`/lock (add `maplibre-gl@6.21.0`, `react-map-gl@8.1.3`)
- Create: `app/lib/map/style.ts`, `app/lib/map/webgl.ts`, `app/components/command/map/JobMapStage.tsx` (lazy shell, server-safe), `app/components/command/map/JobMap.client.tsx` (the map; only imported via `React.lazy`)
- Modify: `app/routes/office._index.tsx` (command theme: loader adds `mapView: MapView | null` from `getMapView` and `activeJobCount: number` = jobs with status in `scheduled`, `in_progress`, `punch_list`; renders `JobMapStage` in a `Panel` titled "Job map")
- Modify: spec §5.3 "Office app layout" bullet: replace "(library chosen in the implementation plan)" with "MapLibre GL via react-map-gl, OpenFreeMap tiles, 3D through react-three-map + React Three Fiber + Drei", and replace "or in low-power mode" with "(browsers cannot detect low-power mode; motion follows `prefers-reduced-motion`)"; `CLAUDE.md` Stack line adds "MapLibre (OpenFreeMap tiles), React Three Fiber + Drei for 3D".
- Test: `tests/unit/map-style.test.ts`, `tests/e2e/job-map.spec.ts`

**Interfaces:**
- Consumes: `MapView`, `getMapView`, `setTestMapView`, `Panel`.
- Produces: `commandMapStyle(): StyleSpecification` — the product's own dark style: background `#081426`, water `#13305A`, roads `rgb(239 230 214 / 0.22)`, major roads tan at 0.45, place labels `#A9B6C8` in a glyph font the source provides, no POI icons. Its `sources` and `glyphs` URLs are copied from OpenFreeMap's published style JSON (`https://tiles.openfreemap.org/styles/liberty`): fetch it in the browser or with WebFetch during implementation and record the exact URLs in a comment with the date read. Attribution string must include `OpenStreetMap`.
- Produces: `hasWebGL(doc: Document): boolean` (tries `webgl2` then `webgl` on a detached canvas).
- Produces: `<JobMapStage mapView={MapView | null} activeJobCount={number} />` — `<section aria-label="Job map">`. States, in order: `mapView === null` → text "Map location not set yet"; no WebGL → "This device can't show the 3D map." (2D fallback panel, same overlay); otherwise the map at `mapView` with pitch 55, bearing −20, `AttributionControl` compact but visible. Overlay always shows `activeJobCount === 0 ? "No active jobs yet" : "Active jobs appear on the map once they have an address."`. Map load errors are caught (`onError` → console.warn once), never thrown.

- [ ] **Step 1: Failing unit test** `map-style.test.ts`: style `version === 8`; has a `background` layer with `#081426`; every layer's `source` exists in `sources`; no layer of type `symbol` uses `icon-image`; attribution of the vector source contains `OpenStreetMap`.
- [ ] **Step 2: Failing e2e** `job-map.spec.ts` (owner): with `setTestMapView(null)` → "Map location not set yet"; with `setTestMapView({ lat: 40.2015, lng: -77.1889, zoom: 11 })` → `region "Job map"` contains a `canvas` and text matching `/OpenStreetMap/`; with an init script that makes `HTMLCanvasElement.prototype.getContext` return null for `webgl`/`webgl2` → "This device can't show the 3D map."; with `page.route("https://tiles.openfreemap.org/**", r => r.abort())` → overlay text matching `/No active jobs yet|Active jobs appear on the map/` still visible and no `pageerror` event; crew never sees `region "Job map"`. `afterAll` restores `setTestMapView(null)`.
- [ ] **Step 3:** Run → FAIL. **Step 4:** Implement; load `maplibre-gl/dist/maplibre-gl.css` only inside the lazy chunk. **Step 5:** Claude: typecheck/lint/test/build, then `rg -l "maplibre" build/client/assets` lists no `entry.client`/root chunk. Chris: `npm ci`, `npm run test:e2e` → pass.
- [ ] **Checkpoint.**

### Task 6: Company beacon in 3D (react-three-map, R3F, Drei)

**Files:**
- Modify: `package.json`/lock (add `three@0.187.0`, `@types/three@0.187.0` (dev), `@react-three/fiber@9.8.2`, `@react-three/drei@10.7.9`, `react-three-map@1.0.2`)
- Create: `app/components/command/map/CompanyBeacon.tsx`, `app/lib/map/beacon.ts`
- Modify: `app/components/command/map/JobMap.client.tsx` (mount `Canvas` from `react-three-map/maplibre` at `mapView` with `CompanyBeacon`)
- Test: `tests/unit/beacon.test.ts`, `tests/e2e/job-map.spec.ts` (add case)

**Interfaces:**
- Produces: `beaconPulse(seconds: number, reducedMotion: boolean): number` — ring scale: `1` when `reducedMotion`; otherwise `1 + ((seconds % 2.4) / 2.4) * 0.8` (period 2.4 s, matching the mockup's pulse). `<CompanyBeacon reducedMotion={boolean} />` — Drei `Cylinder` (radius 40 m, height 220 m, tan `#C8A878`, emissive 0.6) plus a Drei `Ring` on the ground scaled by `beaconPulse` in `useFrame`. Sets `data-beacon="ready"` on the stage section from the Canvas `onCreated` callback (lift through a prop `onReady: () => void`).
- This is the layer that Phase 7 job columns join; no job geometry is added now.

- [ ] **Step 1: Failing unit test**: `beaconPulse(0,false) === 1`; `beaconPulse(1.2,false)` ≈ `1.4`; `beaconPulse(2.4,false) === 1`; `beaconPulse(1.2,true) === 1`.
- [ ] **Step 2: Failing e2e case**: with a map view set, `region "Job map"` gets `data-beacon="ready"` within 10 s on `desktop-chromium` and `iphone-webkit`; no `pageerror`.
- [ ] **Step 3:** Run → FAIL. **Step 4:** Implement. If react-three-map 1.0.2 does not run with maplibre-gl 6.21 (it declares `maplibre-gl >= 4`), stop and report to Chris with the error before trying any other library. **Step 5:** Claude: typecheck/lint/test/build and the `rg` bundle check from Task 5 (also for `three`). Chris: `npm ci`, `npm run test:e2e` → pass; view the owner home in `npm run dev`.
- [ ] **Checkpoint.**

### Task 7: Owner/office home panels and handoff

**Files:**
- Modify: `app/routes/office._index.tsx` (command theme layout: stage center; right column panels), no new server helpers: use the existing `listNotifications(ctx, { limit: 3 })` and `unreadCount(ctx)` from `app/lib/notifications.server.ts`
- Modify: `docs/superpowers/handoffs/2026-12-08-phase-1-handoff.md` (design hold lifted; Command Center plan done; next is Phase 1 Task 10)
- Test: `tests/e2e/command-shell.spec.ts` (add cases)

**Interfaces:**
- Panels, all from real Phase 1 data, each with an honest empty line: "Today" — unread notification count; "Notifications" — latest 3 (title + relative time), empty "Nothing yet"; "Jobs" — count per status using `jobStatusLabel`, empty "No jobs yet"; "Team" — users with `profiles.status = 'active'` counted per `profiles.role`, labelled with `roleLabel` (owner/office can read all profiles under the 0001 policies). Daylight home keeps "Your jobs" list in `Panel`s.

- [ ] **Step 1: Failing e2e**: owner home shows panels "Today", "Notifications", "Jobs", "Team"; "Team" lists "Owner" with a count ≥ 1; after `createJob("Panel Test Job")` the "Jobs" panel shows "Pre-construction" with a count ≥ 1; page text contains no `null`, `undefined` or `NaN`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Full verification: Claude `npm run typecheck && npm run lint && npm test && npm run build`; Chris `npm run db:test && npm run test:e2e`, pasting the summary lines.
- [ ] **Checkpoint:** Chris signs off the Command Center shell; Phase 1 resumes at Task 10 (settings screens in this design, including the map location field).
