# Phase 3A · Cost library and estimate builder — design

Status: approved by Chris (14 Dec 2026). Phase 3 (blueprint "Estimating and proposals") is split in two signed-off parts: **3A** (this document, the office side) and **3B** (sending, the homeowner's proposal page and PDF, acceptance, and Win carrying the accepted proposal). 3B gets its own design after 3A is signed off.

## 1. Intent

John Osborn prices work today on paper, line by line, across many kinds of jobs (kitchens, baths, roofing, flooring, additions and more). 3A gives owner and office his own cost library and an estimate builder that uses it, so every estimate is built from John's real costs, gets faster with every job, and never changes once a version is saved. It is the foundation 3B sends to the homeowner, Phase 4 turns into a contract and Phase 10 compares against actual cost.

## 2. Goals, non-goals, anti-goals

**Goals**
- A cost library owner and office keep themselves: items (material, labor, subcontract, equipment, permit/fee) with a unit, unit cost, markup and cost code; assemblies that bundle items and scale by quantity; trade templates built from real jobs.
- An estimate on a lead, built from sections, with Good / Better / Best options per section, allowances, special-order lines and hand-typed lines.
- Live totals for owner and office only: cost, markup, margin percent and price.
- Versions: a working draft plus frozen versions that never change and can always be reopened.
- Win carries the lead's estimate to the job.

**Non-goals (later)**
- Sending, the homeowner's view, the proposal PDF, expiry, acceptance (3B).
- Payment schedule and deposit terms (Phase 5); contract terms (Phase 4).
- AI drafting from a description, photos or plans (designed later, switched on in Phase 13).
- Quick jobs (decided 14 Dec: Phase 5, see §11).
- Change orders (Phase 9), POs and job costing (Phase 10).

**Anti-goals (a failure even if it works)**
- Any shipped or sample price, item, assembly or template. The library starts empty.
- A saved version whose numbers can change afterwards, including by a later library price change.
- Any price, cost or margin readable by crew, trade partners or homeowners, through any screen or direct database request.
- Totals on screen that differ by a cent from the totals the database stores.

## 3. Approaches considered (chosen: A, Chris 14 Dec 2026)

- **A. Each version is a complete frozen copy (chosen).** One working draft per estimate that owner/office edit freely; "Save version" copies every section, option and line, with prices, into an unchangeable version. Library prices are copied into a line when it is added. Cheap (a few hundred rows per version), simple to read back, and 3B's acceptance can point at one version id.
- **B. One changing estimate rebuilt from the edit history.** Least storage, but rebuilding "what version 2 said" from the audit trail is fragile and is exactly what a homeowner dispute would test. Rejected.
- **C. Lines linked live to the library.** A library price change would silently change saved versions and sent proposals. Rejected.

Totals: the database computes them (whole cents) when a version is saved and stores them on the version and each line; the screen runs the same math in TypeScript for live totals while editing, and a test proves both give identical results on the same inputs (the same mirror pattern as `addressKey`).

## 4. Decisions made with Chris (14 Dec 2026)

- Phase 3 split into 3A and 3B, each signed off.
- John prices line by line, so the cost library leads the estimate builder (adding from the library is the main action; typing a line by hand is always available).
- Approach A.
- No shipped prices anywhere.
- Estimates are built by John on his phone at the customer's table: the builder is designed phone-first; the desktop gets a wider version of the same screen.
- The Cost library sits in the account menu beside People (owner and office).
- The calls marked "my call" in this document were listed to Chris with the approval request.

## 5. Data model (migration 0035, plus follow-ups only if review requires)

All money integer cents, rates basis points, quantities integer thousandths (`qty_milli`, so 12.5 sq ft = 12500). Every table: RLS on and forced, owner and office read, every write through a security-definer function (no direct write grants), row rules in the once-per-query form, audit decision per table and column (`audit_field_policy` or the coverage list with a reason).

- `cost_codes` — `id`, `code` (1–20 characters after trimming, unique ignoring the case of A–Z), `name`, `archived_at`. Owner and office create them; archived codes stay on old lines and leave the pick lists. Starts empty.
- `cost_items` — `id`, `kind` (`material`, `labor`, `subcontract`, `equipment`, `permit_fee`), `name`, `description`, `unit` (fixed list §5.1), `unit_cost_cents`, `markup_bps` (null = company default at the time it is added to an estimate), `cost_code_id`, `trade` (one of company settings' `trades`, nullable), `labor_role` (labor items only, nullable: when set, a line's unit cost is copied from that role's current labor rate when added), `archived_at`, `updated_at/by`. Changing a price changes future estimates only.
- `assemblies` — `id`, `name`, `description`, `unit` (what the assembly is sold by: "square", "sq ft", "each"…), `trade`, `archived_at`.
- `assembly_items` — `assembly_id`, `cost_item_id`, `qty_per_unit_milli`, `sort`. Adding an assembly at quantity N copies each item at `qty_per_unit × N`.
- `estimate_templates` — a saved estimate structure (sections, options, lines with quantities) the owner builds from a real job, by trade; starting a new estimate from one copies it into the draft at current library prices.
- `estimates` — `id`, `lead_id` (unique: one estimate per lead), `job_id` (set by `win_lead`, unique when not null), `title`, `created_at/by`. The draft lives in the draft tables below; versions in the version tables.
- Draft: `estimate_sections` (`estimate_id`, `name`, `sort`, `recommended_option_id`), `estimate_options` (`section_id`, `name` default Good/Better/Best, `sort`; a section with one option is fixed scope, two or three is a choice), `estimate_lines` (`option_id`, `sort`, `kind` §5.2, `description`, `unit`, `qty_milli`, `unit_cost_cents`, `markup_bps`, `cost_code_id`, `special_order` bool, `special_order_note`, `source_item_id` / `source_assembly_id` (nullable, for reporting only, never read for prices), `assembly_group` (lines added together from one assembly share a group label and can be removed together)), plus estimate-level `exclusions` and `notes` text.
- Versions: `estimate_versions` (`estimate_id`, `number` 1, 2, 3…, `saved_at/by`, `label` optional, totals: `cost_cents`, `price_cents` per option and for the recommended set), and `estimate_version_sections` / `_options` / `_lines` mirroring the draft with computed `line_cost_cents` and `line_price_cents`. No update or delete grants or functions exist for version rows; a trigger refuses updates and deletes even from the owner.

### 5.1 Units (fixed list, my call)
each, hour, day, sq ft, linear ft, sq yd, square (roofing, 100 sq ft), cu yd, sheet, bundle, gallon, lump sum.

### 5.2 Line kinds
`item` (from the library or typed), `allowance` (a stated amount the homeowner later spends on a selection, e.g. "Tile allowance"; quantity 1, unit lump sum; price = the amount; markup defaults to 0 and can be set), and the cost line's library `kind` is copied as `item_kind` so Phase 10 can group by it.

### 5.3 Math (one definition, Postgres and TypeScript)
`line_cost = round_half_up(qty_milli × unit_cost_cents / 1000)`; `line_price = round_half_up(line_cost × (10000 + markup_bps) / 10000)`. Option totals are sums of their lines; section and estimate totals use the recommended option of each section, and the estimate also shows the lowest and highest possible totals. Margin % = (price − cost) / price, shown "—" when price is 0. Overhead (company setting, % of price) is shown as a reference line: "Margin after overhead". No sales tax line (my call; see §10). Quantities and costs are bounded so no total can exceed Postgres `bigint` or JavaScript's safe integers.

### 5.4 Settings used by the math (my calls after the builder check)
- `labor_rates` (Phase 1) are what labor costs the company per hour, by role (Phase 10 uses them as cost). A labor item with a `labor_role` must have unit `hour`; its unit cost is the rate in force on the company's today (latest `effective_from` on or before it). Markup goes on top once.
- `company_financial_settings.default_markup_bps` and `overhead_bps` already exist (0001). A line added from an item with no markup gets the default; if the default is "Not set yet" it gets 0 and the builder says "Default markup not set yet". Overhead is a percentage of price. Both values are copied onto each version when it is saved, so a version's figures never change when settings do.

### 5.5 Credits (my call)
A `credit` line kind for discounts and "existing work removed" credits: entered as a positive amount, counted as a negative price, no markup, never on its own in an option (an option's price can't go below 0). Every other line refuses negative quantities and costs in Postgres and Zod. Margin % shows "—" when price is 0.

### 5.6 Estimate life cycle (my calls)
- Open lead: draft editable; versions saved any time.
- Win: if the draft differs from the latest version (or no version exists), Win saves it as a new version first, in the same transaction; the estimate then becomes read-only and the job panel shows that version. Later changes to price are change orders (Phase 9). 3B replaces "latest version" with "accepted version". A draft emptied of every line after version N is not a change Win saves: Win saves nothing and links the job to version N, the latest saved (branch review M-9, 14 Dec 2026).
- Save version refuses a draft that says the same as the latest version (Win's comparison: sections, options, lines, title, exclusions, notes): "Nothing has changed since version N." (Chris's ruling on branch review M-7, 14 Dec 2026), so a double-tapped Save makes one version. Version lines also keep the cost code's code and name as they read when saved (`cost_code_code`, `cost_code_name`; ruling on M-8), so renaming a code never changes an old version.
- Lost: read-only; reopening the lead makes the draft editable again.
- `delete_job` (only a Pre-construction job with no member, file or invitation): `estimates.job_id` goes back to null; winning the lead again carries the estimate to the new job.
- `delete_customer` (0031) also removes the customer's estimates, drafts and versions. This is the one path allowed past the version immutability trigger (a transaction-local flag set only inside `delete_customer`); 3B revisits it for versions already sent to a homeowner.

### 5.7 Templates (my calls)
Saved from an estimate ("Save as template", from its draft or a version) and edited in the library. A template keeps sections, options and lines with quantities; library and assembly lines keep their source and are repriced from the library when used; typed lines keep the cost John typed (his own number, not sample data). A line whose source item is archived is kept at its saved cost and marked "Item archived, check the price" in the new draft. A template may be saved from a won or lost lead's estimate on purpose (a template is a read-only copy; the estimate itself stays unchanged).

### 5.8 Notifications (my calls, per the every-new-item rule)
`start_estimate` notifies the other active owners and office (`estimate_started`); saving a version notifies the lead's owner when someone else saved it (`estimate_version_saved`). Titles go through `notification_title`; test fixtures clean them up via `disposeLeads`.

## 6. Database functions (security definer, owner/office only, `search_path = ''`)

Library: `save_cost_code`, `set_cost_code_archived` (archive or restore), `save_cost_item`, `set_cost_item_archived`, `save_assembly` (whole assembly with its items in one call), `set_assembly_archived`, `current_labor_rate_cents`, `save_estimate_template`, `delete_estimate_template`.
Estimate: `start_estimate(lead, template?)` (one per lead; moves a lead in New, Contacted or Site visit to Estimating and logs it), `save_estimate_draft(estimate, sections jsonb)` — the whole draft in one call, validated in Postgres (kinds, units, bounds, ≤ 3 options per section, recommended option belongs to its section), replacing the draft rows in one transaction and guarded by the draft's `updated_at` so two people editing at once get "Someone else changed this estimate. Reload to see it" instead of overwriting; `add_from_library(estimate, option, item | assembly, qty)` returns the lines to insert (prices copied at that moment); `save_estimate_version(estimate, label?)` computes totals and freezes; `copy_version_to_draft(version)` (start again from an older version).
`win_lead` (0026) gains: set `estimates.job_id` for the lead's estimate in the same transaction; repeat Win is unchanged.

## 7. Screens

The rail is locked and has no Estimates tile; the estimate opens from the lead. Screen designs are drawn as mockups and approved by Chris before any UI is built (as Phase 2), in the dark Command Center family.

- **Lead panel** gains an Estimate section: "Start estimate" (blank or from a template), then the latest version number, recommended total and a link to the builder.
- **Estimate builder** `/office/leads/:leadId/estimate`: sections down the page; each section has option tabs (Good / Better / Best, renamable, one marked Recommended); lines show description, quantity, unit, unit cost, markup, line price; "Add from library" (search across items and assemblies, quantity, add) and "Add line" (typed). Totals bar (cost, markup, margin %, margin after overhead, price; lowest–highest when options exist). Save draft, Save version, Versions list (open any version read-only; "Start again from this version"). Save as template (from the draft or a version) says "Templates are shared company records: leave out names and addresses." (templates outlive a customer delete). Exclusions and notes. Phone-first (Chris): single column, large tap targets, Add from library as the main action, totals bar pinned at the bottom; the desktop gets a wider version of the same screen.
- **Cost library** `/office/library` (owner and office), in the account menu beside People (Chris): Items, Assemblies, Templates, Cost codes; search and filter by trade and kind; archive and restore. Phone-first like the builder.
- **Job panel**: after Win, the job shows its estimate (read-only, latest version) for owner and office.

## 8. Access and permission proof

Owner and office only, everywhere. Crew lead, crew, trade partner and homeowner sessions get zero rows from every 3A table by direct request, and no estimate route renders for them. Integration test repeats the Phase 1 permission identities against every table. A saved version cannot be changed or deleted by anyone, including the owner and the service key path used by the app. 0035 revokes insert, update, delete and truncate on the four version tables from `service_role` (Supabase's default privileges would otherwise give the server key every new table); check after `db:push:test` with `select has_table_privilege('service_role', 'public.estimate_version_lines', 'insert');` → false.

## 9. Testing and acceptance

- Isolated tests: every function's checks and refusals; version immutability; draft conflict; prices copied at add time and unaffected by later library edits; math mirror test (Postgres function vs TypeScript on a generated set including rounding edges); audit coverage; row-rules test.
- Unit tests: the math, Zod schemas, unit and kind lists.
- e2e (iPhone WebKit + desktop Chromium): build an item, an assembly and a cost code; start an estimate on a lead; add the assembly at 30 squares; make a three-option section; add an allowance; save version 1; change a library price and see version 1 unchanged; save version 2; reopen version 1.
- **Phase 3A acceptance:** office builds a three-option kitchen estimate from assemblies on a lead, saves two versions, reopens the first unchanged, wins the lead and sees the estimate on the job; a crew lead, a trade partner and a homeowner can read none of it.

## 10. Still open (not blocking 3A)

- Sales tax: no tax line on estimates (my call; Pennsylvania contractors usually pay tax on materials rather than charging it on home-improvement work). John's accountant should confirm before Phase 5.

## 11. Recorded with this design (14 Dec 2026)

- Quick jobs (John's request): a kind of job for small calls such as a leaking sink; no estimate, proposal or contract; one flat total typed per job (no stored prices); paid by card on the spot through a Stripe pay link or QR code on the customer's own phone (a web app cannot use Stripe Tap to Pay; a card reader can be added later). Built with Phase 5.
- Email for now: sender "John Osborn <chris@allencodeco.com>", until John's own address on johnosbornrenovations.com is set up; Supabase Auth's sign-in emails need custom SMTP (Resend) with the same sender.

## 12. Left to the builder

Exact table and column names beyond those named; index choices; function argument shapes; the search implementation; component structure; pagination thresholds.
