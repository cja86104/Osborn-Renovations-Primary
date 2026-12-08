// Owner and office can remove a trade partner company and add it back (Chris, 8 Dec 2026). "Inactive" only means
// "not used for a project" and changes nothing; "removed" cuts everyone at the company off until it is added back.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createInvitationToken } from "~/lib/auth/tokens.server";
import { adminClient, type TestClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { getTestEnv } from "./support/env";
import {
  addMemberAsFixture,
  createIdentity,
  createJob,
  createSubCompany,
  disposeIdentities,
  signInAs,
  type TestIdentity,
} from "./support/identities";

let owner: TestIdentity;
let office: TestIdentity;
let crew: TestIdentity;
let plumber: TestIdentity;
let company: string;
let job: string;
let plumberClient: TestClient;

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner" });
  office = await createIdentity({ role: "office" });
  crew = await createIdentity({ role: "crew" });
  company = await createSubCompany("Removal Test Plumbing", "Plumbing");
  plumber = await createIdentity({ role: "sub", subCompanyId: company });
  job = await createJob("Sub Removal Job");
  await addMemberAsFixture(job, plumber.id);
  plumberClient = await signInAs(plumber);
});

afterAll(async () => {
  await adminClient().from("invitations").delete().like("email", "removal-%@example.test");
  await disposeIdentities();
});

async function setStatus(client: TestClient, status: "active" | "inactive" | "removed"): Promise<number> {
  const { data, error } = await client.from("sub_companies").update({ status }).eq("id", company).select("id");
  if (error !== null) throw new Error(error.message);
  return data.length;
}

async function plumberSeesJob(): Promise<boolean> {
  const { data, error } = await plumberClient.from("jobs").select("id").eq("id", job);
  if (error !== null) throw new Error(error.message);
  return data.length === 1;
}

async function inviteToCompany() {
  return (await signInAs(owner)).rpc("create_invitation", {
    p_email: `removal-${crypto.randomUUID()}@example.test`,
    p_display_name: "New Plumber",
    p_role: "sub",
    p_token_hash: createInvitationToken().tokenHash,
    p_expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    p_job: job,
    p_sub_company: company,
  });
}

describe("removing a trade partner company", () => {
  it("inactive keeps the company's access", async () => {
    expect(await setStatus(await signInAs(office), "inactive")).toBe(1);
    expect(await plumberSeesJob()).toBe(true);
  });
  it("office can remove the company, and its people lose their jobs and company record", async () => {
    expect(await setStatus(await signInAs(office), "removed")).toBe(1);
    expect(await plumberSeesJob()).toBe(false);
    const { data } = await plumberClient.from("sub_companies").select("id");
    expect(data).toEqual([]);
  });
  it("the app is told so it can sign them out as inactive", async () => {
    const { data, error } = await plumberClient.rpc("my_account");
    expect(error).toBeNull();
    expect(data).toEqual([expect.objectContaining({ id: plumber.id, sub_company_removed: true })]);
  });
  it("nobody can invite into a removed company", async () => {
    expect((await inviteToCompany()).error?.code).toBe("22023");
  });
  it("crew cannot add it back", async () => {
    expect(await setStatus(await signInAs(crew), "active")).toBe(0);
    expect(await plumberSeesJob()).toBe(false);
  });
  it("owner adds it back and its people have their jobs again", async () => {
    expect(await setStatus(await signInAs(owner), "active")).toBe(1);
    expect(await plumberSeesJob()).toBe(true);
    expect((await inviteToCompany()).error).toBeNull();
  });
});
