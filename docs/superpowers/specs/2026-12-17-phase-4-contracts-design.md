# Phase 4 · Contracts and e-sign · Design

Status: **approved by Chris** (17 Dec 2026). Follows Phase 3B (accepted 17 Dec 2026; spec
`2026-12-15-phase-3b-proposals-design.md`). Blueprint: Phase 4 · Contracts and e-sign; Data model (Contracts row);
append-only rule for contract versions and signature evidence. Next migration: 0042.

## 1. Intent

John wins work on his phone (3A, 3B). Phase 4 turns that win into a signed, company-branded contract without paper:
the office prepares it from what the homeowner accepted, every homeowner on the deed signs on their own phone, John
countersigns, and everyone gets the same locked PDF. A fully signed contract is the gate before any money moves
(Phase 5 asks it). The record has to hold up: exactly what was signed, by whom, when, from where, and its fingerprint.

The phase also closes a gap Chris found (17 Dec): a job made by hand on New projects has no customer, so its homeowner
can never get a sign-in link (sign-in only emails existing accounts and answers "sent" either way) and nothing knows
who the client is. Every new job gets a customer; older jobs can be given one.

## 2. Goals, non-goals, anti-goals

**Goals**
- Every job made on New projects has a customer (picked or added); the job panel shows it and can add one to an older
  job; the homeowner invite goes out (or is held) the way Win sends it.
- One company contract template, kept in Settings · Terms as sections, any of which can require initials; edits make
  a new template version.
- Prepare contract on the job panel of a job won from a lead: scope and price from the accepted proposal, a real payment
  schedule that adds up to the price, approximate dates, signers, optional insurance and known trade partners.
- Send: required fields checked, the PDF made and fingerprinted (SHA-256), each signer emailed a link (or held, like
  proposals) and given Copy link.
- Sign in the portal: initial each marked section, agree, sign by typing or drawing. Homeowners first, then an owner
  countersigns.
- Executed: the final PDF with the signatures and evidence is stored, locked and fingerprinted, emailed to every
  signer and kept in the portal; delivery is tracked and resends use the same file.
- Revise before execution (voids every open signature and starts over); withdraw an unsigned contract; cancel an
  executed one (owner) with a reason and any settlement.
- One shared signing engine (Chris chose approach B) that change orders (Phase 9), selections (Phase 10) and lien
  waivers (Phase 11) reuse.
- One database question for Phase 5: is this job's contract executed and active.

**Non-goals (later phases or out of scope)**
- Time-and-materials or cost-plus contracts (Chris, 17 Dec: fixed price; changes come by signed change orders, Phase 9).
- Payments, deposits, Stripe, invoices (Phase 5). Phase 4 stores the schedule and answers whether billing may open.
- Change orders, selections and lien waivers themselves (Phases 9–11); only the engine they will use is built.
- Contracts for jobs made by hand (Chris, 17 Dec: contracts come only from won leads; new work starts as a lead).
- Pennsylvania- or any state-specific rules (blueprint: outside the core). John's own template text carries whatever
  his lawyer requires; the app decides nothing about compliance.
- Template approval workflow or several templates. One company template with versions.
- SMS. Email and Copy link only, as 3B.

**Anti-goals (a failure even if it works)**
- A contract, its sent PDF, a signature or an executed PDF changing after the fact.
- A signature recorded against a revision that was superseded, or against a fingerprint that is not the stored file's.
- Anyone signing out of order, signing for someone else, or the owner countersigning before every homeowner signed.
- A partly signed, withdrawn or cancelled contract answering "billing may open".
- Cost, markup, margin or overhead reaching a homeowner (same rule and check as proposals).
- A homeowner reading another customer's contract, or a signer reaching job data the job membership doesn't grant.
- An email or link carrying a URL or sender detail chosen by a caller (CLAUDE.md invitation rule).

## 3. Decisions made with Chris (17 Dec 2026)

| # | Decision |
| --- | --- |
| 1 | Hand-made jobs get a customer and homeowner invite; folded into Phase 4. |
| 2 | Homeowner signers: one to four per contract, each with their own name, email, link and record. |
| 3 | Only owners countersign. Office prepares and sends. Homeowners sign first (any order among them), then an owner. |
| 4 | Any change after a signature makes a new revision; every signature starts over. |
| 5 | Fixed price. The contract total is the accepted price; later changes go through signed change orders (Phase 9). Time and materials is out. |
| 6 | The contract shows the price the way the accepted proposal did (one price per option, or every line). |
| 7 | Approach B: contracts get their own tables; signing is one shared engine for later documents. |
| 8 | Contracts come only from won leads. Hand-made jobs get a customer and sign-in, not a contract. |

## 4. Approaches considered (signing)

- **A. Contract-only signing.** Fastest now; Phases 9–11 would each build signing again, four evidence records that
  drift. Rejected.
- **B. One shared signing engine, contracts first (chosen).** Contract tables as the blueprint lists them; signature
  requests, signatures and deliveries shared and keyed by document kind. More care now, one set of rules for good.
- **C. An outside service (DocuSign and the like).** The blueprint says e-sign is built in; adds a monthly fee and sends
  homeowners to another company's site. Rejected.

## 5. Every job has a customer

- **New projects** adds a Customer section, required (my call: every new job needs someone to sign and pay; small calls
  in Phase 5 need it too). Either pick an existing customer (search by name, phone or email; archived customers are
  not offered, as on New lead) or add one: name, and phone or email or both (the `customers_reachable` rule).
  "Invite them to the portal" is ticked when there is an email.
- `create_job` takes the customer (an id, or the new customer's details) and saves customer, house and job in one
  transaction. A new house is linked to the customer; an existing house keeps its customer if it has one.
- The invite follows Win's rule: sent at once while homeowner messages are on, otherwise held on the job
  (`jobs.invite_email`, `jobs.invite_held_at`, as leads have) and released by the job panel's Send invite and by a
  Settings · Leads save, each on its own, as held lead invites are.
- **Job panel** shows the customer (name, phone with `tel:` link, email) for every job. A job without one (made before
  this change) has Add customer (same pick-or-add form; owner and office). Changing the customer of a job won from a
  lead is refused (the lead names the customer); a hand-made job's customer can be changed until it has a homeowner
  member.
- `jobs.customer_id` is still never granted to callers: only `win_lead`, `create_job` and the new `set_job_customer`
  write it. `delete_customer` still refuses while the customer has any job.

## 6. The contract template (Settings · Terms)

- Settings · Terms' single "Contract boilerplate" box becomes **Contract template**: a list of sections, each a title
  (up to 120 characters), text (up to 20,000 characters) and an "Initial here" switch; add, remove, reorder. Warranty
  terms, payment terms and deposit rules stay as they are (they print on the contract too). Homeowners always initial
  the warranty, the contract's last section (Chris, 26 Dec 2026; 0045).
- Owner only edits it (it is company settings, owner only per the blueprint); office can read it.
- Saving makes a new **template version** (frozen, never changed). A contract keeps the version it was sent with.
- The first version is made from today's boilerplate text as one section, the first time the page is saved (my call:
  nothing is lost, and no version exists until John has seen the new editor).
- Send is refused while there is no template version ("Set up the contract template in Settings · Terms first").

## 7. What owner and office see and do (job panel)

A **Contract card** on the job panel of a job won from a lead (none on hand-made jobs).

- **Prepare contract** opens a form, prefilled from the accepted proposal (homeowner's or agreed in person):
  - Scope and price (read-only): version, chosen options, exclusions, total. A job won with no proposal at all picks a
    saved version and an option per choice section here, recorded as agreed in person by the signed-in person.
  - **Payment schedule** as rows: name ("Deposit", "Rough-in passed"), amount in dollars and cents or a percent of the
    total (shown both ways), and when it is due: on signing, on a date, or at a stage described in words (up to 120
    characters). At least one row; the rows must add up to the total to the cent ("$1,250.00 left to schedule").
    The company's deposit rules show beside it as a reminder. Up to 20 rows.
  - Approximate start and finish (dates, optional; finish after start). The proposal's typed timing shows as a hint.
  - Signers: the customer first (name, email), plus up to three more homeowners. Each needs a name and an email; no
    email twice. The countersigner is "an owner", not a named person.
  - Include insurance (insurer and policy number from company settings; refused if either is "Not set yet") and known
    trade partners (ticked from the companies on the job).
  - Save draft keeps it; Send checks everything again in Postgres.
- **Send** freezes a revision, makes the PDF, stores its fingerprint and opens one signature request per signer
  (homeowners order 1, owner order 2). Each homeowner signer gets an email with their own link, or the emails are held
  while homeowner messages are off (Send email on the card, as proposals). **Copy link** per signer always works.
- The card shows each signer's state (Not opened, Opened, Signed with date), View PDF, Resend email, and:
  - **Countersign** (owners only) once every homeowner has signed: the same review and sign screen as homeowners.
  - **Revise** (owner or office) before execution: back to the form with the current values; sending again makes
    revision N+1, voids every open request on the old one (homeowner links answer "This contract was replaced"),
    and tells signers who had signed that a new version needs signing.
  - **Withdraw** (owner or office) before execution: reason required; voids every request.
  - **Cancel** (owner only) after execution: who authorized it, date, reason, and any agreed settlement (text). The
    executed contract and its PDF stay; billing closes.
- Executed: the card shows Executed with the date, the executed PDF, and the delivery state per signer with Resend.

## 8. What the homeowner sees and does

- The email (or copied link) opens `/sign/<key>` (64 hex characters, per request, never audited). Sign-in is by email
  link to that signer's address, as `/proposal/<key>`; `redeem_signing_link` checks the signed-in email is the
  signer's, makes the homeowner profile if needed, and binds the request to them. A wrong address is told so.
- The contract page in the portal: company header, parties, scope in the proposal's price view, exclusions, payment
  schedule, dates, insurance and trade partners when included, then the template sections. Marked sections each have
  an initials box (typed initials, up to 4 letters). Then "I have read this contract and agree to it", then sign:
  type the full name, or switch to Draw and sign with a finger or mouse. Sign is enabled only when every initial is in.
- After signing: "Signed. Waiting for the other signers" (names, no emails), then Executed with Download PDF.
- **Your contracts** in the portal lists the signer's contracts (any state but withdrawn), beside Your proposals.
- Signing only reaches the contract. Job portal access stays with the job invitation; a co-owner who should follow the
  job is invited to it as usual.

## 9. The signing engine (shared)

Tables, owner and office read only (as proposals), every write through a security-definer function:

- `signing_requests`: document kind (`contract` now; `change_order`, `selection`, `lien_waiver` reserved), document id,
  the document's SHA-256, signer order, signer role (`homeowner` or `owner`), name, email, user id once redeemed,
  link key, status (`pending`, `signed`, `voided`), initials required (section keys), opened at, void reason.
- `signatures` (one per request, never changed): user id, typed name, method (`typed` or `drawn`), the drawing as SVG
  path data (my call: no image file to store, drawn crisply in the PDF), initials per section with time, agreed at,
  IP, user agent, the SHA-256 shown to the signer, signed at.
- `document_deliveries`: document kind and id, file, its SHA-256, recipient, channel (`email`, `portal`), status
  (`queued`, `sent`, `failed`), attempts, last error, times. A resend adds an attempt on the same file.

Rules in Postgres (`sign_document` and friends):
- The caller must be the request's bound homeowner, or an active owner for an owner request.
- The request is pending, its document is the current revision, every lower-order request is signed, and the
  SHA-256 the page showed equals the stored file's. Every required initial is present.
- IP and user agent come from the server action (as `accept_proposal`), trimmed to 100 and 500 characters.
- Voiding (revise, withdraw, cancel) is one statement for all of a document's open requests.
- The document kind decides who may sign and what happens on the last signature; contracts are the only kind wired now.

## 10. Data (migration 0042)

- `jobs`: `invite_email`, `invite_held_at` (§5). `create_job` gains the customer arguments (defaults null for the
  generated types); new `set_job_customer`, `send_job_invite`.
- `contract_templates` (one row) and `contract_template_versions` (sections as JSON: key, title, text, initial;
  frozen by trigger). `save_contract_template` (owner).
- `contracts`: one per job (unique `job_id`), status `draft`, `sent`, `signed` (all signatures in, executed PDF not yet
  stored), `executed`, `withdrawn`, `cancelled`; current revision; draft values (JSON, checked on send); cancel and
  withdraw details.
- `contract_revisions` (never changed, `refuse_contract_revision_change` as 3B's triggers): number, source (proposal
  id, or version id plus picks for agreed in person, with who and when), picks and section prices, total, price view,
  the scope and exclusions as frozen JSON, dates, parties (company legal name, address, identifiers shown on
  documents, insurer when included; customer and signers), trade partners when included, template version, warranty
  and payment terms, sent PDF file and SHA-256, executed PDF file and SHA-256 (set once), sent by and at.
- `contract_payment_items` (rows of a revision, never changed): order, name, amount in cents, due kind (`on_signing`,
  `on_date`, `at_stage`), due date or stage text. Send refuses unless they sum to the total.
- The signing tables (§9).
- `contract_billing_open(p_job)`: true only for an executed, not cancelled contract (Phase 5 calls it).
- Notifications: `contract_opened`, `contract_signed` (each homeowner; owners and office), `contract_ready_to_countersign`
  (owners), `contract_executed` (owners, office), linking to `/office/jobs/<id>`. Emails: `contract_signing` (link per
  signer, built from `PUBLIC_ORIGIN` at send time), `contract_executed` (the executed PDF attached, plus the portal
  path), held while homeowner messages are off, like proposals.
- Files: sent and executed PDFs are `named_users` files with `document_kind` `contract`, granted to each homeowner
  signer once their link is redeemed.
- Audit: every new table and column gets an audit decision (`audit_field_policy` or the coverage test's list);
  link keys and SVG drawings are not audited (drawing: size; key: as 3B).
- `delete_customer`: unchanged in effect (refused while they have a job, and every contract has a job).
- Execution step: after the last signature the server renders the executed PDF and calls `finish_contract_execution`
  (once only; a second call with the same file is a no-op). If rendering fails, the contract stays `signed` and the
  5-minute cron retries it; the card says "Finishing".

## 11. PDF

- React-PDF on the server, as proposals (no new dependency). Same branding, the proposal's price-view layout for scope.
- Sent PDF: the full contract with empty signature and initial blocks. Its SHA-256 is computed from the stored bytes.
- Executed PDF (my call: re-rendered from the frozen revision with the signatures filled in, plus a signing record page:
  each signer, method, initials, time with the company timezone, IP, user agent, and the sent PDF's SHA-256). It gets
  its own SHA-256. The sent PDF is kept, so both fingerprints stand.

## 12. Security and tests

- Permission proof (integration): the contract and signing tables read by owner and office only; no direct writes for
  anyone; every function refuses the wrong roles (42501); a homeowner who isn't the signer can't redeem, read or sign;
  the PDFs reach only the signers, owners and office.
- Isolated tests: schedule must equal the total; signing order; stale revision refused; fingerprint mismatch refused;
  missing initial refused; void on revise, withdraw, cancel; owner countersign only after every homeowner;
  `contract_billing_open` false for draft, sent, signed, withdrawn, cancelled and true for executed; revisions,
  items, signatures and template versions refuse update and delete; create_job with a new and an existing customer;
  held job invites; row-rule and audit-coverage tests extended.
- E2E: New projects with a customer; Prepare and Send; two homeowners sign on iPhone WebKit (typed and drawn); owner
  countersigns; executed copy downloads; Revise voids an old link.
- Phase acceptance (blueprint): a draft missing a required field can't be sent; a superseded revision can't be signed;
  a partly signed contract can't open billing; both parties get the same executed document, and a resend keeps its
  fingerprint.

## 13. Before the build

- Mockups locked 17 Dec 2026: `docs/design/2026-12-17-phase-4-mockups/`. Drawn as listed here: New projects Customer section and the job panel's customer; Settings · Terms
  Contract template; Prepare contract (phone and desktop); the Contract card states; the homeowner contract page with
  initials and typed/drawn signing (phone and desktop); Your contracts; the executed PDF's first page and signing record.
- John to supply his contract text before go-live (blueprint open question). Until then the template is whatever is in
  Settings · Terms.

## 14. Calls made in the design (from the builder read-through, for Chris to check)

- Signing links don't expire; they stop working only when the contract is revised, withdrawn or cancelled (a contract
  has no offer period like a proposal's; John can withdraw one that sits).
- After Withdraw, Prepare contract starts again on the same contract (next revision number). Cancel is final: the job
  gets no second contract in Phase 4.
- A signer email that belongs to a staff or trade partner account is refused on Prepare ("That email belongs to a staff
  login"), as a homeowner profile can't be made for it.
- Percent in the schedule is only a way to type the amount; cents are what is stored and summed.
- The owner who countersigns is whoever taps Countersign; the record names them.

## 15. Left to the builder

- Function names and argument order beyond those named; the plan's task split.
- Exact wording of messages, within the house style.
- How the drawing canvas captures strokes, within: works with a finger on iPhone Safari, clear and redo, and an empty
  drawing can't be submitted.
