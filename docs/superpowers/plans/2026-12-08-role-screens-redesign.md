# Role Screens Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every role its own area and shell matching the five locked mockups (Command Center, homeowner portal, trade partner portal, crew field phone, sign-in), building every element Phase 1 data can fill and nothing else.

**Architecture:** Four route areas (`/office`, `/portal`, `/sub`, `/field`), each with a layout that checks the role and redirects others to their own home. Two shell families share components: dark (Command Center, homeowner and trade partner portals) and daylight (field). Brand art (logo for light screens, logo for dark screens, square icon, sign-in picture) comes from company settings through migration 0016. Nothing Osborn-specific lives in code.

**Tech Stack:** React Router v7 framework mode, TypeScript strict, Tailwind v4, shadcn/ui, Supabase (RLS, security-definer functions, Storage), MapLibre GL 6 + react-map-gl, Vitest (unit/isolated/integration), Playwright (chromium + iphone-webkit).

**Spec:** `docs/superpowers/specs/2026-12-08-role-screens-redesign-design.md` (approved 8 Dec 2026), with the mockups in `docs/design/2026-12-08-locked-mockups/`. Base spec: `docs/superpowers/specs/2026-12-07-osborn-platform-and-foundation-design.md`.

## Global Constraints

- Every screen matches its locked mockup. Any element whose data arrives in a later phase is **absent**: no placeholder, no "coming soon", no disabled tile.
- Cut corners stay exactly as they are (`panel-cut`, 16 px). Do not change them.
- No `@ts-ignore`, `as any`, `eslint-disable`, `ignoreBuildErrors`, mock data or unfinished code. Complete files.
- No Osborn name, artwork or colors hard-coded. Brand art comes only from company settings. Fallback is the company name in the wordmark style, never a monogram.
- Status colors always come with a text label. Field targets ≥ 48 px, primary actions ≥ 56 px. `prefers-reduced-motion` respected. AA contrast or better on both themes.
- Areas: owner, office → `/office`. Homeowner → `/portal`. Sub → `/sub`. Crew lead, crew → `/field`. Owner settings stay at `/office/settings`.
- Clock: 12-hour `h:mm AM/PM` with the date line `EEE, MMM d` in uppercase HUD style, company timezone (mockup: "10:24 AM" / "TUE, JAN 28").
- Terrain: AWS Open Data Terrain Tiles `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`, `encoding: "terrarium"`. Attribution required, linked to `https://github.com/tilezen/joerd/blob/master/docs/attribution.md`. Failure must leave the map drawn without relief.
- Next migration number: **0016**. Chris runs every Supabase and e2e command. Production `cggyplbjclillyggwuts` is never touched.
- Workflow: edit in `$HOME/work/osborn`, run typecheck / lint / `npm test` / build there, rsync to the repo using the standard excludes. Add stand-in types for 0016 to the mirror's `database.types.ts` until Chris runs `db:types`. Chris commits; never commit, branch or push.

## Review Focus

1. **A homeowner who is on two jobs, or on none.** Expected: a switcher with both jobs, defaulting to the most recently created one. With no jobs, an honest empty state plus the office contact, not a crash or a blank heading. *Tests: Task 9.*
2. **An old notification or email link pointing at `/office…` opened by a homeowner, sub or crew member.** Expected: they land on the same page in their own area (notifications, account) or on their home, never in a redirect loop. *Tests: Task 1 (`areaRedirect`) and Task 2 (e2e).*
3. **Company settings with no dark logo, icon or sign-in picture uploaded** (Testing today). Expected: the wordmark text in the right color on every shell, and a sign-in page with no broken image. *Tests: Task 4 (fallback chain) and Task 12 (e2e).*
4. **The terrain tile host is slow or unreachable.** Expected: the map still renders roads, water, labels and HQ, and no error is thrown. *Tests: Task 8.*
5. **A sub company with no trade set, or a crew member whose job has no crew lead.** Expected: the trade label is simply absent, and the job card shows no phone line, with no "null" text. *Tests: Tasks 10 and 11.*

---

### Task 1: Area rules

**Files:**
- Create: `app/lib/auth/areas.ts`
- Test: `tests/unit/areas.test.ts`

**Interfaces:**
- Produces:
  - `type Area = "office" | "portal" | "sub" | "field"`
  - `areaFor(role: AppRole): Area`
  - `homePathFor(role: AppRole): "/office" | "/portal" | "/sub" | "/field"`
  - `areaRedirect(role: AppRole, pathname: string): string | null`. Returns `null` when the path is in the role's own area. Otherwise it returns the same sub-page in the role's area when that sub-page exists there (`notifications`, `account`), else the role's home. `/office/settings/*` for a non-org role → the role's home.
  - `const AREA_SUBPAGES = ["notifications", "account"] as const`

- [ ] **Step 1: Write the failing tests**

```ts
describe("areas", () => {
  it("maps roles to areas", () => {
    expect(areaFor("owner")).toBe("office"); expect(areaFor("office")).toBe("office");
    expect(areaFor("homeowner")).toBe("portal"); expect(areaFor("sub")).toBe("sub");
    expect(areaFor("crew_lead")).toBe("field"); expect(areaFor("crew")).toBe("field");
  });
  it("home paths", () => { expect(homePathFor("homeowner")).toBe("/portal"); expect(homePathFor("crew")).toBe("/field"); });
  it("own area: no redirect", () => {
    expect(areaRedirect("homeowner", "/portal/notifications")).toBeNull();
    expect(areaRedirect("office", "/office/settings")).toBeNull();
  });
  it("old /office links move to the same page in the reader's area", () => {
    expect(areaRedirect("homeowner", "/office/notifications")).toBe("/portal/notifications");
    expect(areaRedirect("sub", "/office/account")).toBe("/sub/account");
    expect(areaRedirect("crew", "/office")).toBe("/field");
    expect(areaRedirect("crew", "/office/people")).toBe("/field");
    expect(areaRedirect("sub", "/office/settings/financial")).toBe("/sub");
  });
  it("staff outside /office go home to /office", () => {
    expect(areaRedirect("owner", "/portal")).toBe("/office");
    expect(areaRedirect("office", "/field/notifications")).toBe("/office/notifications");
  });
  it("never redirects to the path it was given", () => {
    for (const role of APP_ROLES) for (const p of ["/office", "/portal", "/sub", "/field", "/office/notifications"]) {
      expect(areaRedirect(role, p)).not.toBe(p);
    }
  });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/areas.test.ts`. Expect FAIL (module not found).
- [ ] **Step 3: Implement** `app/lib/auth/areas.ts`. Use an exhaustive `switch` on role, like `shell-theme.ts`.
- [ ] **Step 4: Run** the same command. Expect PASS.

---

### Task 2: Area routes, layouts, guards and landing

**Files:**
- Modify: `app/routes.ts`, `app/routes/office.tsx`, `app/lib/auth/nav.ts`, `app/routes/auth.sign-in.tsx` (`HOME`), `app/routes/auth.callback.tsx`, `app/routes/invite.$token.tsx`, `app/routes/office.notifications.tsx`, `app/routes/office.account.tsx`
- Create: `app/routes/portal.tsx`, `app/routes/sub.tsx`, `app/routes/field.tsx`, `app/lib/auth/area-guard.server.ts`
- Remove: `app/lib/theme/shell-theme.ts` and `tests/unit/shell-theme.test.ts` (replaced by `areaFor`)
- Test: `tests/unit/role-nav.test.ts` (rewrite), `tests/e2e/areas.spec.ts` (new), and update `tests/e2e/shell.spec.ts` and `tests/e2e/command-shell.spec.ts` for the new URLs

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `requireArea(request: Request, area: Area): Promise<Session>` in `area-guard.server.ts`. Calls `requireUser`, then `throw redirect(areaRedirect(...), { headers })` when needed.
  - `navItemsFor(role: AppRole, flags: { hasUnread: boolean }): NavItem[]`, with paths in the role's own area. `NavIconKey` adds `"job-map"`.
  - Routes `portal`, `sub` and `field`, each with an index, `notifications` and `account`. The notifications and account pages reuse the existing route modules through explicit `id`s (`portal-notifications`, `sub-account` and so on).
- Phase 1 nav, desktop rail / phone bar:
  - owner and office: `Job map` (`/office`).
  - homeowner: `Home` (`/portal`).
  - sub: `Home` (`/sub`).
  - crew lead and crew: `Today` (`/field`).
  - Notifications, Account, Settings (owner) and Sign out move to the account menu (Task 6). On the Command Center phone layout they also go under **More** (Task 7).

- [ ] **Step 1: Rewrite `role-nav.test.ts`.** Owner and office get `["Job map"]` at `/office`. Homeowner gets `["Home"]` at `/portal`. Sub gets `["Home"]` at `/sub`. Crew lead and crew get `["Today"]` at `/field`. Keep the check that every nav path is declared in `app/routes.ts`, now for all four area prefixes.
- [ ] **Step 2: Write `tests/e2e/areas.spec.ts`.** Sign in as each review account (owner, office, crew lead, crew, sub, homeowner) using `tests/e2e/support/auth.ts`, and assert the landing URL is `homePathFor(role)`. Then `goto("/office/notifications")` as the homeowner and expect `/portal/notifications`. `goto("/portal")` as the owner and expect `/office`. `goto("/office/settings")` as crew and expect `/field`.
- [ ] **Step 3: Run** `npx vitest run tests/unit/role-nav.test.ts`. Expect FAIL. The e2e spec is run by Chris in Step 6.
- [ ] **Step 4: Implement.**
  - Each area layout loader calls `requireArea`.
  - `office.tsx` always renders `CommandShell`.
  - `portal.tsx` and `sub.tsx` render `PortalShell` (Task 6). Until Task 6 lands, they render `CommandShell` so the build stays green.
  - `field.tsx` renders `FieldShell`.
  - The sign-in default, the auth callback, invitation redemption and the account page's links use `homePathFor(role)`. `safeRedirectPath` fallbacks become the role's home after sign-in.
- [ ] **Step 5: Run** `npm run typecheck && npm run lint && npm test && npm run build`. Expect all green.
- [ ] **Step 6: Chris runs** `npx playwright test tests/e2e/areas.spec.ts tests/e2e/shell.spec.ts tests/e2e/command-shell.spec.ts`. Expect PASS on both projects.

---

### Task 3: Migration 0016 (brand art, public paths, area-aware notifications)

**Files:**
- Create: `supabase/migrations/0016_brand_assets_and_areas.sql`
- Test: `tests/integration/brand-assets.test.ts` (new), `tests/isolated/audit-coverage.test.ts` (the new columns are audited through the existing `company_settings` capture; update its lists only if the guard reports them)

**Interfaces:**
- Produces:
  - `company_settings` gains `logo_dark_file_id uuid`, `icon_file_id uuid` and `sign_in_image_file_id uuid`, each `references public.files(id) on delete set null`. Owner-only write, by extending the existing column grant.
  - `company_public` is recreated with the same columns plus `logo_path`, `logo_dark_path`, `icon_path` and `sign_in_image_path` (text, nullable). Each is the public-site object path of the referenced file, and only when that file's `bucket = 'public-site'`, so a private file can never surface. Grants are unchanged (anon and authenticated select).
  - `public.home_path_for(p_user uuid) returns text`: `/office`, `/portal`, `/sub` or `/field` from the user's role. Security definer, fixed `search_path`, execute revoked from public.
  - `notify_job_member_added` uses `public.home_path_for(new.user_id)` instead of `'/office'`.

- [ ] **Step 1: Write `brand-assets.test.ts`** using `tests/integration/support`:
  - Anon `select logo_path, logo_dark_path, icon_path, sign_in_image_path from company_public` returns one row (nulls allowed).
  - Office updating `icon_file_id` is refused, and owner's update succeeds.
  - Setting `logo_dark_file_id` to a **private** file leaves `logo_dark_path` null.
  - Adding a homeowner to a job creates a `job_assigned` notification whose `link_path = '/portal'`. For a sub it's `'/sub'`, and for crew it's `'/field'`.
- [ ] **Step 2: Chris runs** `npm run db:test -- tests/integration/brand-assets.test.ts` before pushing. Expected failures, all four tests: the missing columns error on the first three, and `link_path` is `'/office'` on the fourth.
- [ ] **Step 3: Write the migration.** Prove it offline first in PGlite (`$HOME/work/pgrepro/harness.mjs`) with anon, office, owner and member sessions. Add stand-in types to the mirror's `database.types.ts`.
- [ ] **Step 4: Chris runs** `npm run db:push:test`, `npm run db:types`, `npm run db:test`, then the four checks. Expect all green.

---

### Task 4: Brand data and uploads

**Files:**
- Create: `app/lib/brand.server.ts`, `app/lib/brand.ts`
- Modify: `app/lib/company.server.ts` (generalize `saveCompanyLogo`), `app/routes/office.settings._index.tsx`, `app/routes/office.tsx`, `app/routes/portal.tsx`, `app/routes/sub.tsx`, `app/routes/field.tsx`
- Test: `tests/unit/brand.test.ts` (extend the existing file), `tests/e2e/settings.spec.ts` (extend)

**Interfaces:**
- Consumes: Task 3 columns.
- Produces:
  - `type BrandSlot = "logo" | "logo_dark" | "icon" | "sign_in_image"`
  - `saveBrandAsset(ctx: ServerCtx, slot: BrandSlot, bytes: Buffer, originalName: string | null): Promise<string>`. This is the existing logo pipeline with the slot's column. `saveCompanyLogo` is removed and its callers updated.
  - `type Brand = { name: string; timeZone: string; phone: string | null; email: string | null; logoLight: string | null; logoDark: string | null; icon: string | null; signInImage: string | null }` (URLs)
  - `getBrand(supabase: AppSupabaseClient): Promise<Brand | null>` in `brand.server.ts`. Reads `company_public` and builds public URLs with `storage.from("public-site").getPublicUrl(path)`. Works anonymously.
  - `wordmarkSource(brand: Brand, surface: "dark" | "light"): { kind: "image"; src: string } | { kind: "text"; name: string }` in `brand.ts`. Dark surfaces use `logoDark`, falling back to text. Light surfaces use `logoLight`, falling back to text. Never the other surface's logo.

- [ ] **Step 1: Failing unit tests** for `wordmarkSource`:
  - dark with `logoDark` → image.
  - dark with only `logoLight` → text with the name.
  - light with `logoLight` → image.
  - neither → text.
- [ ] **Step 2: Extend `settings.spec.ts`.** The owner uploads a PNG to each new field ("Logo on dark backgrounds", "App icon", "Sign-in picture") and sees its preview. Office sees no upload controls.
- [ ] **Step 3: Run** the unit test. Expect FAIL.
- [ ] **Step 4: Implement.** The settings screen gets three more `SettingField` uploads under the logo, with `intent` values `logo_dark`, `icon` and `sign_in_image` and the same size limit and messages. Each layout loader returns `brand` from `getBrand`.
- [ ] **Step 5: Run** the four checks. Expect green. **Chris runs** `npx playwright test tests/e2e/settings.spec.ts`.

---

### Task 5: Clock and display font

**Files:**
- Modify: `app/lib/clock.ts`, `app/components/command/LiveClock.tsx`, `app/styles/app.css`, `package.json`
- Create: `docs/design/2026-12-08-locked-mockups/display-serif-candidates.html` (comparison sheet, Step 1)
- Test: `tests/unit/clock.test.ts`

**Interfaces:**
- Produces:
  - `formatClock(now: Date, timeZone: string | undefined): { time: string; meridiem: "AM" | "PM"; date: string }`, giving for example `{ time: "10:24", meridiem: "AM", date: "TUE, JAN 28" }`.
  - CSS token `--font-heading` and utility `font-heading` for the new display serif. `font-display` (Instrument Serif) stays.

- [ ] **Step 1: Font checkpoint.** Build the comparison sheet: "Command Center", "Sign in", "Your kitchen renovation" and "Needs you", each in roman and italic, set in Playfair Display, Fraunces and Libre Caslon Text, next to crops of the locked mockups. Send it to Chris. **Stop until he picks one.**
- [ ] **Step 2: Failing tests.** `formatClock(new Date("2027-01-28T15:24:09Z"), "America/New_York")` returns `{ time: "10:24", meridiem: "AM", date: "THU, JAN 28" }`. Midnight gives `"12:00"` and `"AM"`. Noon gives `"12:00"` and `"PM"`.
- [ ] **Step 3: Run** `npx vitest run tests/unit/clock.test.ts`. Expect FAIL.
- [ ] **Step 4: Implement.** Use `Intl.DateTimeFormat` with `hour: "numeric", minute: "2-digit", hourCycle: "h12"` and `formatToParts`. `LiveClock` shows the time in large HUD digits, the meridiem smaller, and the date below in HUD caps. Install the chosen `@fontsource` package and self-host it like the others.
- [ ] **Step 5: Run** the four checks. Expect green.

---

### Task 6: Dark shell family (title bar, rail, account menu)

**Files:**
- Create: `app/components/brand/Wordmark.tsx`, `app/components/shell/AccountMenu.tsx`, `app/components/portal/PortalShell.tsx`
- Modify: `app/components/command/CommandShell.tsx`, `app/components/command/TitleBar.tsx`, `app/components/command/IconRail.tsx`, `app/components/command/RailIcons.tsx`, `app/routes/portal.tsx`, `app/routes/sub.tsx`
- Test: `tests/e2e/command-shell.spec.ts`, `tests/e2e/portal-shell.spec.ts` (new)

**Interfaces:**
- Consumes: `Brand` and `wordmarkSource` (Task 4), `formatClock` (Task 5), `navItemsFor` (Task 2).
- Produces:
  - `Wordmark({ brand, surface, size }: { brand: Brand; surface: "dark" | "light"; size: "lg" | "md" | "sm" })`. The image has `alt={brand.name}`. Text mode shows the name in spaced serif caps.
  - `AccountMenu({ user, items }: { user: { displayName: string; initials: string; roleLabel: string }; items: NavItem[] })`. An initials circle that opens a menu with the given items plus Sign out. Keyboard and screen-reader accessible (Radix dropdown).
  - `PortalShell({ brand, portalLabel, trade, user, nav, menu, children })`. `portalLabel` is `"Homeowner portal"` or `"Trade partner portal"`. `trade: string | null` is shown only for subs.
- Layouts:
  - **Command Center** (mockup `command-center.png`): centered `Wordmark` (dark), "Command Center" in `font-heading` italic at top left, the clock at top right, the `AccountMenu` at the right of the clock with Notifications, Account, Settings (owner) and Sign out.
  - **Portals** (`homeowner-portal.png`, `trade-partner-portal.png`): `Wordmark` at the left, the portal label in `font-heading` italic (homeowner) or HUD caps (trade partner, plus the trade), the `AccountMenu` circle at the right. A side rail on desktop and a bottom bar on phones.

- [ ] **Step 1: e2e assertions.**
  - Owner at `/office` sees the heading "Command Center" and the clock text matching `/\d{1,2}:\d{2}/` with `AM` or `PM`.
  - Opening the account menu shows Notifications, Account, Settings and Sign out.
  - As office, there's no Settings item.
  - The homeowner at `/portal` sees "Homeowner portal". The sub at `/sub` sees "Trade partner portal" and the company's trade when it's set.
  - Run on both projects.
- [ ] **Step 2: Implement the components.** Remove the old 40×40 house SVG and the divider gradient from `TitleBar`. Keep `panel-cut` untouched.
- [ ] **Step 3: Run** the four checks. Expect green. **Chris runs** `npx playwright test tests/e2e/command-shell.spec.ts tests/e2e/portal-shell.spec.ts`.

---

### Task 7: Command Center home panels and phone layout

**Files:**
- Modify: `app/routes/office._index.tsx`, `app/lib/jobs.ts` (status colors)
- Create: `app/components/command/StatusBadge.tsx`, `app/components/command/MoreSheet.tsx`
- Test: `tests/unit/job-status.test.ts` (extend), `tests/e2e/command-shell.spec.ts` (extend)

**Interfaces:**
- Produces:
  - `jobStatusTone(status: string): "progress" | "finishing" | "scheduled" | "estimate" | "neutral"`, mapped in `jobs.ts` to the spec §5.3 status colors: in progress tan, scheduled paper, punch list `#E58A3A`, estimate out `#6F8FB8`. Finishing uses the mockup's green.
  - `StatusBadge({ status })`: label plus tone, outlined pill as in the mockup.
- Home layout:
  - **Desktop:** the map stage at left, and the Notifications panel at right (the mockup's Today slot is absent until Phase 7). Under the map, Recent Jobs and Job Status (the Team slot is absent).
  - **Phone:** wordmark and title, Notifications, map, Recent Jobs, then Job Status.
  - Remove the current "Today" (counts) and "Team" (role tally) panels.
  - Recent Jobs rows show the name and a `StatusBadge`, with no chevron and no link until Phase 7.
  - The Notifications panel lists up to 3 items (title, body first line, time) with "View all".
- **Phone bottom bar:**
  - Home → `/office`.
  - Job Map → `/office#job-map`, scrolling to the map. A Phase 1 element; it gets its own screen in Phase 7.
  - More → `MoreSheet` with Notifications, Account, Settings (owner) and Sign out.

- [ ] **Step 1: Failing unit test.** `jobStatusTone` covers every entry of `JOB_STATUSES`. No status maps to `"neutral"` except unknown strings.
- [ ] **Step 2: e2e.** The owner home has panels titled "Notifications", "Recent Jobs" and "Job Status", and no panel titled "Today" or "Team". On `iphone-webkit`, the bottom bar shows Home, Job Map and More, and More opens with Settings.
- [ ] **Step 3: Implement** and run the four checks. Expect green. **Chris runs** the e2e.

---

### Task 8: Terrain job map

**Files:**
- Modify: `app/lib/map/style.ts`, `app/components/command/map/JobMap.client.tsx`, `app/components/command/map/JobMapStage.tsx`
- Create: `app/components/command/map/NorthArrow.tsx`, `app/components/command/map/HqMarker.tsx`
- Test: `tests/unit/map-style.test.ts` (extend)

**Interfaces:**
- Produces:
  - `TERRAIN_TILES` and `TERRAIN_ATTRIBUTION` constants.
  - `commandMapStyle()` gains a `terrain` source (`type: "raster-dem"`, `encoding: "terrarium"`, `tileSize: 256`, `maxzoom: 15`, attribution) and a `hillshade` layer, inserted directly above `landcover`. The hillshade uses `hillshade-shadow-color` deep navy and `hillshade-highlight-color` tan at low opacity, tuned against the mockup.
  - Place labels in serif caps from a fontstack OpenFreeMap actually serves. Check `https://tiles.openfreemap.org/fonts/` before choosing, and record the choice in a comment.
  - `HqMarker`: a tan pin with a house glyph and an "HQ" label at the company map view.
  - `NorthArrow`.
  - The MapLibre `ScaleControl` in miles (`unit: "imperial"`).

- [ ] **Step 1: Failing tests.**
  - The style has a source `terrain` with `encoding === "terrarium"` and a tiles URL equal to the constant.
  - A layer `hillshade` exists, sits above `landcover` and below `water`.
  - The terrain source's attribution contains the Joerd attribution link.
- [ ] **Step 2: Run** `npx vitest run tests/unit/map-style.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement.** A terrain tile error must not raise. Register `map.on("error")` and ignore errors whose `sourceId === "terrain"`, so the rest of the map keeps drawing. The 2D fallback is unchanged.
- [ ] **Step 4: Run** the four checks. Expect green. **Chris runs** `npx playwright test tests/e2e/job-map.spec.ts`.

---

### Task 9: Homeowner portal home

**Files:**
- Create: `app/routes/portal._index.tsx`, `app/lib/portal.server.ts`
- Test: `tests/unit/portal-jobs.test.ts`, `tests/e2e/portal-home.spec.ts`

**Interfaces:**
- Consumes: `Brand` (Task 4), `requireArea` (Task 2), `StatusBadge` (Task 7).
- Produces:
  - `pickJob<T extends { id: string; created_at: string }>(jobs: T[], requested: string | null): T | null`. Returns the requested job if it's in the list, else the newest, else `null`.
  - The loader reads the user's jobs (RLS limits them to membership) and `?job=`.
- Layout (`homeowner-portal.png`):
  - The job name as the heading in `font-heading`, with its `StatusBadge`.
  - A switcher (select with ≥ 2 jobs, labelled "Your projects").
  - A "Contact the office" panel with phone (`tel:`) and email (`mailto:`), each omitted when null. "Message the office" in-app arrives in Phase 6.
  - A Notifications panel (latest 3).
  - **No jobs:** the heading "Welcome", text saying the office will add your project here, and the contact panel.

- [ ] **Step 1: Failing unit tests for `pickJob`:**
  - Requested and present → that job.
  - Requested but absent → newest.
  - Empty list → `null`.
- [ ] **Step 2: e2e.** The review homeowner (on one job) sees the job name heading and the contact panel. A second test adds a second job through the review-accounts tooling, if it supports that, and checks the switcher. Otherwise the switcher test is limited to the unit test, and the e2e covers the single-job case.
- [ ] **Step 3: Implement**, run the four checks. **Chris runs** the e2e.

---

### Task 10: Trade partner portal home

**Files:**
- Create: `app/routes/sub._index.tsx`
- Test: `tests/e2e/sub-home.spec.ts`

**Interfaces:**
- Consumes: Tasks 2, 4, 6 and 7. `sub_companies.trade` through the user's own company row (RLS: that company's users read it).
- Layout (`trade-partner-portal.png`):
  - Heading "Your jobs" in `font-heading`.
  - A panel per job, showing the name and `StatusBadge`.
  - A "Contact the office" panel (phone and email, omitted when null).
  - A Notifications panel.
  - The title bar shows the trade only when it isn't null or blank.
  - "Your next visit", "Your scope" and "Your paperwork" are absent until Phases 7, 10 and 11.
  - No jobs: "No jobs yet. The office will add you to a job here."

- [ ] **Step 1: e2e.** The review sub sees "Trade partner portal", its job name, and no text "null". With the trade cleared by the owner through review tooling, no trade label is shown.
- [ ] **Step 2: Implement**, run the four checks. **Chris runs** the e2e.

---

### Task 11: Crew field "Today"

**Files:**
- Create: `app/routes/field._index.tsx`
- Modify: `app/components/field/FieldShell.tsx`
- Test: `tests/e2e/field-today.spec.ts`

**Interfaces:**
- Consumes: Tasks 2, 4, 5 and 7, and `rpc("job_contacts", { p_job })` (existing, 0002). Returns `{ user_id, display_name, job_role, phone }[]`, where `phone` is non-null only for a crew lead seen by crew.
- Layout (`crew-field-phone.png`):
  - Navy title bar with `Wordmark` (dark) at the left and the role in tan HUD caps at the right. The clock moves into the page header.
  - "Today" in `font-heading` with the date (`formatClock(...).date` in sentence case, for example "Thu, June 11").
  - A job card per assigned job: the name in `font-heading`, the status as text, and for crew, "Crew lead: {name} · {phone}" as a `tel:` link when the phone is present.
  - Bottom bar: Today only.
  - **Desktop:** the content column is centered at `max-w-md`, and the bottom bar becomes a slim left rail at `lg` and up. No full-width bar with spread-out buttons.

- [ ] **Step 1: e2e.** On iphone-webkit, the review crew member sees "Today" and their job card with the crew lead line. The crew lead sees their card without a phone line for themselves. On chromium at 1440 px, the bottom bar isn't visible and the rail is.
- [ ] **Step 2: Implement**, run the four checks. **Chris runs** the e2e.

---

### Task 12: Sign-in redesign

**Files:**
- Modify: `app/routes/auth.sign-in.tsx`, `app/components/shell/AuthFrame.tsx`
- Test: `tests/e2e/auth.spec.ts` (extend)

**Interfaces:**
- Consumes: `getBrand` (Task 4, anonymous), `Wordmark`.
- Layout (`sign-in.png`):
  - **Desktop:** left half navy with `brand.signInImage` as a cover image (`alt=""`, decorative) and `Wordmark` (dark) on top. When there's no image, plain navy with the wordmark.
  - **Right half:** paper with a 48 px cut corner at the top right. "Sign in" in `font-heading` italic, a tan rule, "Enter your email to receive a sign-in link.", the email field, and the navy primary button "Email me a sign-in link" with an envelope icon. Then "For homeowners, trade partners, and staff.", a tan rule, and the "Staff password sign-in →" link.
  - **Phone:** the image band on top, the form below.
  - `?method=password` shows the existing email and password form with a "Use an email link instead" link. The existing `reason` messages keep showing above the form.

- [ ] **Step 1: e2e.**
  - `/auth/sign-in` shows the heading "Sign in", the button "Email me a sign-in link", and no password field.
  - Clicking "Staff password sign-in" shows a password field.
  - The existing owner password sign-in test still passes through that link.
  - `?reason=link-expired` shows its message.
  - The page has no broken image when the Testing company has no sign-in picture.
- [ ] **Step 2: Implement**, run the four checks. **Chris runs** `npx playwright test tests/e2e/auth.spec.ts`.

---

### Task 13: Osborn wordmark artwork (installation asset)

**Files:**
- Create: `docs/design/2026-12-08-locked-mockups/osborn-wordmark-tan.png`, `osborn-wordmark-navy.png`, `osborn-icon.png`, and the `.svg` sources

- [ ] **Step 1: Build the lockup.** Take the eagle from `osborn-eagle-emblem.png`, recolored tan `#C8A878` and navy `#0F2340` on a transparent background. "SBORN" goes after it, with "RENOVATIONS" stacked and letter-spaced underneath, as in the mockups. Set the text in the display serif Chris picked in Task 5 and convert it to outlines. Export each version at 2400 px wide. Export the icon as a 1024 × 1024 square: tan eagle on navy.
- [ ] **Step 2: Send Chris the renders on navy and on paper. Stop until he approves.**
- [ ] **Step 3: Chris uploads** them in Testing through Company settings (logo = navy, logo on dark = tan, icon) and checks every shell.

---

### Task 14: Records and visual sign-off

**Files:**
- Modify: base spec §5.3, §5.4 and §6.5; `CONTRACTOR-OS-BLUEPRINT.md` (rail: Plans → Phase 7, Archive → Phase 12; the per-phase mockup elements from the design doc §5); `CLAUDE.md` (locked mockups location and the "every screen matches its mockup" rule); the handoff; the ledger.
- Create: `tests/e2e/visual-signoff.spec.ts`. Not part of `npm run test:e2e`'s default run: tagged `@signoff` and excluded by `grepInvert` in `playwright.config.ts`.

- [ ] **Step 1: Write the sign-off spec.** It screenshots every area home and the sign-in page at 1440 × 1000 (chromium) and on iphone-webkit into `test-results/signoff/`.
- [ ] **Step 2: Update the records listed above.**
- [ ] **Step 3: Chris runs** `npx playwright test --grep @signoff` and compares the screenshots with the locked mockups. Each difference he lists becomes a fix before this plan closes.
