# Handoff · 11 Dec 2026 · Phase 2 deep review done

Read `CLAUDE.md` first. This handoff supersedes `2026-12-10-phase-2-build-handoff.md`.

## Start here tomorrow
1. **Commit and push** (Chris). Nothing from the deep review is committed yet: migrations 0029–0031, their three
   isolated test files, the archive/delete spec, this handoff and the changed app, test and doc files
   (`git status` lists them).
2. **Phone check on the Vercel preview** after the push. Try each of these on the phone:
   - add a lead from the home's New lead button;
   - open it from Next steps today (now only your own leads);
   - book a site visit, then move it with Move;
   - Win, and check that the job panel says "From a lead" and the job sits on the map at the address;
   - archive a customer whose leads are closed, find them under Leads · Archived and restore them.
3. **Phase 2 sign-off** (Chris), once the phone check is clean.
4. **Then pick the next piece of work** (Chris decides; don't start either without his go-ahead):
   - convert the Phase 1 tables' row rules to the once-per-query form (a reviewed migration of its own); or
   - Phase 2B, the public website: design choices are made with Chris before any build (blueprint decision
     history, 10 Dec).

**How the work runs:** named sections with a stop after each for Chris's go-ahead; a failing test before every fix;
read every changed file back; never commit or push (`CLAUDE.md`).

**Working environment notes:**
- The shell on Chris's computer ran out of disk space on 10 Dec while installing packages. If it is still full, Chris
  can free space in the Claude app under Help > Troubleshooting > Free Up Cowork Disk Space.
- The unit, isolated, lint, typecheck and build runs were done in a Linux copy of the repo, with the isolated tests
  run as an ordinary user, never root (see `CLAUDE.md`). Chris runs `db:push:test`, `db:types`, `db:test` and
  Playwright, which need Osborn Testing.
- Before copying a file back to Chris's repo, check that his copy hasn't changed since it was read.

## Where things stand
- Phase 2 (Leads) was reviewed section by section (seven sections: migrations 0022–0024, 0025, 0026–0028, server
  code, screens, the Phase 1 files Phase 2 changed, tests) and every finding was fixed, each with a test written first.
- **Migrations 0029, 0030 and 0031 are new and applied to Osborn Testing; `npm run db:types` has been run.** Next
  migration: 0032.
- **Verified by Chris on 10–11 Dec:** typecheck, lint, build, `npm test` (75 files, 623 tests), `npm run db:test`
  (195 tests), the full `npm run test:e2e` after fix section 3 (325 passed, 41 skipped) and
  `tests/e2e/leads.spec.ts` after fix section 4.
- **Not yet done:** the phone check on a Vercel preview (handoff 2026-12-10, step 6) and Chris's Phase 2 sign-off.
  Nothing is committed: Chris commits and pushes.

## What the deep review changed
- **0029** (`tests/isolated/deep-review-fixes.test.ts`):
  - row rules on `audit_log` and the Phase 2 tables check the role once per query (the audit timeout);
  - lead owners: reopen hands a lead to the person reopening when its owner can no longer open leads, and changing
    your own role or status is refused while you own open leads;
  - Win cancels a scheduled site visit; visit notes are kept unless cleared; the proposal nudge defaults to 10 days;
  - `create_job()` saves a new job with its house; `jobs.property_id` is no longer writable directly;
  - `address_key()` and `addressKey()` agree on every kind of space and on capitals (this was a real mismatch).
- **0030** `my_unread_flags()`: the shell's New tags in one call (`tests/isolated/unread-flags.test.ts`).
- **0031** customers Archive and Delete (spec `docs/superpowers/specs/2026-12-10-customer-archive-delete-design.md`,
  `tests/isolated/customer-archive-delete.test.ts`).
- **Photo uploads:** no half-finished photos, an honest answer to a repeated finish, a cron sweep of uploads
  abandoned for more than a day, the browser checks the server's reply, several photos keep going after a failure.
- **Screens:** Win again after a deleted job; New lead's "Use it" shows the house with Change; Site visits reads
  "Mon 14"; Next steps today is "for you"; the Reminders link is gone from the board; Move for booked visits; the pin
  line says how the pin was set; forms keep typed text on a refusal; uncapped counts; impossible dates refused.
- **Server:** the Command Center home reads the timezone alongside everything else; email status changes are read
  back; database times are compared as times.
- **Removed:** `saveJobSite` and `createProperty` (dead after `save_job` / `create_job`).
- **Docs:** `CLAUDE.md` standing rules and the blueprint's decision history record every ruling below.

## Chris's rulings during the review (all in the blueprint's decision history)
- Audit fix scope: `audit_log` and the Phase 2 tables now; Phase 1 tables later, as their own reviewed step.
- Lead owners: refuse a self-change while owning open leads.
- Win cancels a scheduled visit. A won lead whose job was deleted can be won again.
- Next steps today: the person's own. Lead panel keeps "Other work". Proposal nudge kept, 10 days. Reminders link
  dropped. Move (reschedule) added.
- Customers: Archive (owner and office) and Delete (owner only); no Delete while they have a job; referral leads
  become source Other; Delete wipes their details from the audit log.

## Open items
- Converting the Phase 1 tables' row rules to the once-per-query form (separate reviewed step; see `CLAUDE.md`).
- Phase 1 open items are unchanged: real-email sign-in, Resend domain, `EMAIL_FROM`, Sentry, beam height (Phase 4).
- Homeowner messages stay off until the sending address is approved; switching them on sends held invites.
- Phase 2B (public website) adds the request form, which creates leads through the same path.
