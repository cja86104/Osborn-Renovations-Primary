import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { AppRole } from "~/lib/auth/roles";
import type { Database } from "~/lib/database.types";
import { adminClient, type TestClient } from "./clients";
import { getTestEnv } from "./env";

export type TestIdentity = { id: string; email: string; password: string; role: AppRole };

const createdUsers: string[] = [];
const createdSubCompanies: string[] = [];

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
  const env = getTestEnv();
  const client = createClient<Database>(env.url, env.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await client.auth.signInWithPassword({ email: identity.email, password: identity.password });
  if (error !== null) fail(`signInAs ${identity.role}`, error);
  return client;
}

/** Deletes every user and sub company this process created (profiles cascade from auth users). */
export async function disposeIdentities(): Promise<void> {
  const admin = adminClient();
  for (const id of createdUsers.splice(0)) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error !== null) fail(`disposeIdentities user ${id}`, error);
  }
  if (createdSubCompanies.length > 0) {
    const { error } = await admin.from("sub_companies").delete().in("id", createdSubCompanies.splice(0));
    if (error !== null) fail("disposeIdentities sub companies", error);
  }
}
