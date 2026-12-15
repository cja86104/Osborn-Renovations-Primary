# Phase 3A · Cost library and estimate builder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Owner and office keep a cost library (cost codes, items, assemblies, templates) and build phone-first estimates on leads from it, with Good/Better/Best options, allowances, credits, staff-only totals and frozen versions; Win carries the estimate to the job.

**Architecture:** One migration (0035) built across Tasks 2–4: library tables, estimate draft tables, immutable version tables, security-definer functions for every write, Postgres line math mirrored exactly by `app/lib/estimate-math.ts` (BigInt). Server modules `app/lib/cost-library.server.ts` and `app/lib/estimates.server.ts` validate with Zod and read back. UI waits on mockups Chris approves (Task 7).

**Tech Stack:** Postgres (Supabase), React Router v7, TypeScript strict, Zod 4, Tailwind/shadcn (restyled), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-phase-3a-estimating-design.md`

## Global Constraints

- Money integer cents; rates basis points; quantities integer thousandths (`qty_milli`).
- Bounds (Postgres checks and Zod): `qty_milli` 0–1,000,000,000; `unit_cost_cents` 0–100,000,000; `markup_bps` 0–50,000; computed `line_price_cents` ≤ 10,000,000,000; ≤ 2,000 lines per draft; ≤ 3 options per section; ≤ 100 sections.
- Math: `line_cost = round_half_up(qty_milli × unit_cost_cents / 1000)`; `line_price = round_half_up(line_cost × (10000 + markup_bps) / 10000)`; credit lines price `−unit_cost_cents`, markup 0, qty 1000; an option's price < 0 is refused ("A credit can't be more than the option's price."). Margin % "—" when price 0. Overhead is % of price.
- Units: `each, hour, day, sq_ft, linear_ft, sq_yd, square, cu_yd, sheet, bundle, gallon, lump_sum` (labels "each", "hour", "day", "sq ft", "linear ft", "sq yd", "square", "cu yd", "sheet", "bundle", "gallon", "lump sum").
- Item kinds `material, labor, subcontract, equipment, permit_fee`; line kinds `item, allowance, credit`.
- Owner and office only, at every layer; no direct write grants; row rules wrap no-argument helpers in a sub-select; optional function args `default null`; every new table/column gets an audit decision.
- No shipped or sample items, assemblies, templates, cost codes or prices.
- Text trimmed with `trim_whitespace()` / `.trim()` after CRLF→LF; lengths in characters, no `maxLength` on boxes. Names 1–120, descriptions ≤ 500, exclusions/notes ≤ 4,000.
- This is migration `0035`; no branch, no commits: every task ends "Stop for Chris". Claude runs typecheck, lint, unit/isolated tests and build; Chris runs `db:push:test`, `db:types`, `db:test` and Playwright.

## Review Focus

1. Two people saving the same draft: the second gets "Someone else changed this estimate. Reload to see it." and nothing of theirs overwrites the first (Task 3 test `draft save with a stale stamp is refused`).
2. A library price change after a version is saved leaves the version's lines and totals exactly as saved (Task 3 test `versions keep their prices when the library changes`).
3. A crew lead, crew, trade partner or homeowner gets zero rows from every 3A table and every 3A function refuses them (Task 3 isolated `nobody but owner and office reads or writes estimates`, Task 11 integration permission proof).
4. Half-cent results (12.5 sq ft at $3.89 = $48.625 → $48.63) give identical results in Postgres and TypeScript (Task 3 mirror test over the generated set incl. halves).
5. The phone builder on a 375 px iPhone keeps the totals bar visible and every line editable without sideways scrolling (Task 9 e2e `builder fits an iPhone`).

---

### Task 1: Line math (TypeScript)

**Files:** Create `app/lib/estimate-math.ts`, `tests/unit/estimate-math.test.ts`.

**Interfaces — Produces:** `lineCostCents(qtyMilli: number, unitCostCents: number): number`; `linePriceCents(line: { kind: "item" | "allowance" | "credit"; qtyMilli: number; unitCostCents: number; markupBps: number }): number`; `optionTotals(lines): { costCents: number; priceCents: number }`; `estimateTotals(sections: { recommendedOptionIndex: number; options: { lines }[] }[], overheadBps: number | null): { costCents; priceCents; lowPriceCents; highPriceCents; marginBps: number | null; marginAfterOverheadBps: number | null }`; `UNITS`, `UNIT_LABELS`, `ITEM_KINDS`, `LINE_KINDS`, `LIMITS`.

- [ ] **Step 1: Failing tests:** `lineCostCents(12500, 389) === 4863` (48.625 → half up); `lineCostCents(1000, 0) === 0`; `linePriceCents({kind:"item", qtyMilli:30000, unitCostCents:21500, markupBps:2500}) === 806250`; credit `{kind:"credit", qtyMilli:1000, unitCostCents:50000, markupBps:0} === -50000`; allowance price = amount × (1+markup); `estimateTotals` with sections [Good 1000, Better 2000, Best 3000 recommended 1] + fixed 500 → price 2500, low 1500, high 3500; margin `null` when price 0; max-bound line (1e9 × 1e8) computes without precision loss (BigInt).
- [ ] **Step 2: Run** `npx vitest run tests/unit/estimate-math.test.ts` → FAIL.
- [ ] **Step 3: Implement** with BigInt internally; `round_half_up(n, d) = (2n + d) / (2d)` for n ≥ 0; returns `Number`.
- [ ] **Step 4: Run** → PASS; `npm run typecheck && npm run lint` → exit 0. Stop for Chris.

### Task 2: Library schema and functions (migration 0035, part 1)

**Files:** Create `supabase/migrations/0035_estimating.sql`, `tests/isolated/cost-library.test.ts`; modify `tests/isolated/audit-coverage.test.ts` only if a table is listed rather than audited.

**Interfaces — Produces:** tables `cost_codes(id, code, name, archived_at)` (unique `lower(code)`), `cost_items(id, kind, name, description, unit, unit_cost_cents, markup_bps null, cost_code_id, trade null, labor_role null, archived_at, updated_at, updated_by)` with check `labor_role is null or (kind = 'labor' and unit = 'hour')`, `assemblies(id, name, description, unit, trade, archived_at, …)`, `assembly_items(assembly_id, cost_item_id, qty_per_unit_milli, sort)`; functions `save_cost_code(p_id uuid default null, p_code text, p_name text) returns uuid`, `set_cost_code_archived(p_id uuid, p_archived boolean)`, `save_cost_item(p_id uuid default null, p_item jsonb) returns uuid`, `set_cost_item_archived(p_id uuid, p_archived boolean)`, `save_assembly(p_id uuid default null, p_assembly jsonb, p_items jsonb) returns uuid` (replaces its items in one transaction), `set_assembly_archived(p_id uuid, p_archived boolean)`, `current_labor_rate_cents(p_role app_role) returns integer` (rate in force on `company_today()`, null when none). All audited via `audit_field_policy`.

- [ ] **Step 1: Failing isolated tests:** `owner and office save codes, items and assemblies`; `crew lead, crew, sub and homeowner read none and call none` (select → 0 rows, functions → `42501`); `duplicate code (any case) is refused` (`23505`); `a labor item with a role must be priced per hour` (`23514`); `an assembly can't include an archived item` (`22023`); `archived items leave nothing behind` (still readable by id, `archived_at` set, restore clears it); `current labor rate is the one in force today` (two rates, future one ignored); `audit records items and assembly items`.
- [ ] **Step 2: Run** `runuser -u tester -- npx vitest run tests/isolated/cost-library.test.ts` → FAIL.
- [ ] **Step 3: Write** the tables, checks per Global Constraints, RLS forced, select policies `using ((select public.is_org_staff()))`, functions `security definer set search_path = ''` starting with `public.require_org_staff()`, revoke from public/anon, grant execute to authenticated, audit policy rows and `audit.capture` triggers.
- [ ] **Step 4: Run** the new file plus `tests/isolated/audit-coverage.test.ts` and `row-rules-once-per-query.test.ts` → PASS. Stop for Chris.

### Task 3: Estimates, versions and the math in Postgres (migration 0035, part 2)

**Files:** Modify `supabase/migrations/0035_estimating.sql`; create `tests/isolated/estimates.test.ts`, `tests/isolated/estimate-math-mirror.test.ts`.

**Interfaces — Consumes:** Task 1 functions (mirror test), Task 2 tables. **Produces:** tables `estimates(id, lead_id unique, job_id unique null references jobs on delete set null, title, exclusions, notes, draft_saved_at, created_at, created_by)`; draft `estimate_sections(id, estimate_id, name, sort, recommended_option_id)`, `estimate_options(id, section_id, name, sort)`, `estimate_lines(id, option_id, sort, kind, item_kind null, description, unit, qty_milli, unit_cost_cents, markup_bps, cost_code_id null, special_order, special_order_note, source_item_id null, source_assembly_id null, assembly_group null, archived_source boolean)`; versions `estimate_versions(id, estimate_id, number, label, saved_at, saved_by, default_markup_bps, overhead_bps, cost_cents, price_cents, low_price_cents, high_price_cents)` unique `(estimate_id, number)`, `estimate_version_sections/options/lines` mirroring draft plus `line_cost_cents`, `line_price_cents`, option `cost_cents`, `price_cents`; trigger `refuse_version_change()` refusing update/delete unless `current_setting('app.erasing_customer', true) = 'on'`. Functions: `estimate_line_cost(bigint, bigint) returns bigint`, `estimate_line_price(text, bigint, bigint, integer) returns bigint` (immutable, SQL); `start_estimate(p_lead uuid, p_template uuid default null) returns uuid`; `save_estimate_draft(p_estimate uuid, p_expected timestamptz, p_title text, p_sections jsonb, p_exclusions text default null, p_notes text default null) returns timestamptz` (new `draft_saved_at`); `library_lines(p_item uuid default null, p_assembly uuid default null, p_qty_milli bigint) returns jsonb` (lines with prices copied now; labor role → `current_labor_rate_cents`; null markup → company default or 0); `save_estimate_version(p_estimate uuid, p_label text default null) returns uuid`; `copy_version_to_draft(p_version uuid) returns timestamptz`.

- [ ] **Step 1: Failing isolated tests:** `start on a New lead moves it to Estimating and logs it`; `one estimate per lead` (`23505`); `draft save with a stale stamp is refused` (`40001`, message "Someone else changed this estimate. Reload to see it."); `draft save validates kinds, units, bounds, ≤3 options and a recommended option in its own section` (`23514`/`22023`); `credit larger than its option is refused`; `library lines copy today's price, labor rate and default markup`; `save version numbers 1, 2 and freezes settings`; `versions keep their prices when the library changes`; `versions can't be updated or deleted, even by the owner role` (`P0001`); `copy version to draft restores it`; `draft is read-only once the lead is Won or Lost` (`22023`), editable again after reopen; `nobody but owner and office reads or writes estimates`; `starting notifies other owners and office (estimate_started); saving a version notifies the lead owner when someone else saved (estimate_version_saved)`.
- [ ] **Step 2: Failing mirror test:** generate 5,000 seeded cases (including every `x.5` rounding edge, zeros, max bounds, each kind) and assert `estimate_line_price` equals `linePriceCents` for each, in one query batch.
- [ ] **Step 3: Run** both → FAIL. **Step 4:** write tables, rules, triggers, functions and audit decisions (audit `estimates` and `estimate_versions`; list draft and version child tables in `audit-coverage.test.ts` with reason "draft replaced whole on each save; frozen versions are the record" / "immutable copies; the version row records who and when"). **Step 5:** run them plus the whole `tests/isolated` → PASS. Stop for Chris.

### Task 4: Win, job delete, customer delete and templates (migration 0035, part 3)

**Files:** Modify `supabase/migrations/0035_estimating.sql`, `app/lib/notification-kinds.ts`; create `tests/isolated/estimate-lifecycle.test.ts`.

**Interfaces — Produces:** `win_lead` (`create or replace`, body from 0033 unchanged plus): when the lead has an estimate, save a version first if `draft_saved_at` is later than the latest version or no version exists and the draft has a line, then set `estimates.job_id`; `delete_customer` (from 0031 plus): `set_config('app.erasing_customer','on', true)`, delete the customer's estimates (draft, versions) and wipe their audit details like the other rows; `estimate_templates(id, name, trade, body jsonb, created_at, created_by, updated_at)`; `save_estimate_template(p_id uuid default null, p_name text, p_trade text default null, p_from_estimate uuid default null, p_from_version uuid default null, p_body jsonb default null) returns uuid`; `delete_estimate_template(p_id uuid)`; `start_estimate` with a template reprices library lines and marks lines whose source item is archived (`archived_source = true`, cost kept). `NOTIFICATION_KINDS` gains `{ kind: "estimate_started", label: "When an estimate is started", roles: ["owner","office"] }` and `{ kind: "estimate_version_saved", label: "When someone saves a version of my lead's estimate", roles: ["owner","office"] }`.

- [ ] **Step 1: Failing tests:** `win with unsaved changes saves a version and links the job`; `win with no lines links the job and saves nothing`; `repeat win returns the same job and saves nothing more`; `deleting the job unlinks the estimate; winning again links the new job`; `deleting the customer removes their estimates and versions and erases audit details`; `nobody can switch the erase flag on through any granted function` (calling `set_config` via a role session then deleting a version → refused by grants); `a template from a draft reprices library lines and keeps typed costs`; `archived source items are kept at their saved cost and marked`.
- [ ] **Step 2: Run** → FAIL. **Step 3:** implement. **Step 4:** whole `tests/isolated`, `npm test` (unit), typecheck → PASS. Hand-edit `app/lib/database.types.ts`. Stop for Chris: `npm run db:push:test`, `npm run db:types` (expect no diff).

### Task 5: Cost library server module

**Files:** Create `app/lib/cost-library.ts` (Zod schemas, shared types), `app/lib/cost-library.server.ts`, `tests/unit/cost-library.test.ts`.

**Interfaces — Produces:** `costCodeSchema`, `costItemSchema`, `assemblySchema` (dollars typed like "1,234.50" → cents; quantities like "12.5" → milli; markup "%" → bps); `listLibrary(ctx, { search?: string; trade?: string; kind?: ItemKind; archived?: boolean }): Promise<Library>`; `saveCostCode`, `setCostCodeArchived`, `saveCostItem`, `setCostItemArchived`, `saveAssembly`, `setAssemblyArchived`, `listTemplates`, `deleteTemplate` — each calls its function and reads the row back, else `LibraryError("Nothing was saved. Try again.")`; `libraryErrorFor(error)` maps `23505` → "That code is already used.", `22023` archived item → "That item is archived. Restore it or pick another.".

- [ ] **Step 1: Failing unit tests:** "$1,234.50" → 123450; "12.5" → 12500; "25%" and "25" → 2500; negative or > bounds → field errors; labor with role and unit ≠ hour → "Labor priced from a rate is per hour."; blank name → "Give it a name.". **Step 2:** FAIL. **Step 3:** implement. **Step 4:** unit, typecheck, lint → PASS. Stop for Chris.

### Task 6: Estimates server module

**Files:** Create `app/lib/estimates.ts` (schemas, draft types), `app/lib/estimates.server.ts`, `tests/unit/estimates.test.ts`.

**Interfaces — Consumes:** Task 1 math, Task 5 parsers. **Produces:** `Draft` type (sections → options → lines, all ints); `draftSchema` (form JSON → `Draft`, same bounds); `loadEstimate(ctx, leadId): Promise<{ estimate; draft: Draft; versions: VersionSummary[]; settings: { defaultMarkupBps: number | null; overheadBps: number | null }; readOnly: boolean } | null>`; `startEstimate(ctx, leadId, templateId?)`; `saveDraft(ctx, estimateId, expectedIso, draft)` → new stamp or `EstimateError` ("Someone else changed this estimate. Reload to see it."); `libraryLines(ctx, { itemId? , assemblyId?, qtyMilli })`; `saveVersion(ctx, estimateId, label?)` → `{ id, number }` read back; `loadVersion(ctx, versionId)`; `copyVersionToDraft`; `saveTemplate`.

- [ ] **Step 1: Failing unit tests:** draft with 4 options → "Up to three options per section."; recommended option outside its section → refused; credit kind forces markup 0 and qty 1000; `draftSchema` round-trips a three-option kitchen draft; totals from `estimateTotals` on a parsed draft match the hand-computed figures. **Step 2:** FAIL. **Step 3:** implement. **Step 4:** unit, typecheck, lint → PASS. Stop for Chris.

### Task 7: Mockups (gate for every UI task)

**Files:** Create `docs/design/2026-12-14-phase-3a-mockups/` (design canvas artboards + `README.md`).

- [ ] **Step 1:** Draw, in the dark Command Center family (Playfair/Instrument Serif/Hanken Grotesk/Chakra Petch, accent lines, `panel-cut` corners, brand colours from tokens): phone builder (section with Good/Better/Best tabs, lines, Add from library sheet, pinned totals bar), desktop builder, versions sheet, read-only version, phone and desktop Cost library (Items/Assemblies/Templates/Cost codes), lead panel Estimate section, job panel Estimate section, account menu with Cost library.
- [ ] **Step 2:** Chris reviews; changes until he approves. Record approval in the blueprint's decision history and CLAUDE.md's design-system paragraph. No UI task starts before this.

### Task 8: Cost library screen

**Files:** Create `app/routes/office.library.tsx`, `app/components/library/` (`ItemForm.tsx`, `AssemblyForm.tsx`, `CostCodeForm.tsx`, `LibraryList.tsx`); modify `app/routes.ts` (`route("library", "routes/office.library.tsx")`), `app/lib/auth/nav.ts` (menu item "Cost library", icon `library`, owner and office, after People), `tests/unit/role-nav.test.ts` expectations; create `tests/e2e/cost-library.spec.ts`.

- [ ] **Step 1: Failing e2e:** `office adds a cost code, an item and an assembly from a phone`; `archive hides an item and restore brings it back`; `crew lead, trade partner and homeowner have no Cost library menu item and get 404 at /office/library`. **Step 2:** implement to the approved mockup (`requireRole(request, ORG_ROLES)`, intents `code`, `item`, `assembly`, `archive`, `restore`, each Zod-parsed). **Step 3:** `npm run typecheck && npm run lint && npm test && npm run build` → exit 0; Chris runs `npx playwright test tests/e2e/cost-library.spec.ts`. Stop for Chris.

### Task 9: Estimate builder

**Files:** Create `app/routes/office.leads.$leadId.estimate.tsx`, `app/components/estimate/` (`SectionCard.tsx`, `OptionTabs.tsx`, `LineRow.tsx`, `AddFromLibrarySheet.tsx`, `TotalsBar.tsx`, `VersionsSheet.tsx`); modify `app/routes.ts`; create `tests/e2e/estimate-builder.spec.ts`.

**Interfaces — Consumes:** Task 6 (`loadEstimate`, `saveDraft`, `libraryLines`, `saveVersion`, `loadVersion`, `copyVersionToDraft`, `saveTemplate`), Task 1 (`estimateTotals` for live totals; Zod stays server-side).

- [ ] **Step 1: Failing e2e:** `office builds a three-option kitchen estimate from assemblies` (assembly at 30 squares, Good/Better/Best, an allowance, a credit, Save version → "Version 1"); `a library price change leaves version 1 unchanged`; `version 2 then reopen version 1 read-only and start again from it`; `a stale save shows the reload message`; `builder fits an iPhone` (375 px: no horizontal scroll, totals bar in view); `won lead's estimate is read-only`; `Save as template, then start another lead's estimate from it at today's library prices` (template appears under Cost library · Templates, where it can be deleted). **Step 2:** implement to the mockup; live totals in the browser from `estimateTotals`, saved totals from the server after Save. The Save-as-template form says "Templates are shared company records: leave out names and addresses." (ruling, 14 Dec 2026) and sends the draft stamp the screen shows (`saveTemplate`'s `expected`). **Step 3:** all four commands → exit 0; Chris runs the spec. Stop for Chris.

### Task 10: Lead panel and job panel

**Files:** Modify `app/routes/office.leads.$leadId.tsx`, `app/routes/office.jobs.$jobId.tsx`, `app/lib/jobs.server.ts` (read the job's estimate summary, owner/office only); extend `tests/e2e/leads.spec.ts`, `tests/e2e/job-panel.spec.ts`.

- [ ] **Step 1: Failing e2e:** `Start estimate (blank or from a template) opens the builder and moves the lead to Estimating`; `the lead panel shows the latest version and recommended total`; `after Win the job panel shows the estimate read-only`. **Step 2:** implement to the mockup. **Step 3:** four commands → exit 0; Chris runs the two specs. Stop for Chris.

### Task 11: Permission proof, docs and sign-off

**Files:** Modify `tests/integration/permission-proof.test.ts` (every 3A table and function as each Phase 1 identity), `tests/integration/support/leads.ts` (`disposeLeads` removes estimates, versions, templates made by the run and their notifications), `CLAUDE.md` (Read first: 0035 status; a standing-rules entry for estimates: owner/office only, versions immutable, erase flag only in `delete_customer`, math mirror), `CONTRACTOR-OS-BLUEPRINT.md` (Phase 3 build status, decision-history row on acceptance).

- [ ] **Step 1:** write the permission-proof cases; Chris runs `npm run db:test` → PASS.
- [ ] **Step 2:** four commands → exit 0; Chris runs the full `npm run test:e2e` (phase sign-off) and the phone check of the 3A acceptance: build a three-option kitchen estimate from assemblies, save two versions, reopen the first unchanged, win the lead, see the estimate on the job.
- [ ] **Step 3:** Write `docs/superpowers/handoffs/2026-12-XX-phase-3a-handoff.md` (changed paths, commands and results, open items). Stop for Chris's sign-off.
