import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { AppRole } from "~/lib/auth/roles";
import type { Database } from "~/lib/database.types";
import { adminClient, type TestClient } from "./clients";
import { getTestEnv } from "./env";

export type TestIdentity = { id: string; email: string; password: string; role: AppRole };

const createdUsers: string[] = [];
const createdEmails: string[] = [];
const createdSubCompanies: string[] = [];
const createdJobs: string[] = [];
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

export async function createJob(name: string): Promise<string> {
  const { data, error } = await adminClient().from("jobs").insert({ name }).select("id").single();
  if (error !== null) fail("createJob", error);
  createdJobs.push(data.id);
  return data.id;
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
  if (createdJobs.length > 0) {
    const { error } = await admin.from("jobs").delete().in("id", createdJobs.splice(0));
    if (error !== null) fail("disposeIdentities jobs", error);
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
