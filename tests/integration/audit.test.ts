import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createInvitationToken } from "~/lib/auth/tokens.server";
import { adminClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { getTestEnv } from "./support/env";
import { createIdentity, disposeIdentities, signInAs, type TestIdentity } from "./support/identities";

let owner: TestIdentity;
let crew: TestIdentity;

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner" });
  crew = await createIdentity({ role: "crew" });
});

afterAll(async () => {
  await disposeIdentities();
});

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

  it("cannot be changed or deleted even with the secret key", async () => {
    const admin = adminClient();
    expect((await admin.from("audit_log").update({ action: "delete" }).eq("row_id", crew.id)).error?.code).toBe("42501");
    expect((await admin.from("audit_log").delete().eq("row_id", crew.id)).error?.code).toBe("42501");
  });
});
