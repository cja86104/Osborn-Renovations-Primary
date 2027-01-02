# Contractor OS · Production Build Blueprint

**Canonical build specification · 7 December 2026 · Allen Code Co.**

**Authority.** Build every company installation from this document. It incorporates the supplied Contractor OS scope and supersedes its build instructions. Kirra supplied the document structure only. Chris approves changes to scope, architecture, dependencies, AI routing and release. All core phases (1–13 plus Phase 2B, the public website) are planned. Implementation, vendor connections, validation and deployment have not been attested here.

**How to use this file.** Start with the system diagrams and locked decisions, then work one numbered phase at a time. A feature described in an earlier screen belongs to the phase that delivers its underlying transaction. Only expose actions whose production workflow exists. Read the phase and its acceptance gate again before handing it back.

## Overview

Contractor OS is one app that runs a general contractor's whole business from first call to warranty. It moves the company off paper, keeps the books in QuickBooks Online, and gives every homeowner a portal to see the job and pay for it.

Primary users are residential general contractors handling kitchens, bathrooms, additions, roofing, flooring and remodeling. Trades, branding, service areas and optional taglines belong to each company’s private configuration.

Built by: Allen Code Co. Allen Code Co owns the code; the client gets a license to use it.

## Success criteria

- Every job lives in one record: lead, estimate, contract, schedule, change orders, payments, photos, permits, closeout.
- The owner, office, crews and subs use it daily, on their phones, without going back to paper.
- A contract follows the company’s approved template and signer workflow. The reusable application makes no jurisdiction-specific compliance determination.
- Homeowners sign, approve and pay inside the portal, and every payment lands in QuickBooks without being typed twice.
- The owner sees, at any moment, what each job was estimated at versus what it is actually costing.
- Production-ready on every section: no mock data, no placeholders, typecheck and lint clean, tests passing.

## How the job moves through the system

```mermaid
flowchart TD
    L["Inquiry and site visit"] --> E["Versioned estimate"]
    E --> P{"Homeowner decision"}
    P -->|Revise| E
    P -->|Accept| J["Won lead and job record"]
    J --> C["Contract and countersignature"]
    C --> B["Deposit and milestone billing"]
    C --> S["Schedule and field work"]
    S --> Q{"Scope change?"}
    Q -->|Yes| O["Signed change order"]
    O --> B
    O --> S
    Q -->|No| F["Punch list and inspections"]
    B --> K["Closeout checklist"]
    F --> K
    K --> W["Warranty and referrals"]
```

A homeowner enters through a grant to the sent proposal. Office converts the won lead and grants job access once. Each signed revision keeps its own identity so later invoices, costs and warranty records can be traced to what the parties approved.

## Locked decisions

These are settled and are not reopened during the build.

| Decision | What is locked |
| --- | --- |
| Reuse and tenancy | One Allen Code Co codebase, licensed for reuse across companies. Each company operates a separate installation with its own production data, storage, domain, credentials, accounting connection and billing account. Many crews and jobs per installation. |
| Ownership | Allen Code Co owns the source. Each company supplies its identity, credentials, rates, trades, documents and branding through private onboarding. |
| Starting point | The client runs on paper today. No data migration; onboarding includes setting up QuickBooks Online. |
| Accounting | QuickBooks Online, two-way sync, built into the app. |
| Payments | Stripe (cards and ACH). No Stripe Connect. The webhook uses the app's own exact address, with no redirect. |
| Chat AI model | anthropic/claude-haiku-5.5 through OpenRouter for every AI feature. |
| Image generation | xAI Grok Imagine Image 2.0 through OpenRouter, for design previews. Swappable by config. |
| Speech | Same setup as Auntie's Tykes: Whisper Large v3 Turbo pinned to Groq for speech-to-text, Gemini Flash Lite TTS with a GPT-4o mini TTS fallback for speech-out. |
| Platform | Phone-first PWA. Must work in Safari on iPhone. |
| Framework | React Router v7 in framework mode on Vite, deployed to Vercel with the official React Router preset. Replaces Next.js (amended 7 Dec 2026). |
| Public website | Built into the same app as Phase 2B: server-rendered public pages fed by company settings, the intake form and the portfolio (added 7 Dec 2026). |
| Visual system | "Command Center" for the office app and field screens: dark navy HUD with tan glow accents, title bar with live clock, isometric icon rail, a central 3D job map framed by cut-corner data panels; field screens use a daylight high-contrast variant of the same family. Palette navy, tan, light tan, paper from company settings as CSS variables; Instrument Serif, Hanken Grotesk and Chakra Petch. Locked mockups for every role (8 Dec 2026): Command Center (owner, office), dark homeowner portal, dark trade partner portal, daylight crew phone, sign-in; in `docs/design/2026-12-08-locked-mockups/`. Each element arrives with its phase exactly as drawn (map: `docs/superpowers/specs/2026-12-08-role-screens-redesign-design.md` §5). Command Center rail (9 Dec 2026): Job map 1, Schedule 7, Money 5, Crew 7, Leads 2, New projects 1 (new jobs and jobs not started; Plans, drawings and plan files across jobs, join it in Phase 7), Suppliers 10, Trade partners 1; Archive (closed-out jobs, Phase 12) moves off the rail. Clicking a job on the map opens a full job panel that each phase extends. Headings in Playfair Display. The public website stays on direction B (photo-led brochure). No default component-library look (direction B added 7 Dec 2026; Command Center approved 8 Dec 2026). |
| Email | Resend, used as Supabase Auth's custom SMTP and for app notifications (decided 7 Dec 2026). |
| Reuse | Fresh repo, built from scratch. Renovation OS and Auntie's Tykes are reference only: no code is copied, and nothing in either repo is changed. Vision Home AI is not used. |
| Budget and timeline | Owned by Chris, not part of this spec. |

## Users and roles

There are six roles. Access is scoped per job: a crew member, sub or homeowner sees only the jobs they are attached to. This is enforced in Postgres row-level security, not only in the UI.

| Role | Who | Sees | Can do |
| --- | --- | --- | --- |
| Owner | Company owner | Everything | Everything, including settings, pricing, user management, payouts and QuickBooks connection |
| Office | Office or admin staff | All jobs, leads, money | Leads, estimates, contracts, scheduling, invoicing, change orders; no company settings or user deletion |
| Crew lead | Foreman on site | Assigned jobs, full scope and schedule, no margins | Daily logs, photos, time for their crew, punch list, request change orders, receive materials, message the office |
| Crew | Field workers | Assigned jobs, today's tasks | Clock in and out, photos, task check-off, voice notes, message the office |
| Sub | Subcontractor company user | Their scope on assigned jobs only, no other trades' pricing | Their schedule, upload COI and W-9, submit bids and invoices, sign lien waivers, photos of their work, message the office |
| Homeowner | The customer | Their own job only | View estimates and schedule, sign, approve change orders and selections, pay, message, warranty requests |

Rules:

- Crew and sub users never see contract price, margin or other customers.
- Before a job exists, a homeowner receives an expiring invitation to one sent proposal. On redemption, bind its grant to the authenticated recipient and exact proposal. A grant never opens the customer’s other properties or jobs.
- Each user holds one company role. Staff organization-wide permissions, job memberships, sub scope assignments, proposal grants, document audiences and field-level projections govern access. The server derives authority from the signed-in identity.
- Record business changes with actor, timestamp and permitted before/after fields. Exclude secrets and restricted document payloads at collection.

## Architecture and stack

One React Router (Vite) app on Vercel, one Supabase project, and every AI call going through one OpenRouter client.

| Layer | Choice |
| --- | --- |
| App | React Router v7 framework mode on Vite, TypeScript strict, Tailwind, shadcn/ui restyled to the visual system. Secret-bearing modules are named `*.server.ts` so they never ship to the browser |
| Mobile | Installable PWA, phone-first, Safari on iPhone is the reference browser |
| Database | Supabase Postgres with row-level security on every table |
| Auth | Supabase Auth: email magic link and password for staff, magic link for homeowners and subs |
| Files | Supabase Storage, private buckets, signed URLs, photos resized on upload |
| Validation | Zod schema on every route, loader input and action, from the first commit |
| Payments | Stripe Checkout for cards and ACH, webhooks at https://<the app's address>/api/stripe/webhook |
| Accounting | QuickBooks Online API with OAuth 2.0, tokens encrypted at rest |
| E-sign | Built in: typed or drawn signature, IP, timestamp, document hash, signed PDF stored |
| PDF | Server-side PDF generation for estimates, contracts, change orders, invoices, lien waivers |
| Email and SMS | Resend for email (Supabase Auth SMTP and notifications), Twilio for SMS |
| Jobs and cron | Vercel Cron for reminders, QuickBooks sync retries, expiring COIs |
| Observability | Langfuse on every OpenRouter call, Vercel logs, Sentry for errors |
| Tests | Vitest unit tests, Playwright end-to-end, typecheck, lint |

### Production system boundaries

```mermaid
flowchart TD
    U["Public site, office, field, sub and homeowner surfaces"] --> N["React Router app and validated server routes"]
    U --> Q["Device queue for field capture"]
    Q --> N
    N --> A["Supabase Auth"]
    N --> D["Postgres policies and transactional writes"]
    N --> F["Private files and signed documents"]
    D --> O["Durable delivery queue"]
    O --> I["QuickBooks, email and SMS"]
    N --> S["Stripe payment collection"]
    S --> H["Verified webhook inbox"]
    I -->|Accounting events| H
    H --> D
    N --> AI["Scoped OpenRouter tools"]
```

One deployment has one owner-controlled accounting realm and payment account. Resolve these from server configuration. Route every notification and external write through an operation with a stable identity, attempt history and a recoverable failure state.

## AI model configuration

Model ids come from environment variables, never hardcoded, using the same config pattern as Auntie's Tykes (config.ts plus one openrouter.ts client with ordered fallback lists). A missing variable is a configuration error, never a silent default.

| Variable | Value |
| --- | --- |
| AI_MODEL_CHAT | anthropic/claude-haiku-5.5 |
| AI_MODEL_CHAT_PROVIDER | anthropic (pinned, matching Auntie's Tykes' escalation tier) |
| AI_MODEL_IMAGE | x-ai/grok-imagine-image-2.0 (confirm the exact slug on OpenRouter before wiring) |
| AI_MODEL_STT | openai/whisper-large-v3-turbo |
| AI_MODEL_STT_PROVIDER | groq |
| AI_MODEL_TTS | google/gemini-3.8-flash-lite-tts |
| AI_MODEL_TTS_FALLBACK | openai/gpt-4o-mini-tts-2025-12-15 |
| AI_MODEL_TTS_VOICE | Per installation, picked with the client. First installation: Erinome |

The required chat workflow takes photographs and PDFs and returns validated structured output. Verify exact model IDs, input modalities, pinned providers and account entitlement before enabling the feature. A mismatch blocks that integration pending Chris’s decision.

Record through MediaRecorder and upload to the transcription route. Prime a shared audio element in the initiating tap on Safari and split long spoken replies by sentence. Measure time to first audio on a physical iPhone against the source design target of about three seconds.

## Build order

Fourteen named sections (Phases 1–13 plus 2B), built in this order with a stop and sign-off after each. Every section ships complete and production-ready; the order is about dependencies, not about cutting scope.

1. Foundation: auth, roles, job membership, company settings, audit log, notifications, file storage.
2. Leads and CRM: intake form, pipeline, follow-ups.
2B. Public website: home, services, our work, about, request an estimate, contact, legal pages.
3. Estimating and proposals: cost library, assemblies, good/better/best options.
4. Contracts and e-sign: company-owned terms, immutable versions, signing and delivery.
5. Payments and QuickBooks Online: deposits, milestones, invoices, two-way sync.
6. Homeowner portal: status, documents, approvals, payments, and in-app messaging for every role.
7. Jobs, scheduling, crews and subs: calendar, assignments, dispatch.
8. Field app: daily logs, photos, time clock, tasks, voice notes.
9. Change orders, selections and allowances.
10. Job costing, POs and receipts: estimate versus actual.
11. Permits, inspections, lien waivers, sub compliance and insurance claims.
12. Closeout, warranty and reviews.
13. AI layer: the assistant plus the AI features built into earlier sections.

AI features that belong inside a module (estimate drafting in Phase 3, receipt capture in Phase 10) are designed with that module but switched on in Phase 13. This way each module works fully without AI first.

### Build dependency diagram

The numbers are the phase sign-off order. Arrows show the earlier records each later phase consumes.

```mermaid
flowchart TD
    A["1 · Identity and permissions"] --> B["2 · Leads and properties"]
    B --> W["2B · Public website"]
    B --> C["3 · Estimates and proposals"]
    C --> D["4 · Contracts and signatures"]
    D --> E["5 · Billing and QuickBooks"]
    E --> F["6 · Homeowner portal"]
    B --> G["7 · Scheduling and crews"]
    G --> H["8 · Field capture"]
    F --> I["9 · Changes and selections"]
    H --> I
    E --> J["10 · Purchasing and job costing"]
    I --> J
    G --> K["11 · Permits, insurance and waivers"]
    J --> K
    K --> L["12 · Closeout and warranty"]
    F --> L
    L --> M["13 · AI across approved workflows"]
    J --> M
```

### Phase handoffs

| Early surface | What ships in its phase | Later phase that extends it |
| --- | --- | --- |
| Foundation and leads | Real job identity, invitations, file audiences and atomic lead conversion | Phase 3 adds sent proposal redemption and acceptance |
| Public website | Pages, website content editor, native intake form and owner-added showcase projects with recorded consent | Phase 12 publishes closed-out jobs into the same gallery and links real reviews |
| Proposals, signatures and deposits | Narrow homeowner screens for the specific production action in Phases 3–5 | Phase 6 unifies those screens, messages and payment history |
| Crew board | Assignment, dependencies and schedule conflict checks | Phase 11 enforces inspection outcomes and insurance blocks |
| Field app | Durable audio and delivery evidence with real supplier references | Phase 10 matches receipts to POs. Phase 13 transcribes audio |
| Job budget | Phase 4 freezes the accepted cost basis. Phase 9 records approved deltas | Phase 10 reconciles commitments, actuals and forecasts |
| Portal closeout | Each phase adds its actions to the existing job | Phase 12 releases the package and opens warranty intake |

## Phase 1 · Foundation

Everything else depends on this: who people are, what they can reach, and a record of what they did.

### Auth and users

- Staff (owner, office, crew lead, crew) are invited by the owner or office. There is no public signup.
- Staff invitations follow the role policy above. Office can invite field staff; only the owner grants owner or office privileges. Homeowner and sub invitations bind to their recipient and authorized resource. A sent proposal opens directly when available.
- Sessions persist on the phone so crews are not logging in every morning.

### Roles and access

- profiles.role holds one of the six roles.
- job_members links a user to a job and captures the job role. Phase 1 owns the minimal jobs identity record so membership has a real foreign key. Phase 7 extends it for scheduling.
- Apply row policies and least-privilege column access before loading data. Keep pricing, labor rates, private contact details and sub paperwork in separately protected records or explicitly authorized projections. Restrict base-table reads too.

### Company settings (owner only)

- Legal name, DBA, address, phone, email, logo, brand colors.
- Company timezone, business address, optional business registration identifiers, insurer and policy details.
- Trades offered, default markup and overhead percent, labor rates by role, tax settings.
- Contract boilerplate, warranty terms, payment terms, deposit rules.
- Notification defaults.

### Audit log

- Database triggers write append-only audit entries for business mutations. Capture actor, table, row ID, action, allowed before/after fields and timestamp. AI actions also identify the actual model and tool.
- Capture approved business fields through database triggers. Exclude audit tables from recursive logging. Record actor type for user, authorized background task and integration. Record a change to a credential by identity and time only.

### Notifications

- In-app notification center with badges, plus email and SMS by preference.
- Every new item in the app arrives with a notification: a nav badge, a "New" marker or a dashboard alert. This is a standing rule for every section.

**Permission proof.** Test office, assigned crew, unassigned crew, two subs on one job and a homeowner across two properties. Use direct database requests and private file requests as each identity. A plumber can open their bid, while the electrician on that kitchen cannot. A homeowner sees released photo derivatives only. Field accounts cannot select internal prices or margins. Restrict membership changes, role changes and service-key paths separately. Test invitation expiry, reuse and revocation. Phase 3 repeats the two-property test with real proposals.

**Phase acceptance.** staff, a homeowner and a sub can each sign in on an iPhone and see only what their role allows. Tests must prove a crew user cannot read a job they are not assigned to, by querying it directly.

## Phase 2 · Leads and CRM

Every inquiry becomes a lead with one owner and a next step, so none are lost on a sticky note.

- Intake: a public request form (embeddable on their website) captures name, contact, address, trade, project description, timeline, budget range and photos. Office can also add a lead by hand from a phone call.
- Pipeline stages: New, Contacted, Site visit scheduled, Estimating, Proposal sent, Won, Lost (with a reason).
- Site visits: booked from the lead onto the owner's calendar, with the address and a map link. The homeowner gets a confirmation and a reminder.
- Follow-ups: automatic reminders to staff when a lead sits too long in a stage. Proposals unanswered after a set number of days send the homeowner a polite nudge (the count lives in settings).
- Customers and properties: one customer can have several properties and several jobs. History follows the customer.
- Lead source is tracked on every lead (referral, Google, Facebook, yard sign, repeat customer) so the owner knows what brings work in.
- Winning a lead creates one job, carries forward the customer, property, photos and any accepted estimate, creates authorized memberships and links the originating lead in one transaction. A unique conversion key makes retries safe. An accepted proposal remains available as an immutable record.

**Phase acceptance.** intake appears with its owner and next action, reminders fire, and two attempts to convert the same eligible lead produce one job with its property, photos and memberships. Phase 3 extends conversion to carry the exact accepted proposal.

## Phase 2B · Public website

The company's public website, built into the same app so the estimate form and the portfolio are live, not copied. Added 7 December 2026.

**Design direction (Chris, 10 Dec 2026):** not a basic template site. Osborn's website is a serious, custom-designed site built to Chris's own design ideas; every design choice is made with Chris when this phase starts, before any build. The pages and rules below still say what it must do, not how it looks.

- Pages: Home; Services (an index and one page per trade offered); Our work (gallery and project pages); About; Request an estimate (the Phase 2 intake form, native on the site); Contact; Privacy policy and Terms.
- Everything company-specific comes from the installation: name, phone, address, registration identifiers marked for the website, trades and brand colors from company settings. Headlines, service descriptions, About copy and showcase projects are edited by owner or office in a Website area of the office app. Nothing about a company is hard-coded, so each installation gets its own site from the same code.
- Osborn Renovations design input (Chris, 10 Dec 2026): John Osborn's employees call him "Osborn grey", so the Osborn site's palette is built around greys. It is set through Osborn's brand colors in company settings, never in code.
- Showcase projects: owner or office can add past projects (title, town, trade, before/after photos, description) after recording the homeowner's consent. They live in `portfolio_items`, introduced here; Phase 12 later publishes closed-out jobs into the same table.
- Search and speed: server-rendered pages, per-page title and description, sitemap, robots file and LocalBusiness/GeneralContractor structured data from company settings. Published images are resized into several widths with EXIF removed and served from a public bucket that holds only consented, published images.
- Honesty: no invented testimonials, reviews, awards, years in business or project counts. Reviews appear only when Phase 12 links real ones. A section with no real content is hidden.
- Launch gate: the site is not pointed at the public domain until the company has supplied a hero photo, the copy is approved, and the minimum number of real showcase projects Chris sets is published.

**Phase acceptance.** every page renders server-side on iPhone Safari and desktop; the estimate form creates a lead with its owner and next action; a showcase project cannot publish without recorded consent; a change to company details appears on the site without a deploy.

## Phase 3 · Estimating and proposals

Estimates are built from the contractor's own costs, so the numbers are theirs and get faster to produce with every job.

**Built in two signed-off parts (Chris, 14 Dec 2026):** 3A, the office side (cost library, assemblies, templates, the phone-first estimate builder and frozen versions; spec `docs/superpowers/specs/2026-12-14-phase-3a-estimating-design.md`), then 3B (sending, the homeowner's proposal page and PDF, expiry, acceptance, and Win carrying the accepted proposal).

**Status (15 Dec 2026):** 3A **accepted** (Chris, 15 Dec 2026, after his phone check on the Vercel preview; migrations 0035 and 0036; Cost library, estimate builder, Estimate cards on the lead and job panels; handoff `docs/superpowers/handoffs/2026-12-14-phase-3a-handoff.md`). 3B **accepted** (Chris, 17 Dec 2026, after his phone check on the Vercel preview; built 16 Dec 2026): design approved (spec `docs/superpowers/specs/2026-12-15-phase-3b-proposals-design.md`), mockups locked (`docs/design/2026-12-15-phase-3b-mockups/`), plan `docs/superpowers/plans/2026-12-15-phase-3b-proposals.md`; migrations 0038–0041; Send to homeowner, the proposal page and PDF, accept, decline, ask a question, the Proposal card, Win with the accepted proposal or agreed in person, Settings · Leads proposal defaults; handoff `docs/superpowers/handoffs/2026-12-16-phase-3b-handoff.md`. Acceptance check (Chris's phone, Vercel preview): the office builds a three-option kitchen estimate from assemblies and sends it; the homeowner opens the link, signs in by email link and chooses an option; the office sees it opened and accepted; Win carries that exact proposal and its picks onto the job.

### Cost library (owner and office)

- Items: materials, labor, subcontract, equipment, permit and fee lines. Each has a unit, a unit cost, a markup and a cost code.
- Assemblies: reusable bundles such as "tub-to-shower conversion", "30-square architectural shingle roof" or "LVP per square foot installed". An assembly scales by quantity.
- Trade templates for kitchen, bath, roofing, flooring and additions, built by the owner from their real jobs. No sample prices are shipped.

### Building an estimate

- Phases by area or phase, line items from the library or written by hand.
- Good, better and best options for each section or for the whole job. The homeowner picks one in the portal.
- Allowances for selections the homeowner makes later (tile, fixtures, cabinets), with an allowance amount per item.
- Totals show cost, markup, margin percent and price, visible to owner and office only.
- Identify special-order lines separately for purchasing, proposal disclosure and company-defined payment terms.
- Versioning: every revision is kept. The homeowner always sees the latest sent version.

### Proposal

- A branded PDF and portal view include scope, options, allowances, exclusions, payment schedule, timeline, warranty and the company identifiers chosen for its template.
- Homeowner choices in the portal: pick an option, ask a question, approve and continue to the contract, or decline.
- Proposals expire after a set number of days (from settings) and can be revived.

AI hooks (switched on in Phase 13): draft line items from a description, site photos or a plan PDF. The draft is always reviewed and edited before anything is sent.

**Acceptance record.** Bind the response to the sent version, options, prices, authenticated recipient and timestamp. Reject expired, withdrawn or superseded versions server-side. Preserve historical versions and notify office if an already-open page has gone stale.

**Phase acceptance.** office can build a three-option kitchen estimate from assemblies, send it, and see the homeowner open it and choose an option.

## Phase 4 · Contracts and e-sign

Produce a company-branded agreement from the accepted estimate revision. The installation owner supplies approved terms and signing requirements. Core behavior is the same in every state.

### Contract lifecycle

| Operation | Conditions and result |
| --- | --- |
| Prepare and send | Pin the accepted option, scope, exclusions, materials, quantities, price basis (fixed; later changes come by signed change order), allowances, special orders, payment schedule, approximate dates, parties, known subs, insurance details where selected, and the approved template and attachments. Validate required fields, signer identities and schedule totals. Freeze the exact sent PDF and its digest. |
| Sign | Each authorized signer reviews the frozen revision and attachments, explicitly accepts, and signs in order. Record the signer, timestamp, document digest, IP and user agent. A revised offer invalidates outstanding signature requests and must be signed anew. |
| Execute and deliver | After the last required signature, persist the executed PDF, its digest and linked signature evidence. Deliver a copy through the portal and email. Track delivery, failure and resend against the same executed file. |
| Release billing | Only an executed, active agreement can open an eligible deposit or milestone for collection. Recheck server-side at link creation. Preserve completed agreements and use signed change orders for subsequent scope or price changes. |
| Withdraw or cancel | Record who requested or authorized cancellation, date, reason and any commercial settlement. Withdraw outstanding invitations and stop future automated billing. Route any refund to the owner. |

### E-sign

- Homeowner reviews the contract in the portal, initials key sections, and signs by typing or drawing. The contractor countersigns.
- Each signature records the signer, IP address, user agent, timestamp and a SHA-256 hash of the exact PDF signed.
- Lock the executed PDF in private storage, email the homeowner a completed copy immediately and retain it in the portal.

**Phase acceptance.** a draft missing a required commercial field cannot be sent; a superseded revision cannot be signed; a partially signed agreement cannot release a payment link; both parties receive access to the same executed document and delivery retries preserve its digest.

## Phase 5 · Payments and QuickBooks Online

The app owns jobs, estimates and invoices. Stripe collects the money and QuickBooks keeps the books, and nothing is typed twice.

### Payment schedule (per job)

- An agreed deposit, then milestone invoices tied to a date or job event, such as a passed rough-in inspection or installed cabinets. Optional progress billing by percent complete. Validate the schedule against agreed pricing and retainage.
- When a milestone is marked done, its invoice is created and sent to the homeowner automatically, or held for office review (a setting).
- Change-order invoices come from Phase 9. Retainage is optional per job.

### Stripe

- Homeowners pay by card or ACH bank debit through Stripe Checkout or the Payment Element in the portal. Card fees can be shown to the homeowner as a choice between card and the cheaper ACH. Whether to pass on a card surcharge is a business decision to make with the client, within card-network and state rules.
- Payments are recorded only from verified webhooks (payment_intent.succeeded, charge.refunded, ACH processing and payment_failed), never from the browser redirect. The webhook uses the app's own exact address, with no redirect.
- Webhook handling is idempotent by Stripe event id.
- Offline payments (check, cash) are recorded by office with a reference number and an attachment.
- Refunds are issued from the app by the owner only, logged and synced.

### Quick jobs (John Osborn's request, Chris 14 Dec 2026)

- A kind of job for small calls (a leaking sink): no estimate, proposal or contract. One short form on a phone: customer, address, what's wrong, who's going, when.
- One flat total typed per quick job, no stored or sample prices. The customer pays by card at the time of the job, not billed later: a Stripe pay link or QR code the customer opens on their own phone (card or Apple Pay). A browser app cannot use Stripe Tap to Pay; a Stripe smart reader can be added later if the company wants one.
- Otherwise a normal job: map, photos, crew notes, and later the time clock and job costing.

**Status (29 Dec 2026):** built as Phase 5B (spec `docs/superpowers/specs/2026-12-29-phase-5b-quick-jobs-design.md`, migrations 0053 and 0054, handoff `docs/superpowers/handoffs/2026-12-29-phase-5b-handoff.md`). Tests green (Chris, 30 Dec 2026). Not signed off: the two-phone card test with John is left.

### QuickBooks Online sync

- Connected by the owner with OAuth 2.0; refresh tokens are encrypted and refreshed before they expire.
- App to QBO: customers, jobs (as sub-customers or projects), invoices, payments (deposited to the right account, Stripe fees recorded as expense), vendors (subs and suppliers), bills from POs and receipts (Phase 10).
- QBO to app: payment status on invoices paid outside the app, vendor list, chart of accounts, items and classes for mapping.
- Every synced record keeps the QBO id and sync token. Conflicts are flagged for office, never overwritten silently.
- Failed syncs retry with backoff and show on a sync status page; nothing fails quietly.
- Onboarding task: because the client is on paper, their QBO company file, chart of accounts and item or class setup are set up with them before sync is turned on. This is paid onboarding work.

**Accounting recovery.** Write the local business event and outbound operation together. Serialize work per invoice/payment, persist the request identity before sending, and reuse the supported provider operation identity. If QBO accepts a create and the response is lost, find and verify the original by its durable reference before retrying. An ambiguous result enters reconciliation for office. Never blindly create a second invoice. The daily reconciliation view compares gross, refunds, fees, net payouts, unlinked entries and aging failures. Processing ACH stays separate from collected funds; failures, returns and disputes append reversals as applicable. A bank-feed match or a QBO notification about an app-originated payment must resolve to the same posting.

**Acceptance evidence.** Replay a webhook, process an older event after a newer event, interrupt QBO after external creation, and post an external check. Each leaves one invoice, one payment per actual receipt, the correct balance, and a trace back to source. Show who can resolve a conflict and record the resolution.

**Phase acceptance.** a homeowner pays a deposit by ACH in the portal; the payment appears on the job when the webhook confirms it; and the matching invoice and payment show up in QuickBooks with the Stripe fee booked.

## Phase 6 · Homeowner portal

The homeowner opens one link and always knows three things: what's happening, what they owe, and what needs their decision.

- Home screen: job status, the next milestone and date, money paid and due, and a "Needs you" list (sign, approve, pick a selection, pay).
- Documents: proposals, the signed contract, change orders, invoices, receipts, permits, warranty documents, all as PDFs.
- Schedule: the homeowner-facing schedule, meaning phases and visit days, not crew assignments. It updates when office changes the job calendar.
- Photos: progress photos the crew marks as shareable. Internal photos stay internal.
- Approvals: proposal options, change orders and selections, each signed with the same e-sign record as the contract.
- Payments: pay any open invoice by card or ACH and see full payment history.
- Messages: one thread per job with the office, with email alerts (no texts for now). Messages are kept on the job record. Built on the shared messaging system below.
- Weekly update: a summary of the week's progress with photos, drafted by AI from the daily logs and approved by office before sending (Phase 13).
- Warranty requests after closeout (Phase 12).
- Works fully on an iPhone in Safari, can be added to the home screen, and needs no password (magic link with a long-lived session).

### Messaging (every role)

**Status (1 Jan 2027):** Phase 6A is built (migrations 0055–0059) and signed off by Chris on 1 Jan 2027; handoff `docs/superpowers/handoffs/2027-01-01-phase-6a-handoff.md`. Mockups `docs/design/2027-01-01-phase-6a-mockups/`; plan `docs/superpowers/plans/2027-01-01-phase-6a-messaging.md`. Design: `docs/superpowers/specs/2027-01-01-phase-6a-messaging-design.md`.

A simple in-app chat so anyone on a job can reach the office or the owner without texts or personal phone numbers. Modelled on the messaging in Auntie's Tykes, which works well in daily use (reference only; no code is copied).

- **Office inbox.** Messages "to the office" land in one shared inbox that owner and office both see; any of them can answer, and each reply shows who sent it. The owner can also be messaged directly; that message lands in the office inbox too, so owner and office both see it (Chris, 30 Dec 2026).
- **Threads, by audience:**
  - Job team thread: office, crew lead and crew on that job.
  - Sub thread: one per sub company per job, between that sub and the office, so trades never read each other's messages or pricing.
  - Homeowner thread: one per job, homeowner and office (the portal thread above).
  - Direct thread: each crew person and the office, not tied to a job (time off, pay questions, general). Trade partners and homeowners write about a job (design approved 1 Jan 2027).
  - Private channels: created by the owner, visible only to the members the owner invites, whatever their role or job (for example an owner-only channel for notes, plans and drafts, or a small leadership channel). Membership in the wider team or a job never grants access.
  Homeowners never see team or sub threads. Membership follows job membership: removing someone from a job removes them from its threads.
- **Messages:** text plus photos and PDFs through the file storage, readable only by that thread's audience. A sender can edit or unsend a message for 1 minute after sending; after that it is part of the record and cannot be changed or deleted. Edits and unsends are audited.
- **Live and unread:** new messages appear without refreshing; "new" markers are per account, so reading on a phone clears them on the laptop. Every new message raises an in-app notification; if it is still unread after 10 minutes, an email alert goes out according to each person's notification preferences (email only for now, no texts: Chris, 30 Dec 2026).
- **Phone first:** works in Safari on iPhone for every role; the field app (Phase 8) adds sending while offline and voice notes into a thread.

**Phase acceptance.** a homeowner can follow the emailed link, review the sent proposal, sign the contract, pay an eligible deposit, read the receipt and message office on an iPhone. A crew member, a crew lead and a sub can each message the office from an iPhone, the office answers from the shared inbox, and none of them can read a thread outside their audience. Add selection and change-order acceptance in Phase 9 and warranty intake in Phase 12.

## Phase 7 · Jobs, scheduling, crews and subs

The owner sees every job and every crew on one board, and can see at a glance who is where tomorrow.

### Jobs

- Status: Pre-construction, Scheduled, In progress, On hold, Punch list, Complete, Warranty.
- Each job has phases (demo, rough-in, inspection, finishes) with tasks under them, made from a trade template or built by hand.
- Each job has its people (crew lead, crew, subs, homeowner), address, gate or lockbox notes, and its documents.
- Work details and crew notes exist from 13 Dec 2026 (spec `docs/superpowers/specs/2026-12-13-job-work-details-design.md`, migration 0033): owner or office write both; work details are read by everyone on the job, crew notes by crew and trade partners only, never the homeowner. Gate and lockbox notes go in crew notes until Phase 7 says otherwise.

### Scheduling

- A company calendar by day, week and month, plus a crew board with one row per crew and per sub and jobs as blocks. Drag to move.
- Dependencies between phases ("tile after the shower pan inspection"). Moving one phase shows what slides with it.
- Flag crew and sub double-bookings and violated dependencies. Reserve inspection-result enforcement for Phase 11. Support tap-to-move and keyboard scheduling alongside drag-and-drop.
- Weather: a rain or wind warning on outdoor phases (roofing, siding, decks) for the next few days. The weather source is chosen at build time.
- Rescheduling notifies only the affected crew, subs and homeowner.

### Crews

- Crews are named groups with a lead. A worker can move between crews.
- "Today" view for every crew member: job address with a map link, tasks, notes, contact.

### Subs

- A sub directory: company, trade, contacts, rates, COI and W-9 status (Phase 11), performance notes.
- Each company's main contact, phone, email, address and private office notes exist from 14 Dec 2026 (spec `docs/superpowers/specs/2026-12-14-trade-partner-details-design.md`, migration 0034); office notes are owner and office only. Rates, COI, W-9 and a multi-person contacts list are still to come.
- Subs are invited per job and see only their scope, dates and documents.
- Subs confirm or decline dates in the app; office is notified either way.

**Phase acceptance.** office can schedule three concurrent jobs across two crews and a plumbing sub, see a double-booking flagged, and each person sees only their own day.

## Phase 8 · Field app

The crew side has to be faster than paper, or the crew will go back to paper. Every screen is built for a gloved thumb, bright sun and a bad signal.

### Design rules for the field

- Big tap targets (at least 48 px), high contrast, one main action per screen.
- Photo-first and voice-first; typing is the last resort.
- Persist pending logs, photos and punches on the originating device. Show waiting, uploading, failed and received states. If storage or microphone access fails, show it before reporting the item saved.

### Time clock

- Clock in and out per job, with the job picked from today's list. GPS location is recorded at each punch.
- Breaks, crew lead clock-in for the whole crew, and edits by office with a logged reason.
- Hours roll up to job costing (Phase 10) at each worker's labor rate.

### Daily logs (one per job per day, by the crew lead)

- Who was on site, work done, delays and reasons, deliveries, visitors and inspectors, safety notes.
- Hold to record an audio note, save it durably and attach it to the daily log. The crew lead can also enter text. Phase 13 adds transcription and review through the approved speech route.
- Photos attach to the log and to the phase. Each is marked internal or shareable with the homeowner.

### Tasks and punch list

- Check off phase tasks with an optional photo.
- Punch list items with a photo, location in the house, an assignee and a done photo.

### Materials on site


- Capture a delivery exception with supplier reference, quantities and photos. Phase 10 adds matching to a real PO and updates its delivery balance.

**Offline reconciliation.** Assign a client UUID and capture time at creation. Persist bytes, metadata and queue state locally before showing “saved on device.” Upload under the authenticated user, recheck current assignment, validate checksum and acknowledge the committed record. Resume unfinished uploads on foreground or reconnect. On denied access, hold the failed item privately for authorized resolution. Record original punch time, timezone and server receipt separately. Ask office to resolve overlapping punches. Surface device storage exhaustion and denied GPS explicitly. Prevent queued records from appearing under a different login.

**Phase acceptance.** on a physical iPhone in Safari and the installed PWA, clock in offline, record voice, attach six photos, interrupt an upload, close and reopen, reconnect and finish. Verify original punch time, one entry per worker, one log, six intact photos and the original playable recording. The pending count clears only on acknowledged persistence.

## Phase 9 · Change orders, selections and allowances

Signed scope and price revisions protect the approved job baseline. Every change carries a visible status and links to its originating issue or selection.

### Change orders

- Anyone on the job can start one (a crew lead flags hidden rot behind a wall, with photos). Only owner or office can price and send it.
- A change order holds a description, photos, line items from the cost library, the price change, the schedule change in days, and the payment terms.
- The homeowner approves and signs in the portal, or declines with a comment. An unsigned change order cannot be worked, invoiced or added to the contract total.
- Commit signed approval, current contract value, schedule delta, budget delta, billing milestone and any invoice due as one local transaction with a unique approval key. Accounting delivery follows through a durable outbox. Phase 9 owns the approved cost-code deltas consumed by the full Phase 10 report.
- A change-order log per job shows original price, approved changes, pending changes and the current price.

### Selections

- Office sets up selection items per job (floor tile, vanity, faucet, shingle color) with a due date, an allowance amount and two to five options with photos, links and prices.
- The homeowner picks in the portal. The due date is tied to the schedule, so a late pick shows the phase it holds up.
- Locked selections feed the purchase order in Phase 10.

### Allowances

- Each allowance tracks budgeted versus selected cost.
- A pick over the allowance creates a change order for the difference automatically. A pick under it can create a credit, per the contract terms.

**Approval evidence.** The customer approves the exact sent version. A double tap, stale browser tab or repeated worker delivery creates one approval, one signed delta and at most one invoice for that charge. A declined selection overage never authorizes purchasing above the allowance.

**Phase acceptance.** a crew-flagged issue becomes a priced, signed change order that updates the contract total and creates its invoice; and an over-allowance tile pick creates its change order on its own.

## Phase 10 · Job costing, POs and receipts

The owner sees, per job and per cost code, what was estimated, what is committed and what has been spent, while there is still time to act on it.

Budget: created from the signed contract's estimate, by cost code. Approved change orders adjust it.

### Committed costs

- Purchase orders to suppliers, built from estimate lines or locked selections: items, quantities, prices, delivery date and address. Emailed to the supplier as a PDF.
- Sub agreements per job: scope, price, payment terms.

### Actual costs

- Labor from the time clock at each worker's rate.
- Supplier bills and sub invoices, matched to their PO or agreement, with differences flagged.
- Receipts photographed in the field (a Home Depot run) and assigned to a job and cost code.
- Bills and receipts sync to QuickBooks as bills or expenses against the job (Phase 5).

### Reports

- Per job: estimate, committed, actual, remaining and projected margin by cost code, with overruns highlighted.
- Company: open jobs ranked by margin, work in progress, money owed to the company and money it owes.

AI hooks (switched on in Phase 13): read a receipt or supplier invoice photo into vendor, date, line items, tax and total, and suggest the job and cost code for review.

### Cost calculations and acceptance ledger

Maintain original estimate, approved budget changes, revised budget, actual incurred, open commitment and forecast cost-to-complete for each code. Lock the effective labor rate against the worked time. Keep internal rates outside crew-visible records. Require office to reconcile supplier credits, partial bills, returns and unbilled quantities against their source lines.

| Event on one cost code | Actual incurred | Open commitment | What changes |
| --- | ---: | ---: | --- |
| Issue a $10,000 PO | $0 | $10,000 | Every ordered dollar remains committed |
| Match an approved $4,000 bill | $4,000 | $6,000 | Move the matched cost into actuals |
| Pay the $4,000 bill | $4,000 | $6,000 | Accounts payable and cash change |
| Attach a receipt for that same bill | $4,000 | $6,000 | The receipt becomes evidence on the existing cost |

These figures are regression expectations only. Revised budget equals original cost budget plus approved cost deltas. Forecast final cost equals actual incurred plus open commitments plus estimated **uncommitted** cost to finish. Projected gross margin equals current signed contract revenue less forecast final cost. Divide by current signed revenue for margin percentage and show “unavailable” when the denominator is zero. Record the forecast’s author and date. Keep tax, retainage, credits and rounding treatment explicit in the accountant-approved mapping.

**Phase acceptance.** a job's report shows estimate versus actual from real time punches, a PO-matched supplier bill and a field receipt, and the same costs appear in QuickBooks against the job.

## Phase 11 · Permits, inspections, lien waivers, sub compliance and insurance claims

This section covers the paperwork that stops jobs or costs money when it's missed. It's tracked per job, with deadlines that send reminders.

### Permits and inspections

- A jurisdiction directory: each borough or township the client works in, its permit office or third-party code agency, contacts, submission method and fee notes. The client fills this in from their own experience; nothing is pre-loaded.
- Permits per job: type, number, jurisdiction, applied, issued and expires dates, fee, and the permit document.
- Inspections per permit: type (footing, framing, rough electrical, plumbing, insulation, final), the requested date, result, inspector notes and photos.
- Phases can be blocked until an inspection passes (Phase 7). A failed inspection creates punch items.

### Lien waivers

- A waiver is requested from a sub or supplier with each payment to them: conditional before payment, unconditional after.
- Subs sign waivers in the app with the same e-sign record. Office can upload a supplier's own form.
- A payment to a sub can be held until its waiver is in (a setting).
- The company supplies its approved waiver forms and configures its collection policy. Keep the signed version and its payment reference.

### Sub compliance

- Each sub maintains its insurance certificate and expiry, W-9, and applicable registration or trade licenses. Only authorized office/owner staff and the submitting sub can access sensitive paperwork.
- Alerts go out 30 days before a COI expires. A sub with an expired COI cannot be scheduled without an owner override with a logged reason.
- At year end, a list of subs paid is exported to support 1099 filing in QuickBooks.

### Roofing insurance claims

- For a storm-damage job: carrier, claim number, adjuster contact, date of loss, adjuster meeting date, scope approved, supplements requested and approved, the deductible, and insurance and homeowner payments tracked separately.
- Claim documents and photos are kept with the job. The estimate can be built to the insurer's approved scope, with supplements as change orders.

**Phase acceptance.** a job cannot start framing before its footing inspection passes; a sub with an expired COI is flagged and blocked from scheduling; and a sub payment shows its signed waiver.

## Phase 12 · Closeout, warranty and reviews

A finished job should end with the final payment in, the homeowner holding their documents, and a review or referral requested.

### Closeout checklist (per job; none of these can be skipped without an owner override)

- Punch list complete, with done photos.
- Final inspection passed and permits closed.
- Final walkthrough signed by the homeowner in the portal.
- Final invoice paid.
- All sub lien waivers in.
- Closeout package sent: warranty terms, product warranties and manuals, paint colors and finish selections, before and after photos.

### Warranty

- The warranty period starts on the closeout date, with its length set in company settings.
- The homeowner submits a warranty request from the portal with photos. Office triages it: covered, not covered, or needs a visit.
- A warranty visit is scheduled like any job task. Callbacks are tracked per job and per trade, so repeat problems show up.

### Reviews and referrals

- A set number of days after closeout (a setting), the homeowner gets a thank-you with a link to the client's Google review page.
- A referral link credits new leads to the referring customer (lead source in Phase 2).
- Shareable before and after photos are collected into a portfolio the owner can publish on their website, with the homeowner's consent recorded first.

**Phase acceptance.** incomplete closeout blocks completion unless an authorized owner records a permitted exception; the homeowner receives the closeout package and a warranty request returns as a scheduled visit.

## Phase 13 · AI layer

AI drafts and people approve. Nothing the AI produces reaches a homeowner, moves money or changes a contract without a person tapping approve.

### Features

| Feature | Who uses it | Input | Output, always reviewed |
| --- | --- | --- | --- |
| Estimate drafting | Owner, office | Description, site photos, plan PDF | Draft line items from the client's own cost library and assemblies, with quantities and assumptions listed |
| Weekly homeowner update | Office | The week's daily logs and shareable photos | A plain-language summary for the portal and email |
| Receipt and bill capture | Crew, office | Photo or PDF | Vendor, date, lines, tax, total, suggested job and cost code |
| Sub bid import | Office | Emailed or uploaded bid PDF | Scope, inclusions, exclusions, price, compared with the estimate line |
| Voice daily logs | Crew lead | Voice note | Transcript sorted into the log's fields |
| Homeowner Q&A | Homeowner | A question in the portal | An answer from their own job's data only (schedule, next step, balance); anything else goes to the office |
| Design preview | Owner, office, at the sales visit | A photo of the current room or exterior plus the chosen finishes | A rendered "after" image, labeled as a concept, never as a promise |
| Office assistant | Owner, office | Typed or spoken requests ("what's left on the Miller kitchen?", "draft a change order for the extra outlet") | Answers and drafts through named tools; actions need a confirm tap |

### Assistant design (patterned on Auntie's Tykes' Ro, reference only)

- A fixed list of named tools, each scoped and validated like the form it stands in for. Tool arguments are model output and are treated as untrusted input.
- Tools are tiered as read, draft, low, send and money. A tool that sends or moves money has no write path of its own: it only proposes, and a separate confirm route carries out what the person approved.
- If a lookup finds nothing, the tool says so plainly. It never gives the model a gap to fill in.
- Log the user, tool, risk tier, actual model, related record IDs, allowed argument summary and outcome. Redact secrets, sensitive documents and unrestricted payloads from audit and telemetry.
- Limits from configuration: sends per hour, recipients per action, and a master on/off switch.
- Speech in and out uses the Auntie's Tykes setup (see AI model configuration under Architecture): MediaRecorder upload, Safari audio priming, and sentence-split playback. A voice is picked with the client.
- The assistant's name and personality are to be decided with the client.

### First tool tasks: the cost library (Chris, 15 Dec 2026)

The whole cost library is one of the first jobs the assistant gets tools for when it is set up: cost codes (with what goes in each), items (including labor priced from a crew rate), assemblies and estimate templates. It covers everything the Cost library screen does today (Phase 3A, migrations 0035 and 0036):

- Read and search the library, and answer questions about it ("what's my markup on tile?", "which items use the Electrical code?").
- Draft additions and changes: new codes, items and assemblies, price updates, archive and restore, and a template's name or trade.
- Every write goes through the same database functions as the screen (`save_cost_code`, `save_cost_item`, `save_assembly`, the archive functions, `save_estimate_template`), with the same checks and owner/office-only rule. The assistant has no write path of its own.
- Changes are proposed as a list the owner or office approves with a confirm tap, under the tiers above. A batch (for example "raise all drywall prices 8%") is shown line by line before it is saved.
- The library holds the client's own prices, never sample or invented ones: anything the assistant can't find in the library or in what the person said, it asks for rather than fills in.

### Design preview with Grok Imagine Image 2.0

- The model is set in AI_MODEL_IMAGE so it can be swapped without code changes.
- Every render is saved with the source photo, the prompt and the chosen finishes, and shown in a before and after slider.
- Previews carry a "Concept rendering, not exact" mark and are not part of the contract.
- Cost is capped per job and per month, both set in settings.

### Cost and quality controls

- Prompt caching on the long, stable parts of each prompt (the cost library and company rules).
- Langfuse traces every call with tokens, cost, latency and the feature name, so cost per job and per feature can be reported.
- Structured outputs are validated with Zod. Invalid output is retried once, then the person sees the error.

**Human approval.** Office reviews a proposed homeowner Q&A answer before release; the homeowner sees a pending question meanwhile. Restrict retrieval to released fields and documents from that job. Confirmation binds actor, operation, arguments, amount, target, expiry and draft version. Reauthorize at execution and consume confirmation once. Deny or re-request approval if anything changed. Preserve the locked routing, caps and sole listed TTS fallback. A missing route, disabled feature or exhausted budget returns a visible state.

**Phase acceptance.** each feature runs on real job data, every output waits for approval, and the audit log and Langfuse show every call.

## Data model

Core records use UUID keys, creation timestamps and creator identity (including a service actor where appropriate). Mutable records also carry update time. Store money in integer cents and quantities/rates with explicit decimal precision. Store instants in UTC, calendar-only dates as dates, and render in the installation’s IANA timezone.

This is a fresh repo with its own new schema. Before any SQL is written, the schema is laid out table by table and approved. Renovation OS and Auntie's Tykes are used for reference only, and no code is copied from either.

| Area | Tables |
| --- | --- |
| Foundation | profiles, company_settings, sub_companies (with contact details, 0034), sub_company_notes, job_members, audit_log, notifications, notification_prefs, files |
| CRM | customers, properties, leads, lead_activities, site_visits, lead_sources |
| Estimating | cost_items, cost_codes, assemblies, assembly_items, estimate_templates, estimates, estimate_versions, estimate_sections, estimate_options, estimate_lines |
| Contracts | contracts, contract_revisions, contract_payment_items, contract_template_versions, signing_requests, signatures, document_deliveries |
| Money | company_payment_settings, invoices (one per contract_payment_items row, or a quick job's total with no contract, 0053), quick_payment_checks (0054), payments, payment_reversals, refunds, stripe_events, qbo_connections, qbo_sync_map, qbo_sync_log |
| Jobs | jobs (with work_details, 0033), job_crew_notes, quick_jobs (0053), job_phases, job_tasks, phase_dependencies, crews, crew_members, schedule_entries |
| Field | time_entries, daily_logs, daily_log_entries, photos, punch_items, voice_notes, offline_sync_queue |
| Changes | change_orders, change_order_lines, selections, selection_options, allowances |
| Costing | budgets, budget_lines, vendors, purchase_orders, po_lines, sub_agreements, bills, bill_lines, receipts |
| Compliance | jurisdictions, permits, inspections, lien_waivers, sub_compliance_docs, insurance_claims, claim_supplements |
| Closeout | closeout_checklists, warranty_requests, review_requests, referrals, portfolio_items |
| Messaging | conversations, conversation_members (private channels only), messages, message_files, conversation_reads, message_alerts |
| AI | ai_audit_log, ai_drafts, ai_previews, ai_usage |

### Additional relationships required by the workflows

| Relationship | Persistence and integrity |
| --- | --- |
| Person → invitation → proposal | Recipient-bound invitation, expiration, revocation, proposal grant, exact estimate version, immutable acceptance and selected options |
| Lead → job → membership | Unique converted lead, property and customer FKs, unique active user/job membership, atomic conversion |
| Sub → scope → file | Dedicated trade assignments, bid revisions, sub submissions, audience-qualified file links and consent records |
| Event → external write | Durable webhook inbox and outbound operations, unique operation keys, attempts, leases, replay state and reconciliation decisions |
| Receipt/bill → PO line | Line-level matching allocations, credits, immutable source IDs and one actual cost allocation per incurred amount |
| Signer → document | Immutable artifact key and digest per version, signer evidence, execution status and delivery attempts |
| Time and audit | Effective-dated labor rates, punch correction history, client operation IDs, system actors and redacted audit fields |

The on-device queue is local durable storage. The server records acknowledgments and deduplication identifiers. Review foreign keys, uniqueness, restrictive deletes, indices, policy coverage, decimal precision and concurrency transactions table by table before approving the first SQL migration.

Key rules in the schema:

- Sent estimate versions, contract versions, signed artifacts and signature evidence are append-only. Separate mutable workflow status from frozen content.
- Scope external IDs by provider, environment, account or realm and entity type. Also enforce one business operation per source event, milestone, signed change or matched cost.
- Job membership is the first job-level check. Add resource audience, trade scope, recipient grants, role and column access where required. Apply the same decisions to downloads, exports, notifications and AI retrieval.

## Security, testing, observability and deployment

Acceptance evidence must support a buyer’s code review, independent security review and payment audit.

### Security

- RLS on every table, with tests that try to read and write across roles and jobs and expect to be refused.
- The Supabase service-role key is used only in server code and never shipped to the browser.
- Zod validation on every route, loader input and action. Uploads are checked for type and size, and photos have EXIF location stripped from homeowner-shared copies.
- Stripe and QBO webhooks are verified by signature. QBO tokens are encrypted at rest.
- Rate limits on auth, public forms, AI routes and payment routes.
- No card or bank numbers ever touch the app; Stripe holds them.
- Signed documents are hashed and locked, and the audit log is append-only.

### Code standards

- TypeScript strict. No @ts-ignore, as any, eslint-disable or ignoreBuildErrors.
- No mock data and no placeholders, and every file is complete.
- Built in the named sections above, with a stop and sign-off after each.

### Testing

- Vitest covers money rounding, markup versus margin, payment schedule totals, allowances, phase dependencies, cost matching, authorization and sync mapping.
- Run Playwright WebKit with iPhone viewport and desktop Chrome. Separately validate the affected workflow on physical iPhone Safari and the installed PWA, including auth redirects, signature input, file selection, offline recovery and microphone permission where relevant.
- The released product uses live provider accounts. Exercise integration failures in provider-supported isolated test environments with the real integration code. Never run destructive regression suites on a client’s live books or cards. Record authorized live verification separately.
- Every section passes typecheck, lint, test and build before sign-off. Chris runs validation and does all commits and pushes himself.

### Observability

- Langfuse on every OpenRouter call. Sentry for app errors. Vercel logs.
- Admin pages showing QBO sync status, failed webhooks and AI usage and cost.

### Deployment

- Vercel production on the client's domain, at the app's own address (`app.` for Osborn, whose `www.` is the public website). Preview deployments use a separate Supabase project.
- A new, dedicated Supabase project for this client, never shared with another product.
- Database migrations are numbered SQL files in the repo, applied in order.
- Backups (no point-in-time recovery; its monthly cost is out of budget, Chris 8 Dec 2026). Keep Supabase's daily backups, and add a scheduled off-site backup every 6 hours, so at most about 6 hours of data can be lost:
  - A GitHub Actions cron job runs `pg_dump` (client major version matching the database) through the Supabase session pooler, and copies the private storage bucket objects through Supabase Storage's S3-compatible API. Both go to storage outside Supabase (Cloudflare R2 or S3) under a retention rule.
  - Dumps and copied files are encrypted before upload; the decryption key is kept outside GitHub and outside the backup bucket.
  - The job prints no data, row counts or object names, uploads no GitHub artifacts, and reads every credential from repository secrets (job logs are public while the repository is public; Chris plans to make it private).
  - A failed run alerts Chris. Cron start times can be delayed and GitHub can pause scheduled workflows (public repositories after 60 days without activity), so the job records each successful run (time, file sizes, hashes) and a missing run is treated as a failure. In a private repository the job's run time counts against the account's monthly GitHub Actions minutes; check the measured run time against that allowance at setup.
  - Set up before production holds real data. Prove it: restore the latest dump and storage copy into an isolated recovery environment, verify hashes, and record recovery time and data cutoff. Repeat the restore drill at each release.

## Repository map and commissioning

Target paths below name the responsibilities for the fresh repository. Confirm the actual package manager, versions and paths from the repository at phase start.

| Target path | Responsibility |
| --- | --- |
| `CONTRACTOR-OS-BLUEPRINT.md` | Canonical scope, roadmap, gates and approved decisions |
| `CLAUDE.md` | Repository instructions: commands, standing rules and where things live |
| `app/routes.ts` | Route configuration |
| `app/routes/site/` | Public website (Phase 2B) |
| `app/routes/office/`, `app/routes/field/`, `app/routes/portal/`, `app/routes/sub/` | Role-specific screens backed by production data |
| `app/routes/api.*` | Resource routes: authenticated integrations, callbacks, webhooks, uploads, authorized cron handlers and confirmation routes |
| `app/lib/auth/`, `app/lib/domain/`, `app/lib/integrations/` | Authorization, business transactions and provider-specific boundaries (`*.server.ts` where they hold secrets) |
| `app/lib/ai/config.server.ts`, `app/lib/ai/openrouter.server.ts` | Validated route configuration and the sole AI transport |
| `app/lib/offline/`, `public/` | Durable device queue, manifest, install assets and service worker delivery |
| `app/styles/` | Design tokens and self-hosted fonts for the visual system |
| `scripts/` | Private operational scripts (such as first-owner bootstrap) that read secrets from the environment only |
| `docs/superpowers/specs/`, `docs/superpowers/plans/` | Approved designs and implementation plans per phase |
| `supabase/migrations/` | Numbered, reviewed SQL migrations, policies, constraints and transaction functions |
| `tests/unit/`, `tests/integration/`, `tests/e2e/` | Domain invariants, real database/provider boundaries and end-to-end workflows |

**Configuration.** Validate environment at startup for each enabled integration. Supply the public origin, Supabase URL and publishable key to the browser. Keep elevated Supabase credentials, webhook secrets, Stripe secret, QBO client credentials and token encryption key, OpenRouter credential, approved notification credentials, tracing keys and cron secret server-only. Scope credentials per deployment. Configure the exact AI identifiers in the model table. Approve the email and weather provider before wiring their features. Document key rotation and owner reconnect for expired or revoked credentials.

**Commission one company.** Provision its domain, Vercel project, Supabase production project and separate preview data. Apply the reviewed migrations. Bootstrap the first owner through a private authenticated process, then use role-limited invitations. Load actual company terms, trade assemblies and rates. Connect the company’s own Stripe and QBO accounts, map items, accounts, tax treatment, fees and clearing with its accountant, verify webhook delivery and record a reconciliation. Configure notification senders and consent preferences. Record the first authorized end-to-end live transaction for each enabled money path. Release remains Chris’s decision.

**Scheduled operations.** Protect each cron route with server-held credentials. Process bounded batches with leases, retry limits and visible terminal failures. Schedule reminders in the company timezone, expire invitations, deliver notifications, refresh accounting access, retry/reconcile QBO postings, check insurance expirations and trigger review requests. Use unique keys per recipient, event and channel. Expose last successful run, oldest pending item and a permission-checked replay action. Keep message bodies, site access codes and W-9 documents out of general telemetry.

**Production handoff.** Retain release identifier, migration version, vetted environment inventory, owner access and recovery procedures, backup/restore proof, active integration status and rollback/forward-fix instructions. Confirm a second installation can start from the same tracked source with separate branding, keys, files and accounts. Keep private onboarding records outside the shared codebase.

## Open questions for the client

These need answers before or during the section they affect.

- [ ] Company legal name, DBA, chosen identifiers, insurer and coverage details (Phases 1 and 4).
- [ ] How many staff, crew leads, crew members and regular subs will have logins (Phase 1)
- [x] Domain name (answered 7 Dec 2026 for the first installation). Sender address still open (Phase 1)
- [ ] Which boroughs and townships they work in most, and their permit offices (Phase 11)
- [ ] Who approves this company’s contract, change-order and waiver templates, and who can countersign (Phases 4 and 11)?
- [ ] Their usual deposit and milestone payment structure for each trade (Phase 5)
- [x] Whether to pass card fees to homeowners or absorb them (Phase 5): John covers them (28 Dec 2026)
- [ ] Whether they already have a QuickBooks Online account and an accountant who should have access (Phase 5)
- [ ] Their labor rates, markup and overhead targets, to load the cost library (Phase 3)
- [ ] Warranty length and terms (Phase 12)
- [ ] Google Business Profile review link (Phase 12)
- [ ] How much of their roofing work is insurance claims (sets how deep Phase 11's claims tracking goes)
- [ ] Name for the AI assistant (Phase 13). Voice answered 7 Dec 2026: Erinome
- [ ] Logo files (Phase 1). Brand colors answered 7 Dec 2026: navy and tan

## Build status and standing rules

All core phases start **planned**. A phase changes to **in progress** when Chris starts it and **accepted** only after its evidence and limitations have been reviewed. A later dependency stays assigned to the owning phase. Live product screens use real persisted records, honest empty states and real integrations. No demo mode, seeded sample pricing, fake success paths, placeholder screens or simulated provider responses in the product.

1. Read repository instructions, this blueprint, relevant migrations and actual callers before editing. Confirm the specific phase and its data boundaries. Resolve architecture and schema decisions with Chris before SQL or dependency additions.
2. Implement one phase in full through its normal entry points. Use the repository’s locked toolchain. Authenticate before private data access, validate mutations and enforce authorization in Postgres and storage. Public intake accepts narrowly validated submissions through a dedicated route. A verified provider or authenticated worker supplies the identity for its own endpoint.
3. Read edits back. Run the repository’s actual lint, strict typecheck, targeted regression and full production build commands. Establish scripts for lint, typecheck, unit/integration tests, browser tests and build in Phase 1. Record exact invocations, exit status, device/browser evidence and provider environment. Failures require a root-cause fix.
4. Recheck the phase against this blueprint. Report full changed paths, deletions, commands and results, outstanding issues, unverified behavior and any client decisions. Deliver complete files when handing off code. Stop for Chris. Chris controls Git, release and deployment.
5. Maintain one versioned decision history in this document. Amend the affected workflow, schema, diagram and acceptance gate together. A phase report cannot silently redefine the product.

## Decision history

Newest last. Each entry names what changed and where the blueprint now says it.

| Date | Decision | Approved by | Sections amended |
| --- | --- | --- | --- |
| 7 Dec 2026 | Framework changed from Next.js App Router to React Router v7 framework mode on Vite, on Vercel | Chris | Locked decisions, Architecture and stack, system diagram, Security, Repository map |
| 7 Dec 2026 | Public website added to the build as Phase 2B, inside the same app | Chris | Locked decisions, Build order, dependency diagram, Phase handoffs, Phase 2B |
| 7 Dec 2026 | Visual system set to direction B, custom-builder brochure | Chris | Locked decisions |
| 7 Dec 2026 | Email provider set to Resend | Chris | Locked decisions, Architecture and stack |
| 7 Dec 2026 | First installation's TTS voice set to Erinome | Chris | AI model configuration, Open questions |
| 7 Dec 2026 | Repository license changed from MIT to proprietary, all rights reserved | Chris | License file (this document's License and privacy paragraph already matched) |
| 7 Dec 2026 | Phase 1 design approved: `docs/superpowers/specs/2026-12-07-osborn-platform-and-foundation-design.md` | Chris | Read with Phase 1 |
| 8 Dec 2026 | Office and field visual system changed from direction B's sidebar layout to "Command Center" (dark navy HUD, 3D job map, icon rail, daylight field variant); dark theme allowed; glow allowed as tan accent | Chris | Locked decisions; design spec §4.3, §5.3, §6.5 |
| 8 Dec 2026 | In-app messaging extended from homeowner-only to every role: shared office inbox, job team, sub, homeowner, direct threads and owner-created private channels; 1-minute edit/unsend; email/SMS alert after 10 minutes unread | Chris | Build order, Users and roles, Phase 6, Data model |
| 8 Dec 2026 | Phase 1 role looks: owner and office get the Command Center; crew lead, crew, subs and homeowners get the daylight field screens; the homeowner portal's look is revisited in Phase 6 | Chris | Locked decisions (Visual system); design spec §5.3 |
| 8 Dec 2026 | Five locked mockups replace the Phase 1 role looks: homeowners and subs get dark portals, crew the daylight phone screen, a new sign-in; role areas /office, /portal, /sub, /field; rail adds Plans (Phase 7) and Archive (Phase 12); Osborn eagle wordmark as installation art; Playfair Display headings | Chris | Locked decisions (Visual system); role screens spec 2026-12-08 |
| 8 Dec 2026 | Point-in-time recovery dropped for cost; Supabase daily backups plus an encrypted off-site `pg_dump` and private-storage copy every 6 hours (GitHub Actions cron to R2 or S3) | Chris | Security, testing, observability and deployment |
| 8 Dec 2026 | Company logo uploads capped at 4 MB to fit Vercel's default request limit; a replaced logo's files are kept; larger uploads move to direct-to-storage before field photo screens | Chris | Design spec §6.2 (buckets); third-party review section 3 |
| 9 Dec 2026 | Job address and map pin brought forward from Phase 7 to Phase 1; jobs show as columns on the Command Center map and open a full job panel (overlay over the map) that later phases extend with their own sections | Chris | People, job panel and trade partners spec 2026-12-09 |
| 9 Dec 2026 | Rail: Plans and Archive come off; New projects (Phase 1, holds Plans from Phase 7) and Trade partners (Phase 1) go on; People goes in the account menu | Chris | Same spec §4; locked Visual system |
| 9 Dec 2026 | Map shows every job but Complete; Warranty jobs as short teal columns; map filter All / Active / Upcoming / Warranty, remembered per device | Chris | Same spec §5.1 |
| 9 Dec 2026 | Owner and office can delete a job only while it is Pre-construction and has never had anyone on it; audited | Chris | Same spec §6 |
| 9 Dec 2026 | Crew "Today" job cards use the title bar's navy instead of the mockup's cream; "added to a job" notifications open that job (`?job=`) | Chris | Locked Visual system; spec 2026-12-09 |
| 9 Dec 2026 | Installed app icon comes from the App icon in company settings; with none uploaded the app shows no icon (no initials fallback); the installed app opens at `/`, so every role lands in its own area | Chris | Phase 1 plan Task 12 revision |
| 9 Dec 2026 | Password fields get a show/hide button; the settings sections strip shows its scroll bar on phones from the start (customers' top complaints) | Chris | Requested 9 Dec |
| 10 Dec 2026 | Phone lag: Vercel functions run beside the database's region (testing: Oregon `pdx1`; production: N. Virginia `us-east-1` with `iad1`); one sign-in check per request; a progress line shows while a tap waits on the server | Chris | Phone-speed handoff 10 Dec |
| 10 Dec 2026 | Osborn's public website palette is built around greys ("Osborn grey", from his employees), set through company brand colors | Chris | Phase 2B · Public website |
| 10 Dec 2026 | Command Center phone bar: Home, New projects, More; Job map moves into More (the Job Map tab opened the same home page) | Chris | Requested 10 Dec |
| 10 Dec 2026 | Phones show no Job map item at all (removed from More too); the desktop rail keeps it | Chris | Requested 10 Dec |
| 10 Dec 2026 | Job map pins come from the job's address (US Census Geocoder, free, no key, server only); dragging the small map is a correction kept as `hand`; migration 0021 `jobs.site_pin_source` | Chris | Phase 1 · Foundation (spec 2026-12-10 job address pin) |
| 10 Dec 2026 | 3D job map drawn as in the locked mockup: each job a beam of light in its status colour with a pulsing ground ring, HQ a pin in a pulsing ground glow; beams keep their on-screen size at every zoom (jobs up to 100 miles apart). Height = contract value stays for Phase 4; Chris said "money down", to settle then | Chris | Requested 10 Dec |
| 10 Dec 2026 | Phase 1 signed off with one acceptance item open: sign-in from a real emailed link waits on John's approval of the sender address; Phase 2 starts meanwhile | Chris | Phase 1 · Foundation |
| 10 Dec 2026 | Public website (Phase 2B) is a serious custom-designed site to Chris's design ideas, not a basic template; design choices are made with Chris before the build | Chris | Phase 2B · Public website |
| 10 Dec 2026 | Phase 2 design approved (spec `docs/superpowers/specs/2026-12-10-phase-2-leads-crm-design.md`): leads are owner and office only; quick add by hand is the way in until the custom website's form (2B); sources are Referral (with a referring customer), Repeat customer, Yard sign or truck, Website, Other; stall reminders in-app with per-stage waits in Settings; site visits as today and upcoming (calendar in Phase 7); photos go straight to storage | Chris | Phase 2 · Leads and CRM |
| 10 Dec 2026 | A property holds the address and map pin; leads and jobs point to it, and Phase 1 jobs' addresses moved onto properties (0024). Customers can have several properties; a sold house becomes a new property for the new customer | Chris | Phase 2 · Leads and CRM; Data model |
| 10 Dec 2026 | Homeowner messages (visit confirmation, day-before reminder, unanswered-proposal nudge) are built but off until the sending address is approved; a homeowner invite from Win is held while they are off and goes out when they are switched on; lead photos stay owner and office only after Win | Chris | Phase 2 · Leads and CRM |
| 10 Dec 2026 | Phase 2 mockups locked (`docs/design/2026-12-10-phase-2-mockups/`) | Chris | Locked decisions (Visual system) |
| 11 Dec 2026 | Phase 2 deep review (migrations 0029–0031): row rules check the role once per query; an open lead always has an owner who can open leads (reopen hands it over; changing your own role or status is refused while you own open leads); Win cancels a scheduled site visit; a visit's notes are kept unless cleared; the proposal nudge waits 10 days; a new job and its house are saved together; the house key matches the app for every kind of space | Chris | Phase 2 · Leads and CRM; Data model |
| 11 Dec 2026 | Leads screens: Next steps today on the phone home shows the person's own leads ("for you"); the lead panel keeps "Other work" (the customer's other jobs and leads) where the mockup says "Other jobs"; the proposal-nudge setting stays (not drawn); the board's Reminders link is dropped; booked visits get a Move button; a won lead whose job was deleted can be won again | Chris | Phase 2 · Leads and CRM; Locked decisions (Visual system) |
| 11 Dec 2026 | Customers can be archived (owner and office; undoable; not while a lead is open) or deleted for good (owner only, typed name; refused while they have any job; referral leads become source Other; their personal details are wiped from the audit log, which keeps the rows with who and when) (spec `docs/superpowers/specs/2026-12-10-customer-archive-delete-design.md`) | Chris | Phase 2 · Leads and CRM; Data model; Security |
| 11 Dec 2026 | Phase 2 signed off after Chris's phone check on the Vercel preview (add a lead, Next steps today, book and move a site visit, Win onto the map, archive and restore a customer); homeowner messages stay off until the sending address is approved. Next: the Phase 1 tables' row rules move to the once-per-query form as their own reviewed migration | Chris | Phase 2 · Leads and CRM |
| 11 Dec 2026 | Row rules check the signed-in person once per query on every table (migration 0032): all six no-argument helpers (`auth.uid`, `app_role`, `is_org_staff`, `is_staff`, `current_sub_company`, `company_today`), Phase 1 tables and the public-site upload rule included; who can read or write what is unchanged. `files_select` stays as it was, since wrapping it would make Postgres refuse every upload (infinite recursion through `files_insert`) | Chris | Security; Data model |
| 13 Dec 2026 | Phone home: the lead panels (Next steps today, lead counts) move from the top to the bottom, after Recent jobs and Job status, and the New lead button goes below them at the size and look of the Leads board's New lead button (was a full-width 56 px button at the top) | Chris | Phase 2 · Leads and CRM |
| 13 Dec 2026 | Jobs get work details (what the homeowner wants done, no prices; owner and office write it; crew, trade partners and the homeowner read it) and crew notes (owner and office write; crew and trade partners read; never the homeowner, enforced in Postgres). Set on New job and the job panel; a won lead's "What's the job" fills the work details. New elements on the crew Today cards, the trade partner home cards (replacing "Your company is on this job." when either is set) and the homeowner portal home (spec `docs/superpowers/specs/2026-12-13-job-work-details-design.md`, migration 0033) | Chris | Phase 7 · Jobs; Data model; Locked decisions (Visual system) |
| 14 Dec 2026 | Trade partner companies get a main contact, phone, email and address (owner and office write; the company's own people can read their row) and office notes only owner and office can read; set on Add company and a new Edit company on each card, which also makes name and trade editable (spec `docs/superpowers/specs/2026-12-14-trade-partner-details-design.md`, migration 0034) | Chris | Phase 7 · Subs; Data model |
| 14 Dec 2026 | Phase 3 split into 3A (office: cost library, assemblies, templates, estimate builder, frozen versions) and 3B (sending, proposal page and PDF, acceptance), each signed off. Versions are complete frozen copies; library prices are copied into lines when added; the database computes totals. Estimates are built phone-first; the Cost library sits in the account menu beside People (spec `docs/superpowers/specs/2026-12-14-phase-3a-estimating-design.md`) | Chris | Phase 3 · Estimating and proposals |
| 14 Dec 2026 | Quick jobs added for small calls: no estimate or contract, one flat total per job, paid by card at the time of the job through a Stripe pay link or QR code on the customer's phone; built with Phase 5 | Chris | Phase 5 · Payments (Quick jobs) |
| 14 Dec 2026 | Email sender for now is "John Osborn <chris@allencodeco.com>" (Chris's live domain) until John's own address on johnosbornrenovations.com is set up; Supabase Auth's sign-in emails need custom SMTP (Resend) with the same sender | Chris | Phase 1 · Notifications; Open questions |
| 14 Dec 2026 | Phase 3A mockups locked (`docs/design/2026-12-14-phase-3a-mockups/`): phone-first estimate builder with Good/Better/Best tabs and pinned totals, Add from library, Versions with Save as template, Cost library in the account menu, Add item, desktop builder, Estimate cards on the lead and job panels | Chris | Locked decisions (Visual system); Phase 3 |
| 15 Dec 2026 | A cost code says what goes in it: optional "What goes in it" on the cost code form (up to 500 characters), shown on the code's row and searched (migration 0036) | Chris | Phase 3A · Cost library |
| 15 Dec 2026 | The cost library (codes, items, assemblies, templates) is among the AI assistant's first tool tasks when it is set up in Phase 13; it uses the screen's database functions and every change waits for a confirm tap | Chris | Phase 13 · First tool tasks |
| 15 Dec 2026 | Staff pay: the owner enters each staff member's real pay (Hourly, Daily, Weekly, Monthly, Yearly salary, Per job or contract) when inviting or adding them, and changes it on People › Staff; only owners see it. Wherever the app needs what a person costs it uses that pay, else the role's labor rate. Payroll stays in QuickBooks; estimates still price labor by role (migration 0037) | Chris | Phase 1 · People |
| 15 Dec 2026 | Add staff: the owner can put a staff member in without sending an invitation; they are active at once and sign in by email link, and People shows NO SIGN-IN YET with Send sign-in email until they do (migration 0037) | Chris | Phase 1 · People |
| 15 Dec 2026 | Phase 3A signed off after Chris's phone check on the Vercel preview (the acceptance check in the 3A handoff: a three-option kitchen estimate from assemblies, two saved versions with the first unchanged, Win showing the estimate on the job panel). Phase 3B (the homeowner side) starts, with design choices made with Chris before any build | Chris | Phase 3 · Estimating and proposals |
| 15 Dec 2026 | Phase 3B design approved (spec `docs/superpowers/specs/2026-12-15-phase-3b-proposals-design.md`): homeowners see one price per option or every line with its price (company default in Settings · Leads, chosen per proposal on Send); a proposal goes by email (following the homeowner-messages switch) plus a Copy link John can text; payment schedule and approximate start and length are typed on Send until Phases 5 and 7; Win without an in-app acceptance records the sent version agreed in person; a customer with a proposal but no job can still be deleted, the proposal with them; the PDF is made on the server with React-PDF and stored at send | Chris | Phase 3 · Proposal |
| 15 Dec 2026 | Phase 3B mockups locked (`docs/design/2026-12-15-phase-3b-mockups/`): Send to homeowner, the proposal page in both price views (phone and desktop), Accept, sign-in and states, the Proposal card, Win agreed in person, Your proposals, Settings · Leads fields, PDF first page | Chris | Locked decisions (Visual system); Phase 3 |
| 16 Dec 2026 | Phase 3B: an estimate's notes stay off proposals (page, PDF, preview); the builder's "Notes (office only)" label stands (migration 0041) | Chris | Phase 3 |
| 16 Dec 2026 | Phase 3B: a proposal email held while homeowner messages are off is sent from the Proposal card's Send email, not on the next Settings · Leads save; Send to homeowner lives on the lead panel and the builder's saved version links to it | Ruled in the build, reported to Chris 16 Dec | Phase 3 |
| 17 Dec 2026 | Phase 3B signed off after Chris's phone check on the Vercel preview (the acceptance check in the 3B handoff: a three-option kitchen estimate sent, opened and accepted on a second phone, Win carrying that exact proposal and its picks onto the job), with `npm run db:test` and the full `npm run test:e2e` green and the go-live settings confirmed. Phase 4 (Contracts and e-sign) starts, with design choices made with Chris before any build | Chris | Phase 3 · Estimating and proposals |
| 17 Dec 2026 | Phase 4 design approved (spec `docs/superpowers/specs/2026-12-17-phase-4-contracts-design.md`): every job made on New projects has a customer and the homeowner invite goes out or is held as on Win; contracts come only from won leads; fixed price, with later changes by signed change orders (time and materials is out); one to four homeowner signers, homeowners first, then an owner countersigns (office prepares and sends); any change after a signature makes a new revision signed again; one company contract template in Settings · Terms with sections that can require initials; one shared signing engine (contracts now; change orders, selections and lien waivers reuse it) | Chris | Phase 4 · Contracts and e-sign |
| 17 Dec 2026 | Phase 4 mockups locked (`docs/design/2026-12-17-phase-4-mockups/`): New job with a customer and the job panel's Customer card, Prepare contract (phone and desktop), Settings · Terms Contract template, the Contract card states and Cancel, the homeowner's review-and-sign page (phone and desktop), signing states and Your contracts, the contract PDF's first page and signing record | Chris | Phase 4 · Contracts and e-sign |
| 26 Dec 2026 | Homeowners initial the warranty, the contract's last section, as well as every template section marked "Initial here" (migration 0045) | Chris | Phase 4 · Contracts and e-sign |
| 26 Dec 2026 | A symbol never stops a proposal or contract from sending: the PDFs carry symbol fonts, and a character no font has prints as "?" | Chris | Phases 3 and 4 · PDFs |
| 26 Dec 2026 | A job whose contract was only ever a draft can be deleted, its draft with it (the audit history keeps that it existed, not the homeowners' details); once a contract was sent the job stays, withdrawn ones included (migrations 0046, 0047) | Ruled in the build, reported to Chris 26 Dec | Phase 4 · Contracts and e-sign |
| 26 Dec 2026 | The Contract card leaves out "Deposit can be requested" until Phase 5 can request one; "Send emails" shows only while homeowner emails are on | Ruled in the build, reported to Chris 26 Dec | Phase 4 · Contracts and e-sign; Phase 5 · Payments |
| 27 Dec 2026 | Phase 4 signed off by Chris (handoff `docs/superpowers/handoffs/2026-12-26-phase-4-handoff.md`). Phase 5 (Payments and QuickBooks Online) starts, with design choices made with Chris before any build | Chris | Phase 4 · Contracts and e-sign; Phase 5 · Payments and QuickBooks Online |
| 28 Dec 2026 | Phase 5 split into 5A (getting paid on contracts), 5B (quick jobs) and 5C (QuickBooks Online), each signed off. 5A design approved (spec `docs/superpowers/specs/2026-12-27-phase-5a-payments-design.md`): homeowners pay on Stripe Checkout, bank transfer first, cards up to a limit the owner sets, no added card fee for now; one invoice per contract payment; office records checks and cash, only owners refund; no separate retainage or percent-complete billing | Chris | Phase 5 · Payments and QuickBooks Online; Data model |
| 28 Dec 2026 | The app's address at go-live is `app.johnosbornrenovations.com`, since `www` is the public website. The Stripe webhook uses that exact address with no redirect; this replaces the rule that the webhook URL includes `www.` | Builder's choice, delegated by Chris 28 Dec | Phase 5 · Stripe; Deployment |
| 28 Dec 2026 | Phase 5A mockups locked (`docs/design/2026-12-28-phase-5a-mockups/`): the homeowner's invoice and its states, Payments on the portal home, the job panel's Payments card, Record a payment, Refund, Take back and Void, Money on desktop and phone with its rail tile, Settings · Payments, the invoice PDF | Chris | Phase 5 · Payments; Locked decisions (Visual system) |
| 28 Dec 2026 | John covers Stripe's fees; no added card fee. Phase 5A built (handoff `docs/superpowers/handoffs/2026-12-28-phase-5a-handoff.md`); its first real test-mode payments and refund wait for Chris's meeting with John and come before sign-off | John, Chris | Phase 5 · Payments |
| 28 Dec 2026 | Once a contract is cancelled, a part-paid invoice asks for nothing more; the settlement is whatever the cancellation says | Ruled in the 5A review, reported to Chris 28 Dec | Phase 5 · Payments |
| 29 Dec 2026 | Phase 5B design approved (spec `docs/superpowers/specs/2026-12-29-phase-5b-quick-jobs-design.md`): a quick job is an ordinary job with one flat total and no contract, in the same ledger as contract payments; whoever goes, crew included, types the total and takes a card payment by code or link with no login for the customer; checks and cash are recorded by office; John's card limit doesn't apply | Chris | Phase 5 · Quick jobs; Data model |
| 29 Dec 2026 | Phase 5B mockups locked (`docs/design/2026-12-29-phase-5b-mockups/`): New quick job, the Today card, Take payment and its states, the customer's page and receipt, the job panel's Quick job card, Money with quick jobs. Whoever is going is told when the time changes or the job is called off; the paid page has Print or save | Chris | Phase 5 · Quick jobs; Locked decisions (Visual system) |
| 29 Dec 2026 | Phase 5B built (handoff `docs/superpowers/handoffs/2026-12-29-phase-5b-handoff.md`). Complete jobs of every kind leave the crew's Today screen, since every finished small call would otherwise stay there; a notification still opens one. The two-phone card test joins the held run with John and comes before sign-off | Ruled in the build, reported to Chris 29 Dec | Phase 5 · Quick jobs; Phase 8 · Field app |
| 30 Dec 2026 | 5C (QuickBooks Online) is parked, and 5A and 5B stay unsigned, until Chris meets with John. Phase 6 goes ahead first, starting with messaging | Chris | Phase 5 · Payments and QuickBooks Online; Phase 6 · Homeowner portal |
| 30 Dec 2026 | A message sent directly to the owner also lands in the shared office inbox, so owner and office both see it. Message alerts go by email only for now, no texts | Chris | Phase 6 · Messaging |
| 1 Jan 2027 | Messages to the office that nobody reads are emailed to office staff only; John is emailed only for ones marked For John, or for all of them when there are no office staff. Phase 6A (messaging) design approved (spec `docs/superpowers/specs/2027-01-01-phase-6a-messaging-design.md`) | Chris | Phase 6 · Messaging |
| 1 Jan 2027 | Phase 6A (messaging) signed off by Chris (handoff `docs/superpowers/handoffs/2027-01-01-phase-6a-handoff.md`). Phase 6 itself stays open until the payment run with John | Chris | Phase 6 · Homeowner portal |
| 1 Jan 2027 | Reading from the database has a time limit: one more try, then the page says so. Saves are never cut short or sent twice | Chris | Security, testing, observability and deployment |

## Optional client work after the core

**Pennsylvania-specific behavior is outside all core phases.** If the first client requests it after completion, Chris may commission a separate client-only specification with approved templates, requirements, review and acceptance tests. Its subjects may include registration disclosures, deposit restrictions, cancellation notices and timing, prerequisites to work, refund deadlines, special clauses and waiver forms. Do not ship dormant state-specific tables, values, template text, overrides or branches in the reusable application. Ordinary permits, insurance records, waiver collection and contract signing remain company workflows.

**License and privacy.** Allen Code Co owns and can relicense the source. Each customer receives the agreed license for its installation. Client documents, rates, photos, real jobs, credentials, branding and onboarding notes belong in private deployment configuration and data. Commercial terms, budget and timeline remain with Chris.
