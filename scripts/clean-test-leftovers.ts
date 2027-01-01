// Removes what a test run left behind in Osborn Testing when its cleanup didn't finish: the throwaway users
// tests create (t-<uuid>@example.test), the files they uploaded, jobs whose only members were those users, and the
// customers of leads those users own (leads, houses, estimates and their saved versions, visits, photos, notifications
// and queued email about them). A lead's estimate versions can't be removed with the secret key (0035), so customers
// go through delete_customer in a short-lived owner session made for the purpose and removed again. A job holds its
// contract (0044), so the contracts of those jobs go first, with their invoices (0049) and payments (0050), signing requests, deliveries,
// PDFs, notifications and queued email, and so does a quick job's total (0053); then contract template versions the test users saved.
// A job and a person are kept while a conversation holds them (0056), so those go first too, with their messages, files,
// notifications and queued alerts: every one on those jobs, with one of those people, or a channel one of them made.
// Run it only while no test suite is running, or it removes that run's users mid-test.
//   npm run test:clean-leftovers -- --dry-run   list what would be removed
//   npm run test:clean-leftovers                remove it
import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../app/lib/database.types.ts";
import { assertNotProduction } from "./lib/production-guard.ts";

const url = process.env.TEST_SUPABASE_URL ?? "";
const secret = process.env.TEST_SUPABASE_SECRET_KEY ?? "";
const publishable = process.env.TEST_SUPABASE_PUBLISHABLE_KEY ?? "";
assertNotProduction(url, "TEST_SUPABASE_URL");
if (secret === "") throw new Error("TEST_SUPABASE_SECRET_KEY is missing from .env.local.");
const admin = createClient<Database>(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const dryRun = process.argv.includes("--dry-run");
const TEST_EMAIL = /^t-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}@example\.test$/;

function must<T>(context: string, result: { data: T; error: { message: string } | null }): T {
  if (result.error !== null) throw new Error(`${context}: ${result.error.message}`);
  return result.data;
}

const users: string[] = [];
const emails: string[] = [];
for (let page = 1; ; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
  if (error !== null) throw error;
  for (const user of data.users) {
    if (TEST_EMAIL.test(user.email ?? "")) {
      users.push(user.id);
      emails.push(user.email ?? "");
    }
  }
  if (data.users.length < 200) break;
}
if (users.length === 0) {
  console.log("No leftover test users. Nothing to do.");
  process.exit(0);
}

// Leads the test users own, and the customers whose every lead is one of them (a customer with a real lead stays).
const testLeads = must("read leads", await admin.from("leads").select("id, customer_id").in("owner_id", users)) ?? [];
const customerIds = [...new Set(testLeads.map((l) => l.customer_id))];
const realLeads =
  customerIds.length === 0
    ? []
    : (must("read other leads", await admin.from("leads").select("customer_id, owner_id").in("customer_id", customerIds)) ?? []).filter(
        (l) => !users.includes(l.owner_id),
      );
const customers = customerIds.filter((id) => !realLeads.some((l) => l.customer_id === id));
const leadJobs =
  testLeads.length === 0
    ? []
    : (must("read lead jobs", await admin.from("jobs").select("id").in("lead_id", testLeads.map((l) => l.id))) ?? []).map((j) => j.id);
if (customers.length > 0 && publishable === "") throw new Error("TEST_SUPABASE_PUBLISHABLE_KEY is missing from .env.local.");

const files = must("read files", await admin.from("files").select("id, bucket, path").in("uploaded_by", users)) ?? [];
const memberships = must("read memberships", await admin.from("job_members").select("job_id, user_id")) ?? [];
const leftover = new Set(users);
const jobsTouched = new Set(memberships.filter((m) => leftover.has(m.user_id)).map((m) => m.job_id));
// A quick job can have nobody on it: whoever made it says whose it is.
const quickMade = (must("read quick jobs", await admin.from("quick_jobs").select("job_id").in("created_by", users)) ?? []).map((q) => q.job_id);
const jobs = [
  ...new Set([...[...jobsTouched, ...quickMade].filter((job) => memberships.filter((m) => m.job_id === job).every((m) => leftover.has(m.user_id))), ...leadJobs]),
];
const logo = must("read logo", await admin.from("company_settings").select("logo_file_id").maybeSingle());
const logoAffected = logo !== null && logo.logo_file_id !== null && files.some((f) => f.id === logo.logo_file_id);

const queued = must("read queued emails", await admin.from("outbound_operations").select("id").in("recipient", emails)) ?? [];
// The contracts on those jobs, and the PDFs their revisions hold (an executed one was stored by the server, not a user).
const contracts = jobs.length === 0 ? [] : (must("read contracts", await admin.from("contracts").select("id").in("job_id", jobs)) ?? []).map((c) => c.id);
const revisions =
  contracts.length === 0 ? [] : (must("read contract revisions", await admin.from("contract_revisions").select("id, sent_pdf_file_id, executed_pdf_file_id").in("contract_id", contracts)) ?? []);
const revisionIds = revisions.map((r) => r.id);
// Every invoice on those jobs: a contract's, and a quick job's total, which has no contract.
const invoices = jobs.length === 0 ? [] : (must("read invoices", await admin.from("invoices").select("id, pdf_file_id").in("job_id", jobs)) ?? []);
const contractPdfs = [...revisions.flatMap((r) => [r.sent_pdf_file_id, r.executed_pdf_file_id]), ...invoices.map((i) => i.pdf_file_id)].filter((id) => id !== null).filter((id) => !files.some((f) => f.id === id));
if (contractPdfs.length > 0) files.push(...(must("read contract PDFs", await admin.from("files").select("id, bucket, path").in("id", contractPdfs)) ?? []));
// What those people wrote or were written, and files they never sent.
const conversations = [
  ...new Set(
    [
      ...(jobs.length === 0 ? [] : (must("read jobs' conversations", await admin.from("conversations").select("id").in("job_id", jobs)) ?? [])),
      ...(must("read people's conversations", await admin.from("conversations").select("id").in("person_id", users)) ?? []),
      ...(must("read channels", await admin.from("conversations").select("id").eq("kind", "private").in("created_by", users)) ?? []),
    ].map((c) => c.id),
  ),
];
if (conversations.length > 0) {
  const sentFiles = must("read message files", await admin.from("message_files").select("file_id, messages!inner(conversation_id)").in("messages.conversation_id", conversations)) ?? [];
  const sentIds = sentFiles.map((f) => f.file_id);
  if (sentIds.length > 0) {
    const stored = must("read stored message files", await admin.from("files").select("id, bucket, path").or(`id.in.(${sentIds.join(",")}),derivative_of.in.(${sentIds.join(",")})`)) ?? [];
    files.push(...stored.filter((f) => !files.some((known) => known.id === f.id)));
  }
}
const templates = must("read contract templates", await admin.from("contract_template_versions").select("number").in("saved_by", users)) ?? [];

console.log(
  `${String(users.length)} test user(s), ${String(files.length)} file(s), ${String(jobs.length)} job(s), ${String(queued.length)} queued email(s), ${String(customers.length)} test customer(s) with their leads and estimates, ${String(contracts.length)} contract(s), ${String(conversations.length)} conversation(s), ${String(invoices.length)} invoice(s), ${String(templates.length)} contract template version(s).`,
);
if (logoAffected) console.log("One of these files is the current company logo; removing it clears the logo.");
if (dryRun) process.exit(0);

// Contract, invoice and message events notify every active owner and office, real people included.
const about = [...contracts, ...invoices.map((i) => i.id), ...conversations];
if (about.length > 0) {
  const told = must("read notifications about them", await admin.from("notifications").select("id").in("entity_id", about)) ?? [];
  if (told.length > 0) {
    must("delete emails about them", await admin.from("outbound_operations").delete().in("operation_key", told.map((n) => `notification:${n.id}`)));
    must("delete the notifications", await admin.from("notifications").delete().in("id", told.map((n) => n.id)));
  }
}
if (invoices.length > 0) {
  const ids = invoices.map((i) => i.id);
  for (const id of ids) must("delete invoice emails", await admin.from("outbound_operations").delete().like("operation_key", `invoice:${id}:%`));
  const refunded = must("read refunds", await admin.from("payments").select("refunds(id)").in("invoice_id", ids)) ?? [];
  for (const { id } of refunded.flatMap((x) => x.refunds)) must("delete queued refund email", await admin.from("outbound_operations").delete().like("operation_key", `refund:${id}:%`));
  const paid = must("delete payments", await admin.from("payments").delete().in("invoice_id", ids).select("id")) ?? [];
  for (const { id } of paid) {
    for (const template of ["payment_received", "payment_failed"]) must("delete queued payment email", await admin.from("outbound_operations").delete().like("operation_key", `${template}:${id}:%`));
  }
  // Read again by job: the cron may have billed one of them since. If one appears after this, the script stops with an
  // error below; run it again.
  const billed = must("delete invoices", await admin.from("invoices").delete().in("job_id", jobs).select("id")) ?? [];
  console.log(`Removed ${String(billed.length)} invoice(s) and ${String(paid.length)} payment(s).`);
}
if (contracts.length > 0) {
  const requests = must("read signing requests", await admin.from("signing_requests").select("id").eq("document_kind", "contract").in("document_id", revisionIds)) ?? [];
  const deliveries = must("read deliveries", await admin.from("document_deliveries").select("id").eq("document_kind", "contract").in("document_id", revisionIds)) ?? [];
  for (const prefix of [...requests.map((r) => `contract:${r.id}:`), ...deliveries.map((d) => `contract_executed:${d.id}:`)]) {
    must("delete contract emails", await admin.from("outbound_operations").delete().like("operation_key", `${prefix}%`));
  }
  must("delete deliveries", await admin.from("document_deliveries").delete().eq("document_kind", "contract").in("document_id", revisionIds));
  must("delete signing requests", await admin.from("signing_requests").delete().eq("document_kind", "contract").in("document_id", revisionIds));
  const deleted = must("delete contracts", await admin.from("contracts").delete().in("id", contracts).select("id")) ?? [];
  console.log(`Removed ${String(deleted.length)} contract(s).`);
}
if (templates.length > 0) {
  const deleted = must("delete contract templates", await admin.from("contract_template_versions").delete().in("number", templates.map((t) => t.number)).select("number")) ?? [];
  console.log(`Removed ${String(deleted.length)} contract template version(s).`);
}

const byBucket = new Map<string, string[]>();
for (const f of files) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path]);
for (const [bucket, paths] of byBucket) {
  const removed = await admin.storage.from(bucket).remove(paths);
  if (removed.error !== null) throw removed.error;
  // An object can be missing if its upload never finished; the record goes either way.
  console.log(`${bucket}: removed ${String(removed.data.length)} of ${String(paths.length)} object(s).`);
}
if (files.length > 0) {
  const deleted = must("delete files", await admin.from("files").delete().in("id", files.map((f) => f.id)).select("id")) ?? [];
  console.log(`Removed ${String(deleted.length)} file record(s).`);
}
if (conversations.length > 0) {
  const alerts = must("read message alerts", await admin.from("message_alerts").select("id").in("conversation_id", conversations)) ?? [];
  if (alerts.length > 0) must("delete queued message alerts", await admin.from("outbound_operations").delete().in("operation_key", alerts.map((a) => `message:${a.id}`)));
  must("delete messages", await admin.from("messages").delete().in("conversation_id", conversations));
  const deleted = must("delete conversations", await admin.from("conversations").delete().in("id", conversations).select("id")) ?? [];
  console.log(`Removed ${String(deleted.length)} conversation(s).`);
}
if (jobs.length > 0) {
  must("delete quick jobs", await admin.from("quick_jobs").delete().in("job_id", jobs));
  const deleted = must("delete jobs", await admin.from("jobs").delete().in("id", jobs).select("id")) ?? [];
  console.log(`Removed ${String(deleted.length)} job(s).`);
}
if (customers.length > 0) {
  // A short-lived owner (a test address, so this script would also find it later) removes each customer with
  // delete_customer: the one path past the saved-version lock. Their jobs are gone above, which delete_customer needs.
  const email = `t-${randomUUID()}@example.test`;
  const password = randomBytes(18).toString("base64url");
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error !== null) throw new Error(`cleanup owner: ${created.error.message}`);
  const ownerId = created.data.user.id;
  try {
    must("cleanup owner profile", await admin.from("profiles").insert({ id: ownerId, role: "owner", display_name: "Test cleanup" }));
    const session = createClient<Database>(url, publishable, { auth: { persistSession: false, autoRefreshToken: false } });
    const signedIn = await session.auth.signInWithPassword({ email, password });
    if (signedIn.error !== null) throw new Error(`cleanup owner sign-in: ${signedIn.error.message}`);
    const named = must("read customers", await admin.from("customers").select("id, display_name").in("id", customers)) ?? [];
    let removed = 0;
    for (const c of named) {
      const result = await session.rpc("delete_customer", { p_customer: c.id, p_confirm_name: c.display_name });
      if (result.error !== null) throw new Error(`delete customer ${c.id}: ${result.error.message}`);
      // delete_customer returns the stored photo paths for the caller to remove (0031).
      const paths = result.data;
      if (paths.length > 0) {
        const objects = await admin.storage.from("private-files").remove(paths);
        if (objects.error !== null) throw objects.error;
      }
      removed += 1;
    }
    console.log(`Removed ${String(removed)} test customer(s) with their leads and estimates.`);
  } finally {
    const gone = await admin.auth.admin.deleteUser(ownerId);
    if (gone.error !== null) console.error(`Remove the cleanup owner ${email} by hand: ${gone.error.message}`);
  }
}
if (queued.length > 0) {
  const deleted = must("delete queued emails", await admin.from("outbound_operations").delete().in("recipient", emails).select("id")) ?? [];
  console.log(`Removed ${String(deleted.length)} queued email(s).`);
}
for (const id of users) {
  const removed = await admin.auth.admin.deleteUser(id);
  if (removed.error !== null) throw new Error(`delete user ${id}: ${removed.error.message}`);
}
console.log(`Removed ${String(users.length)} test user(s).`);
