import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createInvitationToken } from "~/lib/auth/tokens.server";
import { adminClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { getTestEnv } from "./support/env";
import {
  createAuthOnlyUser,
  createIdentity,
  createJob,
  disposeIdentities,
  signInAs,
  type TestIdentity,
} from "./support/identities";
import type { AppRole } from "~/lib/auth/roles";

let owner: TestIdentity;
let office: TestIdentity;
let jobA: string;

const inOneWeek = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

async function invite(
  by: TestIdentity,
  input: { email: string; role: AppRole; jobId?: string | null; expiresAt?: string },
): Promise<{ token: string; tokenHash: string; error: { code: string } | null }> {
  const { token, tokenHash } = createInvitationToken();
  const client = await signInAs(by);
  const { error } = await client.rpc("create_invitation", {
    p_email: input.email,
    p_display_name: "Invited Person",
    p_role: input.role,
    p_token_hash: tokenHash,
    p_expires_at: input.expiresAt ?? inOneWeek(),
    ...(input.jobId !== undefined && input.jobId !== null ? { p_job: input.jobId } : {}),
  });
  return { token, tokenHash, error: error === null ? null : { code: error.code } };
}

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner" });
  office = await createIdentity({ role: "office" });
  jobA = await createJob("Invitation Test Job");
});

afterAll(async () => {
  await disposeIdentities();
});

describe("who can invite whom", () => {
  it("office cannot invite office", async () => {
    const result = await invite(office, { email: `x-${crypto.randomUUID()}@example.test`, role: "office" });
    expect(result.error?.code).toBe("42501");
  });

  it("owner can invite office", async () => {
    const result = await invite(owner, { email: `x-${crypto.randomUUID()}@example.test`, role: "office" });
    expect(result.error).toBeNull();
  });

  it("a homeowner invitation needs a job", async () => {
    const result = await invite(office, { email: `x-${crypto.randomUUID()}@example.test`, role: "homeowner" });
    expect(result.error).not.toBeNull();
  });

  it("the token hash is not readable through the API", async () => {
    const client = await signInAs(owner);
    const { error } = await client.from("invitations").select("token_hash").limit(1);
    expect(error).not.toBeNull();
  });
});

describe("redeeming", () => {
  it("creates the profile with the invited role and the job membership", async () => {
    const invitee = await createAuthOnlyUser();
    const { tokenHash, error } = await invite(office, { email: invitee.email, role: "homeowner", jobId: jobA });
    expect(error).toBeNull();
    const client = await signInAs(invitee);
    const redeemed = await client.rpc("redeem_invitation", { p_token_hash: tokenHash });
    expect(redeemed.error).toBeNull();
    expect(redeemed.data).toBe(jobA);
    const profile = await adminClient().from("profiles").select("role, display_name").eq("id", invitee.id).single();
    expect(profile.data?.role).toBe("homeowner");
    expect((await client.from("jobs").select("id").eq("id", jobA)).data).toHaveLength(1);
  });

  it("refuses a second redeem of the same token", async () => {
    const invitee = await createAuthOnlyUser();
    const { tokenHash } = await invite(office, { email: invitee.email, role: "crew", jobId: jobA });
    const client = await signInAs(invitee);
    expect((await client.rpc("redeem_invitation", { p_token_hash: tokenHash })).error).toBeNull();
    expect((await client.rpc("redeem_invitation", { p_token_hash: tokenHash })).error?.code).toBe("22023");
  });

  it("refuses an expired invitation", async () => {
    const invitee = await createAuthOnlyUser();
    const { tokenHash } = await invite(office, { email: invitee.email, role: "crew", jobId: jobA });
    const expire = await adminClient()
      .from("invitations")
      .update({ expires_at: new Date(Date.now() - 60_000).toISOString() })
      .eq("token_hash", tokenHash);
    expect(expire.error).toBeNull();
    const client = await signInAs(invitee);
    expect((await client.rpc("redeem_invitation", { p_token_hash: tokenHash })).error?.code).toBe("22023");
  });

  it("refuses a revoked invitation", async () => {
    const invitee = await createAuthOnlyUser();
    const { tokenHash } = await invite(office, { email: invitee.email, role: "crew", jobId: jobA });
    const row = await adminClient().from("invitations").select("id").eq("token_hash", tokenHash).single();
    const officeClient = await signInAs(office);
    expect((await officeClient.rpc("revoke_invitation", { p_id: row.data?.id ?? "" })).error).toBeNull();
    const client = await signInAs(invitee);
    expect((await client.rpc("redeem_invitation", { p_token_hash: tokenHash })).error?.code).toBe("22023");
  });

  it("refuses someone signed in with a different email and leaves the invitation open", async () => {
    const intended = `x-${crypto.randomUUID()}@example.test`;
    const { tokenHash } = await invite(office, { email: intended, role: "homeowner", jobId: jobA });
    const stranger = await createAuthOnlyUser();
    const client = await signInAs(stranger);
    expect((await client.rpc("redeem_invitation", { p_token_hash: tokenHash })).error?.code).toBe("42501");
    const row = await adminClient().from("invitations").select("redeemed_at").eq("token_hash", tokenHash).single();
    expect(row.data?.redeemed_at).toBeNull();
    expect((await adminClient().from("profiles").select("id").eq("id", stranger.id)).data ?? []).toHaveLength(0);
  });

  it("a newer invitation to the same person and job supersedes the older one", async () => {
    const invitee = await createAuthOnlyUser();
    const first = await invite(office, { email: invitee.email, role: "crew", jobId: jobA });
    const second = await invite(office, { email: invitee.email, role: "crew", jobId: jobA });
    const client = await signInAs(invitee);
    expect((await client.rpc("redeem_invitation", { p_token_hash: first.tokenHash })).error?.code).toBe("22023");
    expect((await client.rpc("redeem_invitation", { p_token_hash: second.tokenHash })).error).toBeNull();
  });
});
