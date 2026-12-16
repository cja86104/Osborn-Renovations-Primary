# Phase 3B · Proposals (the homeowner side) · Design

Status: **approved by Chris** (15 Dec 2026). Follows Phase 3A (accepted 15 Dec 2026; spec
`2026-12-14-phase-3a-estimating-design.md`). Blueprint: Phase 3 · Proposal, Acceptance record, Phase acceptance.

## 1. Intent

John builds an estimate on his phone, often at the customer's table (3A). 3B lets him send a saved version to the
homeowner as a branded proposal, lets the homeowner open it on their own phone, pick an option in each section and
accept or decline, and makes Win carry the exact proposal the homeowner agreed to. The point is closing work faster
with a record that holds up: what was offered, what was picked, at what price, by whom and when.

## 2. Goals, non-goals, anti-goals

**Goals**
- Send a frozen estimate version as a proposal, by email and by a link John can copy and text himself.
- A proposal page in the homeowner portal and a matching PDF, both branded from company settings.
- Two price views (Chris): one price per option, or every line with its price. Company default in Settings · Leads;
  chosen per proposal on Send; frozen with it.
- Homeowner actions: pick options, accept (with typed name), decline (optional reason), ask a question.
- Expiry from settings, revive, and replacement by a newer sent version.
- Win carries the accepted proposal; or, with none, John records which sent version was agreed in person (Chris).

**Non-goals (later phases)**
- E-sign, initials, countersignature, executed contract PDF (Phase 4).
- Real payment schedule, deposits, Stripe (Phase 5). 3B carries a typed payment schedule only.
- In-app messaging (Phase 6). 3B's "Ask a question" is a form that notifies the office.
- Job timeline from the schedule (Phase 7). 3B carries a typed approximate start and length.
- Text messages (SMS). No SMS provider is added.

**Anti-goals (a failure even if it works)**
- Any cost, markup, margin or overhead reaching a homeowner, by screen, PDF or direct database request.
- A sent proposal, its PDF or an acceptance changing after the fact.
- A homeowner accepting an expired, withdrawn or replaced proposal, or one sent to someone else.
- A homeowner reading another customer's proposal or any office-only lead data.
- A proposal email or link carrying a URL or sender detail chosen by a caller (CLAUDE.md invitation rule).

## 3. Decisions made with Chris (15 Dec 2026)

| # | Decision |
| --- | --- |
| 1 | Price view: both, as a company default plus a per-proposal choice ("there will be people that want it exact"). |
| 2 | Delivery: email (follows the homeowner-messages switch) plus Copy link, always available. |
| 3 | Payment schedule and approximate start and length are typed on the Send screen and frozen with the proposal. |
| 4 | Win without an in-app acceptance is allowed: John picks the sent version agreed in person; recorded as such. |
| 5 | Deleting a customer who had a proposal but never a job is allowed; the proposal is erased with them. |
| 6 | PDF made in code on the server with React-PDF (`@react-pdf/renderer`), stored at send time. |
| 7 | No subagents for this phase; native execution only. |

Chris confirmed (11:09): sign-in emails are delivered and the link works (redirecting to localhost on his local
setup, as configured).

## 4. Approaches considered (PDF)

- **A. React-PDF on the server (chosen).** Plain JavaScript in the existing Vercel function; no browser, no outside
  service. Cost: a second layout to keep in step with the page, covered by tests that compare content.
- **B. Headless Chrome printing the page.** One layout, but a ~60 MB browser in the function: slow cold starts, close
  to Vercel's size limit, fragile on platform updates. Rejected.
- **C. `pdf-lib`, every line placed by hand.** Tiny, but wrapping and page breaks are all manual for a document
  clients read closely. Rejected.
- A paid PDF API was dropped: customer data would leave the app and John would pay another bill.

## 5. What the homeowner sees and does

1. Taps the link (email or John's text): `/proposal/<token>`. Signed out, the page names the company and the masked
   email and offers "Email me a sign-in link" (the existing invite flow, `invite.$token.tsx`). Signed in as the right
   email, the invitation is redeemed (first time: a homeowner login is made) and they land on the proposal.
2. **Proposal page** in the portal (`/portal/proposals/<id>`), dark portal family, mobile first:
   company logo and identifiers; title; the house address; each section with its options (Good/Better/Best names as
   saved; recommended marked); per the frozen price view either one price per option or every line (description,
   quantity, unit, price); allowances shown as allowances; special-order lines marked; exclusions (not the estimate's notes, which are office only: Chris, 16 Dec 2026); payment
   schedule and approximate start and length as typed; warranty terms and payment terms from Settings · Terms as
   they were at send; the expiry date; Download PDF. Fixed-scope sections ("Standard") show no choice.
3. **Choosing**: one option per section with a choice; the total updates (from the frozen option prices,
   `estimate_version_options.price_cents`;
   the server recomputes on accept and refuses a mismatch).
4. **Accept**: every choice made, "I accept this proposal" ticked, full name typed, Accept. Recorded: proposal,
   version, options picked, each section's price and the total, the signed-in user and email, typed name, time, IP,
   user agent. Then a confirmation screen ("John will be in touch about the contract").
5. **Decline**: optional reason (up to 1,000 characters).
6. **Ask a question**: a box (up to 2,000 characters); goes to owner and office.
7. **States** the page shows instead of the actions: Accepted (with what was picked), Declined (can still Ask a
   question), Expired ("ask John to renew it"), Replaced ("a newer proposal was sent", link to it if still theirs),
   Withdrawn.
8. Portal home: a homeowner with no job sees "Your proposals" (each with status) instead of the "Welcome" empty view;
   one with a job keeps today's home, with proposals listed under it.

## 6. What owner and office see and do

1. **Send to homeowner** on a saved version (version view in the builder; the lead panel's Estimate card): a sheet
   (phone) or panel (desktop) with: homeowner email (from the customer, editable, required); price view (default from
   settings); payment schedule (up to 1,000 characters, optional); approximate start and length (up to 300, optional);
   expires on (date, default today + the setting); a preview link. Send freezes it, moves the lead to Proposal sent,
   queues the email if homeowner messages are on (else holds it, as Win's invite), and shows Copy link.
2. **Proposal card** on the lead panel: status (Sent, Opened, Accepted, Declined, Expired, Replaced, Withdrawn), sent
   and first-opened times, version number, price view, options picked and accepted total, decline reason, questions
   asked; actions Copy link, View PDF, Send email again (when held or to resend), Revive (expired: new expiry date),
   Withdraw (open proposal; the homeowner sees Withdrawn).
3. Sending a newer version makes the open proposal Replaced; only one proposal per estimate is open at a time.
   An accepted proposal can be replaced too (the homeowner changed their mind before Win; my call): its acceptance
   is kept as history, and Win then uses the newer proposal's acceptance or asks as below.
4. **Notifications** (in-app; email when the person's channel is on) to active owners and office: opened (first
   time only), accepted, declined, question asked. Kinds link under `/office/leads/<id>` (3A rule). An accepted or
   declined proposal also moves nothing by itself except the record: the lead stays in Proposal sent until Win or Lost.
5. **Stale page**: when a homeowner posts an action against a proposal that is no longer open, the server refuses
   with the current state and the office gets a "homeowner tried to act on an old proposal" notification (blueprint).
6. **Win**:
   - With an accepted proposal: Win carries that version and the picks onto the job (estimate stays linked; the job
     panel's estimate card shows the accepted version, picks and accepted total instead of "latest version").
   - With none: Win asks "Which sent proposal did they agree to?" (sent, not withdrawn; expired allowed) and the option
     per section, and records an acceptance of type in-person by the signed-in person (no typed homeowner name, IP).
   - With no proposal ever sent: Win works as in 3A (latest version, saved first if changed). (My call: John still
     wins handshake work he never sent.)
   - The homeowner who redeemed a proposal invitation is added to the job at Win directly (no second invitation);
     otherwise Win's invite works as today.
7. **Settings · Leads** gains: "Show homeowners" (one price per option / every line with its price) and "Proposals
   expire after" (1–180 days, default 30).

## 7. Data (migration 0038)

All writes through security-definer functions; select-only grants; row rules in the once-per-query form; every new
table and column gets its audit decision in the same migration.

- `proposals`: `id`, `estimate_id`, `version_id` (the frozen version), `lead_id`, `customer_id`, `recipient_email`,
  `price_view` (`option_totals` | `line_items`), `payment_schedule`, `timing`, `warranty_terms`, `payment_terms`
  (copied from settings at send), `identifiers` (jsonb copy at send of the company identifiers marked `show_on_documents`, in `sort_order`),
  `expires_on` (company date), `sent_at`, `sent_by`, `first_opened_at`, `status`
  (`open`, `accepted`, `declined`, `replaced`, `withdrawn`; expired is computed from `expires_on`), `revived_at`,
  `pdf_file_id`. Frozen columns cannot change after insert (trigger, as version tables); status columns change only
  through the functions.
- `proposal_acceptances` (append-only): `proposal_id` unique, `kind` (`homeowner` | `in_person`), picks (jsonb:
  section → option, with each section's price), `total_cents`, `accepted_by`, `email`, `typed_name`, `ip`,
  `user_agent`, `accepted_at`. Insert only through `accept_proposal` / `win_lead`.
- `proposal_events`: declines, questions, opens, stale attempts (kind, text, by, at); read by owner and office.
- Invitations: a homeowner invitation may point at a proposal instead of a job (`invitations.proposal_id`; the
  `invitations_job_required` check becomes "job or proposal" for homeowners). Redeeming one grants a
  `proposal_recipients` row (user ↔ proposal), never a job membership.
- Homeowner reads: a homeowner reads only proposals where they are the recipient, through security-definer read
  functions that return the frozen content without `cost`, `markup`, `margin` or `overhead` fields, shaped by the
  proposal's price view (option totals only in `option_totals`). No grant on estimate or version tables changes.
- PDF: stored in private storage as a `files` row with `audience = 'named_users'`, `document_kind = 'estimate'`,
  `job_id` null, and a `file_grants` row for the recipient once they redeem (owner and office read as today).
  At Win, `job_id` is set and the grant stays.
- Functions: `send_proposal`, `withdraw_proposal`, `revive_proposal`, `record_proposal_open`, `accept_proposal`,
  `decline_proposal`, `ask_proposal_question`, `my_proposals`, `proposal_for_homeowner`; `win_lead` gains
  the accepted proposal path and the in-person acceptance; `delete_customer` also removes proposals, acceptances,
  events, recipients, invitations and the PDFs (Chris #5; returns the storage paths like lead photos).
- Email templates: `proposal` (send) only; it carries no link, `deliverDue` builds `/proposal/<token>` from
  `PUBLIC_ORIGIN`. It follows `homeowner_messages_enabled` and `homeowner_message_still_due` (withdrawn, replaced or
  expired: withdrawn from the queue).
- Proposal nudge (0027–0029) keeps working off the Proposal sent stage; it is not sent once the proposal is accepted
  or declined (my call).

## 8. PDF

`@react-pdf/renderer` (exact version pinned by the lockfile), server only (`*.server.tsx`), self-hosted fonts from the
existing font packages (TTF/WOFF files registered with React-PDF), brand colors and logo from company settings.
Letter size, page numbers, company footer. Generated inside Send, before the proposal is committed visible; if it
fails, Send fails and nothing is sent. Stored once; never regenerated (Revive and Withdraw don't change it).

## 9. Security and tests

- Integration: every Phase 1 permission identity against every new table and function; a homeowner reads only their
  own proposal and never a cost field (checked on raw function output); accept refused when expired, replaced,
  withdrawn, wrong user, wrong total, missing pick; double accept returns the first; Win carries the accepted picks.
- Isolated: version immutability unchanged; frozen proposal columns refused; audit coverage; row rules once per query.
- Unit: price view shaping; totals; PDF content (sections, options, totals) matches the page's data.
- e2e (iPhone WebKit + desktop Chromium): Send with each price view, Copy link, homeowner opens, picks, accepts;
  decline; question; expiry and revive; Win with accepted and in-person.
- **Phase 3B acceptance (blueprint):** office builds a three-option kitchen estimate from assemblies, sends it, and
  sees the homeowner open it and choose an option; Win carries that exact proposal.

## 10. Before the build

- Mockups locked by Chris (15 Dec 2026): `docs/design/2026-12-15-phase-3b-mockups/` (canvas
  https://claude.ai/artifact/1pUMoCzB2tMLdSDt71HhRJ). The Send screen is drawn as a phone sheet; on desktop it opens
  as the same form in a panel.
- Go-live check: on previews and production, `PUBLIC_ORIGIN` and Supabase Auth's allowed redirects must point at the
  real site, or homeowners' sign-in links land on localhost.

## 11. Left to the builder

Exact column names and lengths beyond those above, function argument shapes, component structure, and the PDF's page
layout within the locked mockup.
