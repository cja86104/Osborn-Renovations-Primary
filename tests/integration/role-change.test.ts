import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { getTestEnv } from "./support/env";
import {
  addMemberAsFixture,
  createIdentity,
  createJob,
  disposeIdentities,
  signInAs,
  type TestIdentity,
} from "./support/identities";

let owner: TestIdentity;
let lead: TestIdentity;
let crew: TestIdentity;
let promoted: TestIdentity;
let jobA: string;
let jobB: string;

async function activeRoles(userId: string): Promise<{ job_id: string; job_role: string }[]> {
  const { data, error } = await adminClient()
    .from("job_members")
    .select("job_id, job_role")
    .eq("user_id", userId)
    .is("removed_at", null);
  if (error !== null) throw new Error(error.message);
  return data;
}

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner" });
  lead = await createIdentity({ role: "crew_lead", displayName: "Demoted Lead" });
  crew = await createIdentity({ role: "crew" });
  promoted = await createIdentity({ role: "crew" });
  jobA = await createJob("Role Change Job A");
  jobB = await createJob("Role Change Job B");
  for (const person of [lead, crew, promoted]) await addMemberAsFixture(jobA, person.id);
  await addMemberAsFixture(jobB, lead.id);
  const phone = await (await signInAs(lead)).from("profile_contacts").update({ phone: "717-555-0142" }).eq("profile_id", lead.id);
  if (phone.error !== null) throw new Error(phone.error.message);
});

afterAll(async () => {
  await disposeIdentities();
});

describe("a staff role change carries into every active job", () => {
  it("a demoted crew lead is crew on every job at once, and the crew no longer get their phone", async () => {
    const crewClient = await signInAs(crew);
    const before = (await crewClient.rpc("job_contacts", { p_job: jobA })).data ?? [];
    expect(before.find((c) => c.user_id === lead.id)?.phone).toBe("717-555-0142");

    const ownerClient = await signInAs(owner);
    expect((await ownerClient.rpc("set_user_role", { p_user: lead.id, p_role: "crew" })).error).toBeNull();

    expect((await activeRoles(lead.id)).map((m) => m.job_role)).toEqual(["crew", "crew"]);
    const after = (await crewClient.rpc("job_contacts", { p_job: jobA })).data ?? [];
    const row = after.find((c) => c.user_id === lead.id);
    expect(row?.job_role).toBe("crew");
    expect(row?.phone ?? null).toBeNull();
  });

  it("a promoted crew member is the lead on their jobs", async () => {
    const ownerClient = await signInAs(owner);
    expect((await ownerClient.rpc("set_user_role", { p_user: crew.id, p_role: "crew_lead" })).error).toBeNull();
    expect((await activeRoles(crew.id)).map((m) => m.job_role)).toEqual(["crew_lead"]);
  });

  it("someone moved to office leaves their job memberships, since office already sees every job", async () => {
    const ownerClient = await signInAs(owner);
    expect((await ownerClient.rpc("set_user_role", { p_user: promoted.id, p_role: "office" })).error).toBeNull();
    expect(await activeRoles(promoted.id)).toEqual([]);
    const { data } = await adminClient().from("job_members").select("removed_by").eq("user_id", promoted.id);
    expect(data?.[0]?.removed_by).toBe(owner.id);
  });
});
