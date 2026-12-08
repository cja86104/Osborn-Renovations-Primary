import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createInvitationToken } from "~/lib/auth/tokens.server";
import type { Json } from "~/lib/database.types";
import { adminClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { getTestEnv } from "./support/env";
import { createIdentity, createJob, disposeIdentities, signInAs, type TestIdentity } from "./support/identities";

let owner: TestIdentity;
let job: string;

const inOneWeek = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
const freshEmail = () => `inv-${crypto.randomUUID()}@example.test`;

function payload(acceptUrl = "https://www.example.test/invite/x"): Json {
  return {
    companyName: "Test Company",
    inviterName: "Owner",
    recipientName: "Invited Person",
    roleLabel: "Homeowner",
    acceptUrl,
    expiresAt: inOneWeek(),
    timezone: "America/New_York",
  };
}

async function inviteWithEmail(email: string, jobId: string | null, emailPayload: Json = payload()) {
  const client = await signInAs(owner);
  return client.rpc("create_invitation_with_email", {
    p_email: email,
    p_display_name: "Invited Person",
    p_role: jobId === null ? "office" : "homeowner",
    p_token_hash: createInvitationToken().tokenHash,
    p_expires_at: inOneWeek(),
    p_email_payload: emailPayload,
    ...(jobId !== null ? { p_job: jobId } : {}),
  });
}

async function openInvitations(email: string) {
  const { data, error } = await adminClient()
    .from("invitations")
    .select("id")
    .eq("email", email)
    .is("redeemed_at", null)
    .is("revoked_at", null);
  if (error !== null) throw error;
  return data;
}

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner" });
  job = await createJob("Invitation Replacement Job");
});

afterAll(async () => {
  await adminClient().from("invitations").delete().like("email", "inv-%@example.test");
  await adminClient().from("outbound_operations").delete().like("recipient", "inv-%@example.test");
  await disposeIdentities();
});

describe("one open invitation per person and job", () => {
  it("the database refuses a second open invitation for the same person and job", async () => {
    const email = freshEmail();
    const admin = adminClient();
    const row = (jobId: string | null) => ({
      email,
      display_name: "Dup",
      intended_role: "homeowner" as const,
      job_id: jobId,
      token_hash: createInvitationToken().tokenHash,
      expires_at: inOneWeek(),
      invited_by: owner.id,
    });
    expect((await admin.from("invitations").insert(row(job))).error).toBeNull();
    expect((await admin.from("invitations").insert(row(job))).error?.code).toBe("23505");
  });

  it("also for staff invitations, which have no job", async () => {
    const email = freshEmail();
    const admin = adminClient();
    const row = () => ({
      email,
      display_name: "Dup",
      intended_role: "office" as const,
      job_id: null,
      token_hash: createInvitationToken().tokenHash,
      expires_at: inOneWeek(),
      invited_by: owner.id,
    });
    expect((await admin.from("invitations").insert(row())).error).toBeNull();
    expect((await admin.from("invitations").insert(row())).error?.code).toBe("23505");
  });

  it("two invitations sent at the same moment both succeed and leave exactly one open", async () => {
    const email = freshEmail();
    const results = await Promise.all([inviteWithEmail(email, job), inviteWithEmail(email, job), inviteWithEmail(email, job)]);
    for (const r of results) expect(r.error).toBeNull();
    expect(await openInvitations(email)).toHaveLength(1);
  });
});

describe("the invitation and its email are one step", () => {
  it("creates the invitation together with its queued email", async () => {
    const email = freshEmail();
    const created = await inviteWithEmail(email, job);
    expect(created.error).toBeNull();
    const { data } = await adminClient()
      .from("outbound_operations")
      .select("recipient, template, status")
      .eq("operation_key", `invitation:${String(created.data)}`)
      .single();
    expect(data).toEqual({ recipient: email, template: "invitation", status: "pending" });
  });

  it("a failed email step leaves the previous invitation valid", async () => {
    const email = freshEmail();
    const first = await inviteWithEmail(email, job);
    expect(first.error).toBeNull();
    const broken = await inviteWithEmail(email, job, { companyName: "Test Company" });
    expect(broken.error?.code).toBe("22023");
    const open = await openInvitations(email);
    expect(open.map((o) => o.id)).toEqual([first.data]);
  });
});
