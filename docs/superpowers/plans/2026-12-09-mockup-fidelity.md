# Mockup Fidelity Pass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close every difference between the sign-off screenshots (9 Dec 2026, `test-results/signoff/`) and the locked mockups in `docs/design/2026-12-08-locked-mockups/`, so each signed-in screen and the sign-in page carry the mockup style.

**Architecture:** Only presentation changes. Theme tokens in `app/styles/app.css` move the dark family to the mockups' near-black navy with gold panel borders. The shells (`CommandShell`, `PortalShell`, `FieldShell`) gain the mockup frame, title bars and navigation styles. The Job Map gets a tan mile ruler. No database, route or loader changes.

**Tech Stack:** React Router v7, Tailwind CSS v4, react-map-gl/maplibre, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-role-screens-redesign-design.md` (§5 element map, §8 typography) plus the locked mockups. Chris's ruling, 9 Dec 2026: "the mockup style is what I want". He likes the gold borders around items and the darker background, and he made the mockups himself.

## Global Constraints

- Do not change the cut corners (`panel-cut` utility stays exactly as it is). New framed elements reuse it; they never redefine it.
- Brand colors and art come from company settings. Gold in the shells uses the theme tokens (`--color-line*`, `accent`), never a hard-coded Osborn value outside `app.css` product tokens.
- Fonts: Playfair Display for headings, Hanken Grotesk for interface text, Chakra Petch (`hud`) for HUD labels and figures.
- Never: Inter or system-font headings, the default shadcn theme, purple gradients, blue sci-fi glow, large soft shadows, emoji icons, decorative card accent bars.
- Later-phase elements (Today, Team, Needs you, Payments, Your next visit, My clock, tasks, and the rest in spec §5) are not added. No placeholders.
- Touch targets stay 48px or more on phones; status colors keep their labels.
- Gate before handback: `npm run typecheck && npm run lint && npm test && npm run build` all exit 0. Chris runs `npm run test:e2e` and `npx playwright test --grep @signoff`.

## Review Focus

1. A long job name or notification title on a 393px phone: no page scrolls sideways (Task 1 e2e).
2. A company with no uploaded logo: the text wordmark still sits left on desktop portals and doesn't overflow the phone title bar (Task 4 e2e on the text fallback is covered by the existing `wordmark.test.ts`; Task 4 adds the overflow check).
3. Map zoomed far in or out: the ruler still picks a whole-number span and its labels never collide (Task 5 unit tests at 0.2 mi and 400 mi).
4. Desktop window shorter than the rail's content: the framed shell scrolls the stage, never clips the account menu (Task 2 e2e at 1280×720).
5. Keyboard focus inside the framed stage and the new nav styles: focus rings stay visible (Task 3 e2e tab-through on the rail).

---

### Task 1: No sideways scroll on phones; panel titles wrap

**Files:**
- Modify: `app/routes/office._index.tsx` (outer grid and the nested `order-3` grid), `app/routes/portal._index.tsx` (panel grid), `app/routes/sub._index.tsx` (panel grid, for the same rule)
- Modify: `app/components/command/Panel.tsx` (title span)
- Test: `tests/e2e/phone-width.spec.ts` (new)

Root cause: on phones these grids have no column template, so the single implicit column is `auto` and grows to the widest unshrinkable content (a full notification title). The owner home measured 436px and the homeowner home 448px on a 393px screen.

- [ ] **Step 1: Write the failing e2e test** `tests/e2e/phone-width.spec.ts`. In `beforeAll`, create a job named `"Maple Street whole-house renovation and addition"` and an owner, homeowner, sub (with a sub company) and crew lead, add the last three to the job (`addMemberAsFixture`, which raises the "You were added to …" notification). Tests `"<role> home never scrolls sideways on a phone"` for each role, iphone-webkit only (`test.skip` otherwise): sign in, wait for the page, then `expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)`. Test `"a long job name wraps on the trade partner home"`: the panel heading containing the full job name has `scrollWidth <= clientWidth`. Dispose identities in `afterAll` per the standing teardown rule.
- [ ] **Step 2:** Chris runs `npx playwright test tests/e2e/phone-width.spec.ts`. Expected: owner and homeowner FAIL; the long-name test FAILs.
- [ ] **Step 3: Implement.** Give each grid a base template of `grid-cols-[minmax(0,1fr)]` (keep the existing `lg:` templates). In `Panel`, the title span wraps instead of truncating: drop `truncate`, add `[overflow-wrap:anywhere]`.
- [ ] **Step 4:** Chris reruns the spec. Expected: all PASS.

### Task 2: Dark family palette and the framed shells

**Files:**
- Modify: `app/styles/app.css` (`[data-theme="command"]` tokens; `html:has(...)` backgrounds)
- Modify: `app/components/command/CommandShell.tsx`, `app/components/portal/PortalShell.tsx`, `app/components/command/Panel.tsx`
- Test: `tests/e2e/command-shell.spec.ts`, `tests/e2e/portal-shell.spec.ts` (add cases)

Values, from the locked mockups:
- `--color-paper: #070f1c`; `--cc-deep: #09121f`; `--color-surface: #0c1729`; `--cc-raised: #13213a`; `--color-paper-deep: #13213a`.
- `--color-line: rgb(200 168 120 / 0.38)` (rules inside panels); `--color-line-strong: rgb(200 168 120 / 0.75)` (panel and frame borders).
- Shell background: `bg-[radial-gradient(ellipse_at_50%_0%,#0f1b30_0%,#09121f_55%,#070f1c_100%)]` replaces the blue `#13305a` glow; `html:has([data-theme="command"])` background becomes `#070f1c`.
- `Panel` in the command theme: `border-line-strong` (gold) and `bg-surface/90`; the header rule stays `border-line`.

- [ ] **Step 1: Write the failing e2e cases.** `command-shell.spec.ts` "the Command Center sits in a gold frame on desktop" (desktop-chromium): the element `[data-shell-frame]` is visible, its computed `border-top-color` equals the computed value of `--color-line-strong`, and its bounding box sits at least 8px inside the viewport on every side. "the stage scrolls inside the frame on a short window": at 1280×720 the frame's bottom edge is within the viewport and the account button is visible. `portal-shell.spec.ts` "the portal sits in a gold frame on desktop": the same frame assertions for `/portal`.
- [ ] **Step 2:** Chris runs both specs. Expected: the new cases FAIL (no `[data-shell-frame]`).
- [ ] **Step 3: Implement.** Apply the token values above. Desktop (`lg:`) only: the shell root becomes `lg:h-dvh lg:p-3`. A frame element `data-shell-frame` fills it (`lg:flex lg:h-full lg:flex-col lg:border lg:border-line-strong`) and holds the title bar, rail and `main`; `main` gets `lg:overflow-y-auto`. The Command Center frame also gets `lg:panel-cut`, the existing utility, unchanged. The portal frame is square, as drawn. The rail's `lg:h-[calc(100dvh-var(--titlebar-h))]` sticky height becomes `lg:h-auto` inside the frame. Phones keep today's layout with no frame.
- [ ] **Step 4:** Chris reruns. Expected: PASS, along with every existing command-shell and portal-shell case.

### Task 3: Rails and bottom bars drawn as in the mockups

**Files:**
- Create: `app/components/shell/LineIcons.tsx`: `LineIcon({ icon, className }: { icon: NavIconKey; className?: string })`, flat 24×24 stroke icons with `stroke="currentColor"` and `strokeWidth={1.6}` (home, job-map pin, today calendar, more three lines, people, settings, notifications bell, account), drawn for this product.
- Modify: `app/components/command/IconRail.tsx` (new prop `variant: "command" | "portal"`), `app/components/command/MoreSheet.tsx` (`CommandPhoneBar`), `app/components/portal/PortalShell.tsx`, `app/components/field/FieldShell.tsx`
- Test: `tests/unit/line-icons.test.tsx` (new), `tests/e2e/command-shell.spec.ts`, `tests/e2e/portal-shell.spec.ts`, `tests/e2e/field-today.spec.ts`

What the mockups draw:
- Command Center desktop rail: plinth icons and HUD capitals (unchanged). The active tile is a box with a gold border (`border border-line-strong`), `bg-(--cc-raised)/60` and `rounded-sm`.
- Command Center phone bar, portal rails (desktop and phone) and field bar: flat line icons with sentence-case labels in Hanken Grotesk (`text-[13px] font-medium`, no `hud`). Active tab: Command Center phone and portal desktop get the `bg-(--cc-raised)` box, portal phone gets a tan underline under the label (`border-b-2 border-accent`), and the field bar gets a tan underline with the label in `text-accent`.

- [ ] **Step 1: Write the failing unit test** `line-icons.test.tsx`: for every `NavIconKey`, `renderToStaticMarkup(<LineIcon icon={key} />)` contains `viewBox="0 0 24 24"` and `stroke="currentColor"` and no `class="plinth"`. Run `npx vitest run tests/unit/line-icons.test.tsx`. Expected: FAIL, module not found.
- [ ] **Step 2: Implement `LineIcon`.** Run the test. Expected: PASS.
- [ ] **Step 3: Write the failing e2e cases.** command-shell, desktop: the active rail link has a computed border color equal to `--color-line-strong`. Tab through the rail: each link shows a visible focus outline (`outline-style` not `none`). command-shell, iphone: the phone bar's labels have `text-transform: none` and the font family starts with "Hanken Grotesk". portal-shell: the same label check on desktop and phone. field-today, iphone: the active tab label's color equals the computed `--color-accent`.
- [ ] **Step 4: Implement the variants** in IconRail, CommandPhoneBar, PortalShell (`variant="portal"`) and FieldShell. Keep the 60px phone tabs and the "New" badge.
- [ ] **Step 5:** Run `npm test`. Chris runs the three e2e specs. Expected: PASS.

### Task 4: Title bars

**Files:**
- Modify: `app/components/portal/PortalShell.tsx`, `app/components/field/FieldShell.tsx`, `app/components/shell/LineIcons.tsx` (add a `hardhat` key for the trade, typed separately from `NavIconKey`)
- Test: `tests/e2e/portal-shell.spec.ts`, `tests/e2e/sub-home.spec.ts`, `tests/e2e/field-today.spec.ts`

What the mockups draw:
- **Homeowner, desktop:** the wordmark at the far left, then a vertical gold divider. "Homeowner portal" (italic Playfair) and the account circle sit at the right, separated by a divider.
- **Homeowner, phone:** the wordmark at the left and the account circle at the right, with "Homeowner portal" centred on the row below.
- **Trade partner, desktop:** the wordmark at the left, with "Trade partner portal" in HUD capitals directly under it, left-aligned with it. A divider, the hard-hat line icon and the trade sit at the right, then the account circle.
- **Trade partner, phone:** the wordmark centred, with "Trade partner portal" centred under it in full, never truncated. A gold rule follows, then a centred row with the hard-hat icon and the trade, then another rule. The account circle stays at the top right.
- **Field, desktop:** the wordmark uses `size="md"`, the same size as on phones (`size="sm"` is too small at 1440px).

- [ ] **Step 1: Write the failing e2e cases.** portal-shell, desktop: the wordmark's left edge is within 48px of the header's left edge. sub-home, iphone: the "Trade partner portal" element has `scrollWidth <= clientWidth`, and the trade text is below the wordmark (its box top ≥ the wordmark's box bottom). field-today, desktop: the wordmark's rendered height is at least 40px.
- [ ] **Step 2:** Chris runs. Expected: FAIL.
- [ ] **Step 3: Implement** the layouts above with flex/grid only, keeping `--titlebar-h` for desktop.
- [ ] **Step 4:** Chris reruns. Expected: PASS.

### Task 5: Mile ruler and map credits

**Files:**
- Create: `app/lib/map/ruler.ts`: `rulerTicks(milesAcross: number, maxPx: number): { totalMiles: number; widthPx: number; ticks: { miles: number; x: number; label: string }[] }`
- Create: `app/components/command/map/MileRuler.tsx`, a client component inside `<Map>`. Through `useMap()` it reads `map.unproject` at two points on the ruler's row, `maxPx` apart, on `move` and `load`, measures the distance with the haversine formula (in `ruler.ts`: `milesBetween(a: {lng:number;lat:number}, b: {lng:number;lat:number}): number`), and draws the ruler.
- Modify: `app/components/command/map/JobMap.client.tsx` (replace `ScaleControl` with `<MileRuler />`), `app/styles/app.css` (attribution)
- Test: `tests/unit/ruler.test.ts` (new), `tests/e2e/job-map.spec.ts` (update the scale assertion)

Rules: the nice totals are 0.3, 0.6, 1.2, 3, 6, 12, 30, 60, 120, 300 and 600 miles. Pick the largest total whose width (`total / milesAcross * maxPx`) is ≤ `maxPx`, and the smallest total when none fits. Ticks sit at 0, t/6, t/3, 2t/3 and t, as in the mockup's 0–5–10–20–30. Labels drop trailing zeros (`0.1`, `5`), and the last label reads `"<t> Miles"`. The ruler is tan (`text-accent`, `border-accent`), the labels use `hud tabular text-[11px]`, and it sits bottom-centre, as drawn. The element has `role="img"` and `aria-label="Map scale: <t> miles"`.

Attribution: MapLibre's own rule `.maplibregl-ctrl.maplibregl-ctrl-attrib` outranks ours, which is why the screenshot shows a light-grey box. Match its specificity: `[data-theme="command"] .maplibregl-ctrl.maplibregl-ctrl-attrib` with `background: rgb(7 15 28 / 0.8)`, `color: var(--color-ink-muted)` and links in `--color-ink`. The credit stays visible.

- [ ] **Step 1: Write the failing unit tests** `ruler.test.ts`. `rulerTicks(40, 280)` → `totalMiles` 30, tick miles `[0,5,10,20,30]`, last label `"30 Miles"`, `widthPx` 210. `rulerTicks(0.2, 280)` → `totalMiles` 0.3 (none fits, so the smallest). `rulerTicks(400, 280)` → `totalMiles` 300. Every `x` lies in `[0, widthPx]` and the values strictly increase. `milesBetween` from Carlisle (40.2015, -77.1889) to Mechanicsburg (40.2143, -77.0086) is between 9.3 and 9.6.
- [ ] **Step 2:** `npx vitest run tests/unit/ruler.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `ruler.ts`.** Expected: PASS.
- [ ] **Step 4: Update the e2e test.** In `job-map.spec.ts`, "the map credits the terrain data and shows a mile scale" now expects `getByRole("img", { name: /^Map scale: [\d.]+ miles$/ })` to be visible and the attribution's computed background not to be light (red channel < 64).
- [ ] **Step 5: Implement `MileRuler`** and the CSS. Run `npm run typecheck`. Chris runs `job-map.spec.ts`. Expected: PASS.

### Task 6: Daylight cards as drawn (crew)

**Files:**
- Modify: `app/styles/app.css` (`[data-theme="daylight"]`: `--color-surface: #fcf9f4`), `app/components/command/Panel.tsx` (daylight classes)
- Test: `tests/e2e/field-today.spec.ts`

In the daylight theme, a `Panel` gets a 1px `border-accent/70` instead of the 2px navy border, `bg-surface`, and a 1px `border-accent/50` header rule. The `in-data-[theme=daylight]:border-2` and `border-b-2` classes go.

- [ ] **Step 1: Write the failing e2e case** (field-today, iphone): the job card's computed `border-top-width` is `1px` and its `border-top-color` equals the computed `--color-accent`.
- [ ] **Step 2:** Chris runs. Expected: FAIL. **Step 3: Implement.** **Step 4:** Chris reruns. Expected: PASS.

### Task 7: Sign-in on phones: wordmark on a navy band above the picture

**Files:**
- Modify: `app/routes/auth.sign-in.tsx` (picture column)
- Test: `tests/e2e/auth.spec.ts`

Below `lg`, the wordmark sits in its own navy band (`bg-brand`, padding as now), and the picture starts under it (`min-h-56`, `object-cover`, `object-top`). On `lg`, keep today's overlay layout, which matches the desktop mockup.

- [ ] **Step 1: Write the failing e2e case** (iphone, with a sign-in picture set; the case skips with a reason when `company_settings` has no sign-in picture): the wordmark's box bottom ≤ the picture's box top.
- [ ] **Step 2:** Chris runs. Expected: FAIL. **Step 3: Implement.** **Step 4:** Chris reruns. Expected: PASS.

### Task 8: Records, gate and review

- [ ] Update `CLAUDE.md` (Design system: dark family palette values and the framed shells) and copy it back to the mirror. Update the redesign spec §5 notes for the ruler (now bottom-centre as drawn, which retires the "bottom-left" open note) and the ledger `.superpowers/sdd/2026-12-09-mockup-fidelity/progress.md`.
- [ ] Run `npm run typecheck && npm run lint && npm test && npm run build`. Expected: all exit 0.
- [ ] Stage a review package (`git diff` plus new files) and run one fresh reviewer. Fix every finding.
- [ ] Hand Chris the e2e commands in order: the full `npm run test:e2e`, then `npx playwright test --grep @signoff`, and compare again.
