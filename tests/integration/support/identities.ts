import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { AppRole } from "~/lib/auth/roles";
import type { Database } from "~/lib/database.types";
import { adminClient, type TestClient } from "./clients";
import { getTestEnv } from "./env";
import { removeConversationsOf } from "./messages";

export type TestIdentity = { id: string; email: string; password: string; role: AppRole };

const createdUsers: string[] = [];
const createdEmails: string[] = [];
const createdSubCompanies: string[] = [];
const createdJobs: string[] = [];
const createdCustomers: string[] = [];
// One sign-in per identity per test file: Supabase Auth rate-limits sign-ins per IP.
const sessions = new Map<string, TestClient>();

function fail(context: string, error: { message: string } | null): never {
  throw new Error(`${context}: ${error?.message ?? "no data returned"}`);
}

export async function createSubCompany(name: string, trade: string): Promise<string> {
  const { data, error } = await adminClient()
    .from("sub_companies")
    .insert({ name, trade })
    .select("id")
    .single();
  if (error !== null) fail("createSubCompany", error);
  createdSubCompanies.push(data.id);
  return data.id;
}

/** The address and pin columns a fixture job's property takes (0024). */
export type FixtureSite = Pick<
  Database["public"]["Tables"]["properties"]["Insert"],
  "address_line1" | "address_line2" | "city" | "region" | "postal_code" | "site_lat" | "site_lng" | "site_pin_source"
>;
const SITE_KEYS = ["address_line1", "address_line2", "city", "region", "postal_code", "site_lat", "site_lng", "site_pin_source"] as const;

/**
 * A fixture job; `fields` sets status, and an address or pin when a test needs them. Since 0024 the address and pin
 * live on a property: when any is given the fixture creates one for the job.
 */
export async function createJob(
  name: string,
  fields: Omit<Database["public"]["Tables"]["jobs"]["Insert"], "name" | "property_id"> & FixtureSite = {},
): Promise<string> {
  const site: FixtureSite = {};
  const job: Omit<Database["public"]["Tables"]["jobs"]["Insert"], "name"> = {};
  for (const [key, value] of Object.entries(fields)) {
    if ((SITE_KEYS as readonly string[]).includes(key)) Object.assign(site, { [key]: value });
    else Object.assign(job, { [key]: value });
  }
  if (Object.keys(site).length > 0) {
    const property = await adminClient().from("properties").insert(site).select("id").single();
    if (property.error !== null) fail("createJob property", property.error);
    job.property_id = property.data.id;
  }
  const { data, error } = await adminClient().from("jobs").insert({ ...job, name }).select("id").single();
  if (error !== null) fail("createJob", error);
  createdJobs.push(data.id);
  return data.id;
}

/** Sets a fixture job's crew notes (0033); removed with the job. */
export async function setCrewNotes(jobId: string, body: string): Promise<void> {
  const { data, error } = await adminClient().from("job_crew_notes").upsert({ job_id: jobId, body }).select("job_id");
  if (error !== null) fail("setCrewNotes", error);
  if (data.length !== 1) throw new Error("setCrewNotes: no row written");
}

/** A job's address, pin and pin source as stored on its property (0024); all null when it has none. */
export async function jobSite(jobId: string): Promise<Required<FixtureSite>> {
  const { data, error } = await adminClient()
    .from("jobs")
    .select("property:properties(address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source)")
    .eq("id", jobId)
    .single();
  if (error !== null) fail("jobSite", error);
  return (
    data.property ?? {
      address_line1: null,
      address_line2: null,
      city: null,
      region: null,
      postal_code: null,
      site_lat: null,
      site_lng: null,
      site_pin_source: null,
    }
  );
}

/** Records a job or trade partner company a test created through the app (not a fixture), so cleanup removes it. */
export function trackJob(id: string): void {
  createdJobs.push(id);
}
/** A customer a test made (Phase 4: New job adds one); removed after its jobs, once nothing else points to it. */
export function trackCustomer(id: string): void {
  createdCustomers.push(id);
}
/** An address that may receive a queued email in this test (a homeowner invite), removed from the queue at the end. */
export function trackEmail(email: string): void {
  createdEmails.push(email);
}
export function trackSubCompany(id: string): void {
  createdSubCompanies.push(id);
}
/** A login the app made (Add staff, 0037): deleted with the rest, with the notifications about it (staff_added). */
export function trackUser(id: string): void {
  createdUsers.push(id);
}

/**
 * Notifications about the jobs and companies a test created go to every other active owner and office in Osborn
 * Testing, real people included (0018). Remove those notifications and any email queued for them.
 */
async function removeNotificationsAbout(entityIds: string[]): Promise<void> {
  if (entityIds.length === 0) return;
  const admin = adminClient();
  const found = await admin.from("notifications").select("id").in("entity_id", entityIds);
  if (found.error !== null) fail("disposeIdentities notifications about test rows", found.error);
  const ids = found.data.map((n) => n.id);
  if (ids.length > 0) {
    const emails = await admin.from("outbound_operations").delete().in("operation_key", ids.map((id) => `notification:${id}`));
    if (emails.error !== null) fail("disposeIdentities emails about test rows", emails.error);
    const removed = await admin.from("notifications").delete().in("id", ids);
    if (removed.error !== null) fail("disposeIdentities notifications about test rows", removed.error);
  }
}

/** Fixture-only membership insert (the derive trigger sets job role and sub company from the profile). */
export async function addMemberAsFixture(jobId: string, userId: string): Promise<void> {
  const { error } = await adminClient().from("job_members").insert({ job_id: jobId, user_id: userId, job_role: "crew" });
  if (error !== null) fail("addMemberAsFixture", error);
}

/** An auth user with no profile yet: what an invitee is between signing in and accepting. */
export async function createAuthOnlyUser(email?: string): Promise<TestIdentity> {
  const address = email ?? `t-${randomUUID()}@example.test`;
  const password = randomBytes(18).toString("base64url");
  const { data, error } = await adminClient().auth.admin.createUser({ email: address, password, email_confirm: true });
  if (error !== null) fail("createAuthOnlyUser", error);
  createdUsers.push(data.user.id);
  // They may join a job in the test (Win with an accepted proposal), which queues them an email.
  createdEmails.push(address);
  return { id: data.user.id, email: address, password, role: "homeowner" };
}

export async function createIdentity(input: {
  role: AppRole;
  displayName?: string;
  subCompanyId?: string;
}): Promise<TestIdentity> {
  const admin = adminClient();
  const email = `t-${randomUUID()}@example.test`;
  const password = randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error !== null) fail("createIdentity auth user", error);
  const id = data.user.id;
  createdUsers.push(id);
  createdEmails.push(email);

  const profile = await admin.from("profiles").insert({
    id,
    role: input.role,
    display_name: input.displayName ?? `Test ${input.role}`,
    sub_company_id: input.subCompanyId ?? null,
  });
  if (profile.error !== null) fail("createIdentity profile", profile.error);
  const contact = await admin.from("profile_contacts").insert({ profile_id: id, email });
  if (contact.error !== null) fail("createIdentity contact", contact.error);
  return { id, email, password, role: input.role };
}

export async function signInAs(identity: TestIdentity): Promise<TestClient> {
  const cached = sessions.get(identity.id);
  if (cached !== undefined) return cached;
  const env = getTestEnv();
  const client = createClient<Database>(env.url, env.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  if (identity.role === "homeowner" || identity.role === "sub") {
    // Homeowners and subs only get data access from an email-link session (0012), as in the real app.
    await signInByEmailLink(client, identity);
  } else {
    const { error } = await client.auth.signInWithPassword({ email: identity.email, password: identity.password });
    if (error !== null) fail(`signInAs ${identity.role}`, error);
  }
  sessions.set(identity.id, client);
  return client;
}

/** Signs `client` in the way an emailed sign-in link does (admin-generated link, verified by its token hash). */
export async function signInByEmailLink(client: TestClient, identity: TestIdentity): Promise<void> {
  const link = await adminClient().auth.admin.generateLink({ type: "magiclink", email: identity.email });
  if (link.error !== null) fail(`email link for ${identity.role}`, link.error);
  const verified = await client.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: "magiclink" });
  if (verified.error !== null) fail(`verify email link for ${identity.role}`, verified.error);
}

/**
 * Quick jobs (0053): a job can't go while it holds its total, so the payments, the totals (no contract), their queued
 * receipts and the notifications about them go first. A contract's invoices are disposeLeads' to remove.
 */
async function removeQuickJobs(jobIds: string[]): Promise<void> {
  const admin = adminClient();
  const totals = await admin.from("invoices").select("id, payments(id, refunds(id))").in("job_id", jobIds).is("contract_id", null);
  if (totals.error !== null) fail("disposeIdentities quick job totals", totals.error);
  if (totals.data.length > 0) {
    const payments = totals.data.flatMap((i) => i.payments);
    const keys = payments.flatMap((p) => [`payment_received:${p.id}:`, `payment_failed:${p.id}:`, ...p.refunds.map((r) => `refund:${r.id}:`)]);
    for (const key of keys) {
      const queued = await admin.from("outbound_operations").delete().like("operation_key", `${key}%`);
      if (queued.error !== null) fail("disposeIdentities quick job emails", queued.error);
    }
    const ids = totals.data.map((i) => i.id);
    await removeNotificationsAbout(ids);
    const paid = await admin.from("payments").delete().in("invoice_id", ids);
    if (paid.error !== null) fail("disposeIdentities quick job payments", paid.error);
    const billed = await admin.from("invoices").delete().in("id", ids);
    if (billed.error !== null) fail("disposeIdentities quick job totals", billed.error);
  }
  const quick = await admin.from("quick_jobs").delete().in("job_id", jobIds);
  if (quick.error !== null) fail("disposeIdentities quick jobs", quick.error);
}

/** Deletes every user and sub company this process created (profiles cascade from auth users). */
export async function disposeIdentities(): Promise<void> {
  sessions.clear();
  const admin = adminClient();
  // Notification emails queued for these people (0015) live outside their accounts; remove them too.
  const emails = createdEmails.splice(0);
  if (emails.length > 0) {
    const { error } = await admin.from("outbound_operations").delete().in("recipient", emails);
    if (error !== null) fail("disposeIdentities queued emails", error);
  }
  // Before the jobs and people they are about: both are kept while a conversation holds them (0056).
  await removeConversationsOf({ jobs: createdJobs, people: createdUsers });
  await removeNotificationsAbout([...createdJobs, ...createdSubCompanies, ...createdUsers]);
  if (createdJobs.length > 0) {
    const ids = createdJobs.splice(0);
    await removeQuickJobs(ids);
    // Their properties (0024) go too, unless another job still points to one.
    const owned = await admin.from("jobs").select("property_id").in("id", ids).not("property_id", "is", null);
    if (owned.error !== null) fail("disposeIdentities job properties", owned.error);
    // New job adds a customer (0042): it goes after its houses, unless something else still points to it.
    const customers = await admin.from("jobs").select("customer_id").in("id", ids).not("customer_id", "is", null);
    if (customers.error !== null) fail("disposeIdentities job customers", customers.error);
    for (const c of customers.data) createdCustomers.push(c.customer_id);
    const { error } = await admin.from("jobs").delete().in("id", ids);
    if (error !== null) fail("disposeIdentities jobs", error);
    const propertyIds = [...new Set(owned.data.map((j) => j.property_id))];
    if (propertyIds.length > 0) {
      const still = await admin.from("jobs").select("property_id").in("property_id", propertyIds);
      if (still.error !== null) fail("disposeIdentities shared properties", still.error);
      const kept = new Set(still.data.map((j) => j.property_id));
      const unused = propertyIds.filter((id) => !kept.has(id));
      if (unused.length > 0) {
        const removed = await admin.from("properties").delete().in("id", unused);
        if (removed.error !== null) fail("disposeIdentities properties", removed.error);
      }
    }
  }
  const customerIds = [...new Set(createdCustomers.splice(0))];
  if (customerIds.length > 0) {
    const [jobs, leads, houses] = await Promise.all([
      admin.from("jobs").select("customer_id").in("customer_id", customerIds),
      admin.from("leads").select("customer_id").in("customer_id", customerIds),
      admin.from("properties").select("customer_id").in("customer_id", customerIds),
    ]);
    if (jobs.error !== null) fail("disposeIdentities customer jobs", jobs.error);
    if (leads.error !== null) fail("disposeIdentities customer leads", leads.error);
    if (houses.error !== null) fail("disposeIdentities customer houses", houses.error);
    const used = new Set([...jobs.data, ...leads.data, ...houses.data].map((r) => r.customer_id));
    const unused = customerIds.filter((id) => !used.has(id));
    if (unused.length > 0) {
      const removed = await admin.from("customers").delete().in("id", unused);
      if (removed.error !== null) fail("disposeIdentities customers", removed.error);
    }
  }
  for (const id of createdUsers.splice(0)) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error !== null) fail(`disposeIdentities user ${id}`, error);
  }
  if (createdSubCompanies.length > 0) {
    const { error } = await admin.from("sub_companies").delete().in("id", createdSubCompanies.splice(0));
    if (error !== null) fail("disposeIdentities sub companies", error);
  }
}
