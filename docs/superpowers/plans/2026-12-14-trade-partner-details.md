# Trade partner contact details and office notes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trade partner companies carry a main contact, phone, email and address (owner and office write; the company's own people may read their row) plus office notes only owner and office read, set on Add company and a new Edit company.

**Architecture:** Columns on `sub_companies`, a `sub_company_notes` table behind an owner/office-only rule, one security-definer `save_trade_partner` that writes both in one transaction; `app/lib/trade-partners.server.ts` validates and reads back; one fields component serves Add and Edit.

**Tech Stack:** Postgres (Supabase), React Router v7, TypeScript strict, Zod, Tailwind, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-trade-partner-details-design.md`

## Global Constraints

- Limits: contact, street, unit, town, state 1–120; ZIP 1–20; email ≤ 254, lowercase, contains `@`; phone `^[0-9]{10,15}$`; notes 1–2,000 characters after `trim_whitespace()`; blanks stored as null / no notes row.
- Notes counted in characters (`charCount` from `~/lib/jobs`), CRLF → LF before trimming.
- Copy: labels "Company name", "Trade", "Main contact", "Phone", "Email", "Street address", "Unit or suite", "City or town", "State", "ZIP", "Office notes"; notes help "Only you and the office can see this."; errors "Use a 10-digit phone number.", "Check the email address.", "Office notes: use 2,000 characters or fewer."; buttons "Edit", "Save company", "Cancel".
- Row rules wrap `is_org_staff()` in a sub-select; no direct write grants on `sub_company_notes`; optional function arguments `default null`; this is migration `0034`.
- No branch, no commits: each task stops for Chris.

## Review Focus

1. A company's own person reads `sub_company_notes` through any route (select, audit log, function) — must be impossible.
2. Editing a company with no notes and an empty notes box adds no row and reports success.
3. A phone typed as "717.555.0148" or "+1 (717) 555-0148" saves as `7175550148` and shows "(717) 555-0148".
4. Editing name only on a removed company keeps it removed (status untouched by save).
5. A failed Edit keeps the typed values in the form.

---

### Task 1: Database (migration 0034)

**Files:** Create `supabase/migrations/0034_trade_partner_details.sql`, `tests/isolated/trade-partner-details.test.ts`; modify `app/lib/database.types.ts` (by hand; Chris regenerates, expecting no diff).

**Interfaces — Produces:** `sub_companies` columns `contact_name, phone, email, address_line1, address_line2, city, region, postal_code` (all `text | null`); table `sub_company_notes(sub_company_id uuid pk, body text, updated_at, updated_by)`; `save_trade_partner(p_company uuid default null, p_name text, p_trade text default null, p_details jsonb default null, p_notes text default null) returns uuid` with `p_details` keys exactly the column names.

- [ ] **Step 1: Failing isolated tests:** `saves and clears every detail and the notes in one call`; `the company's own person reads its details but no notes; other companies, crew and homeowners read neither`; `only owner and office can save` (crew and sub → `42501`; sub `insert into sub_company_notes` → `42501`); `bad phone, email and over-long text are refused` (`23514`); `editing keeps the status` (removed company stays removed); `adding notifies the other owners and office` (0018 trigger still fires through the function); `audit records the details and the notes` (notes keyed by `sub_company_id`).
- [ ] **Step 2: Run** `runuser -u tester -- npx vitest run tests/isolated/trade-partner-details.test.ts` → FAIL.
- [ ] **Step 3: Migration** per spec: columns with checks; `grant update (contact_name, phone, email, address_line1, address_line2, city, region, postal_code)` is NOT added (only the function writes them); notes table, RLS, select grant, policy; `save_trade_partner` (`require_org_staff()`; insert with `created_by = auth.uid()` or `update … where id = p_company` raising `P0002` when missing; `public.set_sub_company_notes`-style write inline); revoke/grant; audit policy and trigger.
- [ ] **Step 4: Run** the new file and the whole `tests/isolated` → PASS.
- [ ] **Step 5: Types** by hand; `npm run typecheck` → exit 0. Stop for Chris.

### Task 2: Server

**Files:** Modify `app/lib/trade-partners.server.ts`; create `tests/unit/trade-partner-details.test.ts`.

**Interfaces — Produces:** `tradePartnerDetailsSchema` (Zod object: `name`, `trade`, `contactName`, `phone`, `email`, `address_line1`, `address_line2`, `city`, `region`, `postal_code`, `notes`; output nulls for blanks, phone as digits); `type TradePartnerDetails` (its output); `addTradePartner(ctx, input: TradePartnerDetails): Promise<{ id: string }>`; `updateTradePartner(ctx, id: string, input: TradePartnerDetails): Promise<void>`; `TradePartner` gains `contactName, phone, email, address: JobAddressColumns, notes` (all nullable / the address object).

- [ ] **Step 1: Failing unit tests:** phone "717.555.0148" and "+1 (717) 555-0148" → "7175550148"; "555-01" → "Use a 10-digit phone number."; "Bob@Example.COM " → "bob@example.com"; "bob@" → "Check the email address."; blanks → null; notes "a\r\nb" → "a\nb"; 2,001-character notes → "Office notes: use 2,000 characters or fewer."; name missing → "Give the company a name.".
- [ ] **Step 2: Run** → FAIL. **Step 3:** implement with `normalizePhone`/`normalizeEmail` from `~/lib/leads`, `charCount` from `~/lib/jobs`; both writes call `save_trade_partner` and read back the row (every column) and the notes, else `TradePartnerError("Nothing was saved. Try again.")`; list reads the new columns and `sub_company_notes` for the listed ids in the existing `Promise.all`. **Step 4:** unit test, typecheck, lint → PASS. Stop for Chris.

### Task 3: Screen

**Files:** Create `app/components/command/TradePartnerFields.tsx`; modify `app/routes/office.trade-partners.tsx`, `tests/e2e/trade-partners.spec.ts`.

**Interfaces — Consumes:** Task 2. **Produces:** `TradePartnerFields({ company }: { company: TradePartner | null })`.

- [ ] **Step 1: Failing e2e:** `adding a company with its details shows them on its card` (contact, "(717) 555-0148" as a `tel:+17175550148` link, email as `mailto:`, "221 Walnut Bottom Rd, Mechanicsburg, PA 17055", notes); `editing a company saves its phone and notes and keeps its status`.
- [ ] **Step 2: Implement:** `add` intent and a new `edit` intent (`companyId`) both parse `tradePartnerDetailsSchema`; Add panel renders the fields; each card gets an Edit button that swaps the card body for the same fields with Save company / Cancel (opened again after a failed save, values kept from the submitted form); card shows the details and notes (`whitespace-pre-line [overflow-wrap:anywhere]`).
- [ ] **Step 3: Run** `npm run typecheck && npm run lint && npm test && npm run build` → exit 0. Chris runs `npx playwright test tests/e2e/trade-partners.spec.ts`. Stop for Chris.

### Task 4: Docs

- [ ] Blueprint decision-history row and Phase 7 · Subs note; data model row; CLAUDE.md standing rule and "Read first" (0034 to be applied; next migration 0035). Stop for Chris.
