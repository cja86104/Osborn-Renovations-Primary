# Staff pay (owner only) · design

Date: 15 Dec 2026 · Asked for by Chris · Status: approved by Chris on 15 Dec 2026; Add staff added by Chris the same day (mockups follow, then the plan)

## Intent

John enters each staff member's real pay when he adds them, and can change it later. Wherever the app needs what a
person costs, it uses that real pay. If none was entered, it falls back to the company default rate for the person's
role (Settings · Labor rates). Payroll records stay in QuickBooks.

## Goals

- **Adding someone (People · Invite).** When John picks a staff role (owner, office, crew lead or crew), a **Pay**
  box appears: Pay type (Hourly, Daily, Weekly, Monthly, Yearly salary, Per job or contract) and Amount. The pay is
  kept with the invitation and becomes the person's pay when they accept.
- **Adding someone without an invite (People · Staff · Add staff, owner only; Chris, 15 Dec 2026).** John won't
  invite his whole office at setup. **Add staff** takes the same details as Invite (email, name, staff role,
  optional job, Pay box) and puts the person in the app at once, with no email sent. Their pay is in force from today.
- **Changing it (People · Staff, owner only).** Each staff row shows the person's pay (for example "$37.00 an hour",
  or "Uses the Crew rate" when none is set) with **Edit** to change it or clear it.
- **The app uses the real number.** `staff_pay_now(person, day)` answers the pay in force for a person on a day, or
  nothing; callers then use the role's labor rate for that day. Nothing calls it yet: the first caller is Phase 10
  job costing, whose blueprint text stays as written ("Hours roll up to job costing at each worker's labor rate").
- **Only owners see or change pay**, at every layer.

## Non-goals

- No pay history screen, payroll, taxes or pay stubs: QuickBooks keeps payroll records (Chris, 15 Dec 2026).
- Estimates and the Cost library are unchanged: an estimate prices labor by role, because the workers aren't known yet.
- No change to the Phase 10 text in the blueprint (Chris, 15 Dec 2026).
- No pay for trade partners or homeowners.

## Anti-goals

- Office, crew, trade partners or homeowners seeing anyone's pay, their own included.
- A past day's cost changing after a raise: hours worked before the raise must still cost the old pay.

## Approaches considered

1. **Pay entries with a start date, no history screen (chosen).** Each save adds an entry that starts that day (a
   second save the same day replaces it). The screen shows only the current pay; the dates exist so Phase 10 can cost
   past days at the pay in force then.
2. **One current-pay value per person.** Simplest, but a raise would rewrite the cost of every past hour. Rejected.
3. **Pay columns on the invitation row.** Rejected: office can read invitations, so pay entered at invite would be
   visible to office.

## Design

### Screens (mockups drawn and approved by Chris before building; they extend the locked People mockup)

- **Invite form.** After Role, for staff roles and only when an owner is inviting: Pay type and Amount, both optional
  ("Leave empty to use the company rate for the role"). Office inviting crew sees no Pay box; that person uses the
  role default until the owner sets their pay.
- **Staff row (owner viewing).** A pay line under the name and email: "$37.00 an hour", "$1,200.00 a week",
  "$62,000.00 a year", "$4,500.00 per job", or "Uses the Crew rate ($25.00 an hour)" when none is set, and "Uses the
  Crew rate (not set yet)" when the role rate is missing too. **Edit pay** opens Pay type and Amount with **Save pay**
  and **Clear pay**.
- **Office viewing People.** No pay line, no button; the server never sends pay data to office.
- **Add staff form (owner only).** The Invite form's fields with **Add staff** in place of Send invitation. Roles:
  owner, office, crew lead, crew (no trade partners or homeowners: they sign in by email link through an invitation).
- **Staff row, never signed in.** A **NO SIGN-IN YET** tag where ACTIVE would be, and **Send sign-in email** on the pay
  line (owner only), which emails the same sign-in link the sign-in page sends.
- **Open invitations (owner viewing).** The pay entered at invite shows on the invitation row; office sees none.

### Rules (my calls)

- Amount: dollars and cents, more than $0 and up to $10,000,000, stored as integer cents.
- Saving pay starts it today (company time zone). Clearing it adds an entry that says "none from today", so the person
  falls back to the role rate from today while earlier days keep their pay.
- Pay entered at invite starts on the day the invitation is accepted. A replaced, revoked or expired invitation drops its pay
  (expired ones by the 5-minute cron). Pay can't be entered on an invitation to someone who already has an account (their
  pay is changed on People › Staff), and an accepted invitation never overwrites pay already recorded (final review,
  15 Dec 2026).
- Add staff creates the person's login the way first-owner commissioning does (`scripts/lib/bootstrap.ts`: a login
  with the email confirmed and no password), then their profile, contact and pay in one transaction; if that fails,
  the login is deleted again. They are active at once (Chris, 15 Dec 2026): they can sign in by email link from the sign-in page whenever
  they choose, and set a password in their account, like any staff member.
- Add staff refuses an email that already belongs to someone in the app, or that has an open invitation ("Revoke the
  invitation first").
- A person added this way notifies the other active owners and office, like an accepted invitation does.
- "NO SIGN-IN YET" means the login has never signed in (`auth.users.last_sign_in_at` is null), read through a narrow
  function, never by exposing `auth.users`.
- A role change keeps the person's pay; a disabled person keeps it too.
- Every change is recorded in the audit log, which only owners can read.

### Data (migration 0037)

- `staff_pay`: person (profile id), starts on (date), pay type or null (cleared), amount in cents or null,
  created and updated by and at; one entry per person per start date. Owner-only read; writes only through
  `set_staff_pay(person, type, amount)` (owner only, staff people only, starts today).
- `invitation_pay`: invitation id, pay type, amount. Owner-only read; written by the owner's invite (the invitation
  function takes optional pay arguments, refused when the caller isn't an owner or the role isn't staff); moved into
  `staff_pay` in the same transaction that accepts the invitation; removed with its invitation.
- `add_staff_member(person, name, email, role, job, pay type, amount)`: security definer, owner only; the person
  must be a login created in the last few minutes with no profile yet. Writes profile, contact, optional job
  membership and pay together.
- `staff_pay_now(person, day)`: the latest entry on or before the day (null when none or cleared). Owner only
  for now (plan's call: service-role access waits for its first caller); Phase 10 decides how job costing calls it.
- Row rules in the once-per-query form; audit decisions for both tables in the same migration.

### Testing

- Isolated: owner sets, changes and clears pay and reads it; office, crew lead, crew, trade partner and homeowner can
  do none of these and read nothing (pay and invitation pay); only staff can have pay; invite pay moves on accept,
  starts that day and is dropped with a replaced or revoked invitation; office can't send pay with an invite;
  `staff_pay_now` returns the pay in force on a day, before and after a raise and a clear; audit; `add_staff_member`
  refused for office and everyone else, for non-staff roles, for a login that already has a profile, and for an email
  in use or with an open invitation; pay from Add staff starts today.
- Unit: the Pay form check and the save read-back; the pay line text.
- Integration permission proof for both tables and the functions; People e2e: the owner invites with pay, sees it,
  edits and clears it; the owner adds staff without an invite and sees NO SIGN-IN YET; office sees no pay and no Add staff.

## Left to the builder

Message wording; field order within the Pay box.
