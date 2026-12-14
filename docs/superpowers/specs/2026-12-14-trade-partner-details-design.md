# Trade partner contact details and office notes — design

Date: 14 Dec 2026 · Status: approved by Chris, 14 Dec 2026 ("sounds right, go") · Migration 0034

## Why

Chris, testing: Add company on Trade partners takes only a name and a trade, so there is nowhere to keep how to reach
the company. Owner and office need the company's main contact, phone, email and address on hand, and a private place
for their own notes about the company.

## Goals

- A trade partner company carries: main contact (name), phone, email, address (street, unit, town, state, ZIP). All
  optional.
- Office notes: private notes about the company that only owner and office can read, never the company's own people.
- Add company and a new Edit company use the same fields; companies added before today get their details through Edit
  (name and trade become editable too, which they were not).
- Each company card shows the details: phone as a tap-to-call link, email as a mail link, the address on one line,
  office notes with their line breaks.

## Non-goals

Rates, insurance (COI), W-9, a multi-person contacts list and per-trade scope stay with Phases 7 and 11. No map pin
for the company address. Crew and homeowners see none of this.

## Anti-goals

- A trade partner's people able to read office notes by any route.
- A company saved with its name but not the details typed (half-saved).

## Who sees what

| | Owner / office | That company's people | Everyone else |
|---|---|---|---|
| Contact, phone, email, address | write, read | read (their own company row, existing `sub_companies_select`) | none |
| Office notes | write, read | none | none |

## Approaches

1. Details as columns on `sub_companies`; office notes in their own owner/office-only table; one security-definer
   function saves both in one transaction. **Chosen.** The company row is already readable by its own people, which
   is fine for their own contact details and exactly why notes cannot live there.
2. Everything in a separate staff-only table. Hides the details from the company's own people for no reason and adds
   a lookup to every card. Not chosen.
3. Notes as a column with column-level revokes. Postgres column privileges would need every reader to list columns
   and is easy to undo by accident with `select *`. Not chosen.

## Design

- Migration 0034:
  - `sub_companies` gains `contact_name` (1–120 characters), `phone` (digits, `^[0-9]{10,15}$`, as `customers.phone`
    in 0024), `email` (lowercase, trimmed, contains `@`, at most 254, as `customers.email`), `address_line1`,
    `address_line2`, `city`, `region` (each 1–120), `postal_code` (1–20). All null when empty.
  - `sub_company_notes`: `sub_company_id` primary key → `sub_companies` on delete cascade, `body` 1–2,000 characters
    after `trim_whitespace()` (0033), `updated_at`, `updated_by`. Row rule: owner and office only
    (`(select public.is_org_staff())`). Select grant only; no direct writes.
  - `save_trade_partner(p_company uuid, p_name text, p_trade text, p_details jsonb, p_notes text)` security definer,
    owner/office only: inserts when `p_company` is null (the 0018 "added" notification still fires), else updates
    name, trade and every detail column; writes or deletes the notes row; returns the company id. An empty value
    clears its column (the whole form is sent).
  - Audit: the new columns are added to `sub_companies` in `audit_field_policy`; `sub_company_notes` gets its policy
    (`key_columns` `sub_company_id`) and the capture trigger.
- Server: a Zod schema shared by Add and Edit — phone accepted as any 10-digit US number (or 11 starting with 1),
  stored as digits ("Use a 10-digit phone number."); email checked and lowercased ("Check the email address.");
  address fields trimmed; notes trimmed after CRLF → LF and counted in characters ("Office notes: use 2,000
  characters or fewer."). `addTradePartner` and new `updateTradePartner` call the function and read back the row and
  the notes before reporting success. `listTradePartners` returns the details and notes.
- Screen: Add company panel and an Edit company form opened from an Edit button on each card share one fields
  component: Company name, Trade, Main contact, Phone, Email, the address fields laid out as on jobs, Office notes
  (help: "Only you and the office can see this."). The card shows contact · phone · email · address under the
  header when any is set, then office notes.

## Tests

Isolated: owner/office save and clear every field and notes in one call; the company's own person reads its contact
details and zero notes rows; another company's person, crew and homeowner read neither; crew and subs cannot call
the function or write the notes table; phone, email and length checks refuse bad values; audit records both.
Unit: the schema (phone normalisation, email, blanks to null, CRLF, limits and messages). E2E: add a company with
details and see them on its card; edit an existing company's phone and notes.

## Left to the builder

Card layout details and where Edit sits among the existing buttons.
