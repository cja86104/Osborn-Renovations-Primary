import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createInvitationToken } from "~/lib/auth/tokens.server";
import { deliverDue, type OutboundEmail } from "~/lib/outbound/queue.server";
import { adminClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { getTestEnv } from "./support/env";
import { createIdentity, createJob, disposeIdentities, signInAs, type TestIdentity } from "./support/identities";

let owner: TestIdentity;
let job: string;

const inOneWeek = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
const freshEmail = () => `inv-${crypto.randomUUID()}@example.test`;

async function inviteWithEmail(email: string, jobId: string | null, token = createInvitationToken().token) {
  const client = await signInAs(owner);
  return client.rpc("create_invitation_with_email", {
    p_email: email,
    p_display_name: "Invited Person",
    p_role: jobId === null ? "office" : "homeowner",
    p_token: token,
    p_expires_at: inOneWeek(),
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

  it("a refused step leaves the previous invitation valid", async () => {
    const email = freshEmail();
    const first = await inviteWithEmail(email, job);
    expect(first.error).toBeNull();
    const broken = await inviteWithEmail(email, job, "not a token");
    expect(broken.error?.code).toBe("22023");
    const open = await openInvitations(email);
    expect(open.map((o) => o.id)).toEqual([first.data]);
  });
});

describe("the email's link can't be chosen by the person inviting", () => {
  const ORIGIN = "https://www.example.test";

  it("the old call that took a caller-built email (with its link) no longer exists, and nothing changes", async () => {
    const email = freshEmail();
    const first = await inviteWithEmail(email, job);
    expect(first.error).toBeNull();
    const client = await signInAs(owner);
    const old = await client.rpc("create_invitation_with_email", {
      p_email: email,
      p_display_name: "Invited Person",
      p_role: "homeowner",
      p_token: createInvitationToken().token,
      p_expires_at: inOneWeek(),
      p_job: job,
      p_email_payload: { acceptUrl: "https://evil.example.test/invite/x" }, // the removed parameter: a caller-built email
    });
    expect(old.error).not.toBeNull();
    expect((await openInvitations(email)).map((o) => o.id)).toEqual([first.data]);
  });

  it("the queued email holds the token and company details, never a link", async () => {
    const created = await inviteWithEmail(freshEmail(), job);
    expect(created.error).toBeNull();
    const { data, error } = await adminClient()
      .from("outbound_operations")
      .select("payload")
      .eq("operation_key", `invitation:${String(created.data)}`)
      .single();
    if (error !== null) throw new Error(error.message);
    expect(data.payload).not.toHaveProperty("acceptUrl");
    expect(data.payload).toMatchObject({ role: "homeowner", recipientName: "Invited Person" });
  });

  it("the sent email links to this installation's invitation page for exactly that invitation", async () => {
    const { token, tokenHash } = createInvitationToken();
    const created = await inviteWithEmail(freshEmail(), job, token);
    expect(created.error).toBeNull();
    const stored = await adminClient().from("invitations").select("token_hash").eq("id", String(created.data)).single();
    if (stored.error !== null) throw new Error(stored.error.message);
    expect(stored.data.token_hash).toBe(tokenHash);
    expect(createHash("sha256").update(token).digest("hex")).toBe(tokenHash);
    const sent: OutboundEmail[] = [];
    await deliverDue(
      adminClient(),
      { limit: 1, leaseSeconds: 60, keyPrefix: `invitation:${String(created.data)}`, publicOrigin: ORIGIN },
      { send: (message) => { sent.push(message); return Promise.resolve({ providerId: "test" }); } },
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]?.text).toContain(`${ORIGIN}/invite/${token}`);
  });
});
