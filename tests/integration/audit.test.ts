import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createInvitationToken } from "~/lib/auth/tokens.server";
import { adminClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { getTestEnv } from "./support/env";
import { createIdentity, disposeIdentities, signInAs, type TestIdentity } from "./support/identities";

let owner: TestIdentity;
let crew: TestIdentity;
let office: TestIdentity;
const createdRates: string[] = [];

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner" });
  crew = await createIdentity({ role: "crew" });
  office = await createIdentity({ role: "office" });
});

afterAll(async () => {
  const failures: string[] = [];
  if (createdRates.length > 0) {
    const removed = await adminClient().from("labor_rates").delete().in("id", createdRates);
    if (removed.error !== null) failures.push(`remove rates: ${removed.error.message}`);
  }
  try {
    await disposeIdentities();
  } catch (error) {
    failures.push(`remove identities: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (failures.length > 0) throw new Error(`Cleanup failed:\n${failures.join("\n")}`);
});

async function credentialEntries(userId: string, credential: "password" | "email") {
  const { data, error } = await adminClient()
    .from("audit_log")
    .select("actor_type, actor_id, row_id, before, after")
    .eq("table_name", "auth.users")
    .eq("row_id", userId)
    .eq("after->>credential", credential);
  if (error !== null) throw new Error(error.message);
  return data;
}

describe("audit log", () => {
  it("records a role change with the actor and the before/after role", async () => {
    const client = await signInAs(owner);
    expect((await client.rpc("set_user_role", { p_user: crew.id, p_role: "crew_lead" })).error).toBeNull();
    const { data, error } = await client
      .from("audit_log")
      .select("actor_type, actor_id, action, before, after")
      .eq("table_name", "profiles")
      .eq("row_id", crew.id)
      .eq("action", "update")
      .order("id", { ascending: false })
      .limit(1);
    expect(error).toBeNull();
    const row = data?.[0];
    expect(row?.actor_type).toBe("user");
    expect(row?.actor_id).toBe(owner.id);
    expect(row?.before).toMatchObject({ role: "crew" });
    expect(row?.after).toMatchObject({ role: "crew_lead" });
  });

  it("never stores an invitation's token hash", async () => {
    const client = await signInAs(owner);
    const { tokenHash } = createInvitationToken();
    const created = await client.rpc("create_invitation", {
      p_email: `a-${crypto.randomUUID()}@example.test`,
      p_display_name: "Audited Person",
      p_role: "office",
      p_token_hash: tokenHash,
      p_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    expect(created.error).toBeNull();
    const { data } = await adminClient()
      .from("audit_log")
      .select("after")
      .eq("table_name", "invitations")
      .eq("row_id", created.data ?? "")
      .single();
    expect(data?.after).not.toHaveProperty("token_hash");
    expect(JSON.stringify(data?.after)).not.toContain(tokenHash);
  });

  it("only the owner can read it", async () => {
    const client = await signInAs(crew);
    const { data, error } = await client.from("audit_log").select("id").limit(1);
    expect(error).toBeNull();
    expect(data).toHaveLength(0);
  });

  it("cannot be changed or deleted by a signed-in owner", async () => {
    const client = await signInAs(owner);
    expect((await client.from("audit_log").update({ action: "delete" }).eq("row_id", crew.id)).error?.code).toBe("42501");
    expect((await client.from("audit_log").delete().eq("row_id", crew.id)).error?.code).toBe("42501");
  });

  it("cannot be written directly even with the secret key", async () => {
    const forged = await adminClient()
      .from("audit_log")
      .insert({ actor_type: "user", actor_id: owner.id, table_name: "profiles", row_id: crew.id, action: "update" });
    expect(forged.error?.code).toBe("42501");
  });

  it("still records a change made with the secret key, through the trigger", async () => {
    const day = String(1 + Math.floor(Math.random() * 27)).padStart(2, "0");
    const { data, error } = await adminClient()
      .from("labor_rates")
      .insert({ role: "crew", rate_cents_per_hour: 4242, effective_from: `2197-06-${day}` })
      .select("id")
      .single();
    if (error !== null) throw new Error(error.message);
    createdRates.push(data.id);
    const entries = await adminClient().from("audit_log").select("actor_type, action").eq("table_name", "labor_rates").eq("row_id", data.id);
    expect(entries.data).toEqual([{ actor_type: "system", action: "insert" }]);
  });

  it("records a password change with who and when, never the password or its hash", async () => {
    const client = await signInAs(office);
    const newPassword = `Changed-${crypto.randomUUID()}`;
    expect((await client.auth.updateUser({ password: newPassword })).error).toBeNull();
    const entries = await credentialEntries(office.id, "password");
    expect(entries).toHaveLength(1);
    // Supabase Auth writes the change on its own connection, so the entry names the account (row_id) and the time;
    // there is no signed-in actor at that boundary.
    expect(entries[0]).toMatchObject({ row_id: office.id, before: null, after: { credential: "password" } });
    expect(JSON.stringify(entries)).not.toContain(newPassword);
    expect(JSON.stringify(entries)).not.toMatch(/\$2[aby]\$/);
  });

  it("records nothing when a password change fails", async () => {
    const client = await signInAs(office);
    const before = (await credentialEntries(office.id, "password")).length;
    expect((await client.auth.updateUser({ password: "abc" })).error).not.toBeNull();
    expect(await credentialEntries(office.id, "password")).toHaveLength(before);
  });

  it("records a login email change without the address, and the contact email follows it", async () => {
    const newEmail = `moved-${crypto.randomUUID()}@example.test`;
    const changed = await adminClient().auth.admin.updateUserById(crew.id, { email: newEmail, email_confirm: true });
    expect(changed.error).toBeNull();
    const entries = await credentialEntries(crew.id, "email");
    expect(entries).toHaveLength(1);
    expect(JSON.stringify(entries)).not.toContain("example.test");
    const contact = await adminClient().from("profile_contacts").select("email").eq("profile_id", crew.id).single();
    expect(contact.data?.email).toBe(newEmail);
  });

  it("keeps the history of a person's notification preferences", async () => {
    const client = await signInAs(crew);
    const inserted = await client.from("notification_prefs").insert({ user_id: crew.id, kind: "job_assigned", in_app: true, email: true });
    expect(inserted.error).toBeNull();
    const turnedOff = await client.from("notification_prefs").update({ in_app: false }).eq("user_id", crew.id).eq("kind", "job_assigned").select("kind");
    expect(turnedOff.data).toHaveLength(1);
    const { data } = await adminClient()
      .from("audit_log")
      .select("actor_id, action, before, after")
      .eq("table_name", "notification_prefs")
      .eq("row_id", `${crew.id}:job_assigned`)
      .order("id");
    expect(data?.map((r) => r.action)).toEqual(["insert", "update"]);
    expect(data?.[0]?.actor_id).toBe(crew.id);
    expect(data?.[1]?.before).toMatchObject({ in_app: true });
    expect(data?.[1]?.after).toMatchObject({ in_app: false });
  });

  it("cannot be changed or deleted even with the secret key", async () => {
    const admin = adminClient();
    expect((await admin.from("audit_log").update({ action: "delete" }).eq("row_id", crew.id)).error?.code).toBe("42501");
    expect((await admin.from("audit_log").delete().eq("row_id", crew.id)).error?.code).toBe("42501");
  });
});
