# Customers · Archive and Delete (approved by Chris, 10 Dec 2026)

Phase 2 deep review. A customer can be archived (taken off the lists, undoable) or deleted for good (removed
completely, personal details wiped from the audit history). Migration 0031; tests in
`tests/isolated/customer-archive-delete.test.ts`, `tests/e2e/leads.spec.ts`.

## Decisions (Chris)
1. **Delete is refused while the customer has any job** (won from a lead, or a job at one of their houses): jobs carry
   contracts and payments from Phase 4 and are records to keep. Archive stays available.
2. **A customer named as the referrer on someone else's lead** can still be deleted: those leads become source
   "Other" with the note "Referral (customer removed)".
3. **Archive and Restore: owner and office. Delete: owner only.** Enforced in Postgres.
4. **Delete wipes their personal details from the audit log** (name, phone, email, address, notes, lead text). The
   audit rows stay with ids, actor and time only (`before`/`after` become `{"erased": true}`), so the history still
   shows that a deletion happened, who did it and when.

## Archive (`archive_customer`, `restore_customer`)
- `customers.archived_at` and `archived_by` (set by the functions only). Houses follow their customer.
- Refused while the customer has an open lead ("Win or lose their open leads first").
- Archived customers are left out of New lead's customer matches and the Referred by search, and their lost leads
  leave the board's Lost list. Their history (won jobs, notes, audit) is untouched.
- A new lead for an archived customer is refused ("Restore them first"), by a trigger on `leads`.
- The board's filter gains **Archived** (All · Mine · Lost · Archived): archived customers, newest first, each with
  Restore.

## Delete (`delete_customer`)
- Owner only; the typed name must match the customer's name (case and spacing don't count); one transaction.
- Removes the customer, their houses, their leads with activity, site visits, photos (records; the stored images
  are removed by the server right after, from the paths the function returns), the notifications about those
  leads and the homeowner emails queued or sent to them.
- Referral leads of other customers change source as in decision 2.
- Then wipes the audit rows of everything it removed, including the delete rows it just wrote.

## Screens
- Lead page · Customer box: **Archive customer** (owner and office) and **Delete customer for good** (owner only,
  type the name to confirm). An archived customer's lead says so and offers **Restore**.
- Leads board: the **Archived** filter with Restore.
