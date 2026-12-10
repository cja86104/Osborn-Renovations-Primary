# Job Pin From the Address Implementation Plan (Phase 1, before sign-off)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A job's map pin comes from its typed address (on save and live in the small map), with dragging kept as a correction, so no job is ever pinned where the map happened to be centered.

**Architecture:** Migration 0021 records each pin's source. A server-only module asks the US Census Geocoder (no key, 6 s timeout, Zod-checked answer). A pure decision function picks the pin on save from the form, the stored job and the lookup; both job actions use it. A resource route lets the form's small map look the address up before saving.

**Tech Stack:** React Router v7, TypeScript strict, Zod, Supabase (Postgres), Leaflet picker, Vitest (unit + embedded-postgres isolated), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-job-address-pin-design.md` (approved 10 Dec 2026).

## Global Constraints

- `CLAUDE.md` standing rules apply: no branch/commit/push; no `@ts-ignore`, `as any`, `eslint-disable`; Zod on the resource-route body; read changed rows back; no mock data in product code; modules that reach the network with server data are `*.server.ts`.
- Work in the repo folder directly (the `$HOME/work/osborn` mirror is not reachable from this session). This shell cannot run vitest/build (Windows rollup binary) or reach Supabase/Census: checks here are `eslint` and `tsc --noEmit`; Chris runs `npm test`, `build`, `db:push:test`, `db:types`, `db:test` and the named e2e specs.
- Next migration: **0021**. Audit decision in the same migration. Column grant for `site_pin_source`.
- Census request: `GET https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=<line>&benchmark=Public_AR_Current&format=json`, `AbortSignal.timeout(6000)`. Answer read: `result.addressMatches[0].coordinates.x` (lng) / `.y` (lat), `matchedAddress`. Anything else is `not_found`; network error, timeout or non-2xx is `unavailable`.
- Address line: `address_line1, city, region postal_code` (blank parts dropped). Enough = line1 and (postal_code or (city and region)).
- Ledger: `.superpowers/sdd/2026-12-10-job-address-pin/progress.md`. TDD: every test written and run red where it can run here; where it can't, ledger a ruling. One fresh reviewer at the end; every finding fixed (Chris's rule).

## Review Focus

1. **The service down or slow.** Expect the job to save without a pin and the "didn't answer" line, never a hang past ~6 s or a 500.
2. **A hand-placed pin and a later rename.** Expect the pin kept (source `hand`, address unchanged).
3. **An address change after a hand pin.** Expect a new lookup; the old pin never survives an address change.
4. **A crafted post to `/api/geocode` by crew, a sub or a homeowner.** Expect refusal (403), no outbound call.
5. **A malformed or hostile service answer** (strings, NaN, out-of-range numbers). Expect `not_found`.

---

### Task 1: Migration 0021 — pin source

**Files:** Create `supabase/migrations/0021_job_pin_source.sql`, `tests/isolated/job-pin-source.test.ts`. Modify `app/lib/database.types.ts` (stand-in until Chris runs `db:types`).

**Interfaces:** `jobs.site_pin_source text` with check `jobs_site_pin_source_valid`: `site_pin_source is null or site_pin_source in ('address','hand')`, and check `jobs_site_pin_source_matches_pin`: `(site_pin_source is null) or (site_lat is not null)`; `grant update (site_pin_source) on public.jobs to authenticated`; appended to `audit_field_policy.columns` for `jobs`.

- [ ] **Step 1:** Isolated tests (red here only by inspection; Chris runs `npm test`): office sets `site_pin_source='hand'` with a pin → saved; `'gps'` → 23514; a source with no pin → 23514; crew cannot change it; audit coverage still passes.
- [ ] **Step 2:** Write the migration; add the column to the stand-in types (Row/Insert/Update).
- [ ] **Step 3:** eslint + tsc here. Ledger.

### Task 2: Census lookup module

**Files:** Create `app/lib/geocode.server.ts`, `tests/unit/geocode.test.ts`.

**Interfaces:**
- `export type GeocodeResult = { status: "found"; lat: number; lng: number; matched: string } | { status: "not_found" } | { status: "not_enough" } | { status: "unavailable" }`
- `export function geocodeLine(site: JobAddressColumns): string | null` — null when not enough address.
- `export async function geocodeAddress(site: JobAddressColumns, fetchImpl: typeof fetch = fetch): Promise<GeocodeResult>`

- [ ] **Step 1:** Unit tests with an injected fetch: match → `found` with x→lng, y→lat, matched text; empty `addressMatches` → `not_found`; malformed JSON shape, NaN, lat 95 → `not_found`; fetch throws / AbortError / 503 → `unavailable`; not enough address → `not_enough` and fetch never called; the request URL carries the one-line address, `benchmark=Public_AR_Current`, `format=json` and never `address_line2`.
- [ ] **Step 2:** Implement. Zod schema for the answer; `AbortSignal.timeout(6000)`.
- [ ] **Step 3:** eslint + tsc. Ledger.

### Task 3: Save decision and both job actions

**Files:** Modify `app/lib/job-site.server.ts`, `app/lib/jobs.server.ts`, `app/routes/office.projects.tsx`, `app/routes/office.jobs.$jobId.tsx`, `app/lib/job-site.ts` (type). Create `tests/unit/job-pin-decision.test.ts`.

**Interfaces:**
- `jobSiteSchema` gains `pin_source` (`"hand" | "address" | ""`, optional) and no longer refuses a ticked box without a pin (the server now finds the pin). Its output type becomes `JobSiteInput = JobAddressColumns & { onMap: boolean; handPin: { lat: number; lng: number } | null }`.
- `export async function resolveJobPin(input: JobSiteInput, stored: { site: JobSite; source: "address" | "hand" | null } | null, geocode: (site: JobAddressColumns) => Promise<GeocodeResult>): Promise<{ site: JobSite; source: "address" | "hand" | null; notice: string | null }>` — spec §4 rules 1–3 and the three notices, word for word.
- `JobSite` saved by `createJob` / `updateJob` gains `site_pin_source`; both read their row back as today.
- Both actions return the notice with their success message ("Job saved." + notice).

- [ ] **Step 1:** Unit tests, one per §4 row: hand pin; stored hand + same address (kept, no lookup call); stored hand + changed address (lookup); stored null (lookup, fixes old pins); found; not_found / not_enough / unavailable (no pin, exact notice); unticked (no pin, no call).
- [ ] **Step 2:** Implement; wire both actions with `geocodeAddress`.
- [ ] **Step 3:** eslint + tsc. Ledger.

### Task 4: `/api/geocode` and the small map

**Files:** Create `app/routes/api.geocode.ts`. Modify `app/routes.ts`, `app/components/command/JobSiteForm.tsx`, `app/components/settings/MapPicker.client.tsx`. Modify `tests/e2e/new-projects.spec.ts`, `tests/e2e/job-panel.spec.ts`.

**Interfaces:**
- `POST /api/geocode`: `requireRole(request, ["owner","office"])`; Zod body of the five address fields (same limits as `jobSiteSchema`); responds `GeocodeResult` as JSON; 400 on a bad body.
- `MapPicker` gains `onMovedByHand?: () => void`, called when a `moveend` center differs from the last center it was told to show by more than 1e-5°.
- `JobSiteFields`: on blur of an address field, with the box ticked, enough address and a line different from the last looked up → `useFetcher` POST to `/api/geocode`; found → picker `initial` = found point at zoom 16, hidden `pin_source=address`, line "Pin at <matched>. Drag the map if it's off."; other answers → their line; `onMovedByHand` → `pin_source=hand`.

- [ ] **Step 1:** e2e first (Chris runs; live Census): new job, Carlisle PA address, box ticked, map untouched → saved pin within 0.01° of the address and the map moved before saving; drag after lookup → saved pin is the dragged one and survives a rename; nonsense address → saved, no pin, "couldn't find" line; crew posting to `/api/geocode` → 403.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** eslint + tsc. Ledger.

### Task 5: Docs, review, hand-back

- [ ] **Step 1:** CLAUDE.md (pins come from the address; `site_pin_source`; Census call is server-only; next migration 0022), blueprint decision row, 9 Dec spec §2/§3 pointer to this spec, Phase 1 plan note.
- [ ] **Step 2:** Fresh reviewer over the whole change (Review Focus verbatim); fix every finding with a test.
- [ ] **Step 3:** Chris's run list: `npm run db:push:test` (0021), `npm run db:types`, `npm run typecheck && npm run lint && npm test && npm run build`, `npm run db:test`, `npx playwright test tests/e2e/new-projects.spec.ts tests/e2e/job-panel.spec.ts`, then re-save the Virginia job on the phone.
