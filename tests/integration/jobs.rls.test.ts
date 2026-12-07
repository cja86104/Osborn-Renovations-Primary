import { afterAll, beforeAll, describe, expect, it } from "vitest";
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

let office: TestIdentity;
let crewLead: TestIdentity;
let crew: TestIdentity;
let unassignedCrew: TestIdentity;
let homeowner: TestIdentity;
let homeownerB: TestIdentity;
let subA1: TestIdentity;
let subA2: TestIdentity;
let jobA: string;
let jobB: string;

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  office = await createIdentity({ role: "office" });
  crewLead = await createIdentity({ role: "crew_lead" });
  crew = await createIdentity({ role: "crew" });
  unassignedCrew = await createIdentity({ role: "crew" });
  homeowner = await createIdentity({ role: "homeowner" });
  homeownerB = await createIdentity({ role: "homeowner" });
  const plumbing = await createSubCompany("Test Plumbing Co", "Plumbing");
  subA1 = await createIdentity({ role: "sub", subCompanyId: plumbing });
  subA2 = await createIdentity({ role: "sub", subCompanyId: plumbing });
  jobA = await createJob("Test Job A");
  jobB = await createJob("Test Job B");
  for (const person of [crewLead, crew, homeowner, subA1]) await addMemberAsFixture(jobA, person.id);
  await addMemberAsFixture(jobB, homeownerB.id);
  const { error } = await (await signInAs(crewLead)).from("profile_contacts").update({ phone: "717-555-0100" }).eq("profile_id", crewLead.id);
  if (error !== null) throw new Error(error.message);
  const homeownerPhone = await (await signInAs(homeowner)).from("profile_contacts").update({ phone: "717-555-0199" }).eq("profile_id", homeowner.id);
  if (homeownerPhone.error !== null) throw new Error(homeownerPhone.error.message);
});

afterAll(async () => {
  await disposeIdentities();
});

describe("job visibility", () => {
  it("unassigned crew cannot read the job or its members", async () => {
    const client = await signInAs(unassignedCrew);
    expect((await client.from("jobs").select("id").eq("id", jobA)).data ?? []).toHaveLength(0);
    expect((await client.from("job_members").select("id").eq("job_id", jobA)).data ?? []).toHaveLength(0);
  });

  it("assigned crew reads the job and co-members' display names", async () => {
    const client = await signInAs(crew);
    expect((await client.from("jobs").select("id").eq("id", jobA)).data).toHaveLength(1);
    const names = await client.from("profiles").select("id, display_name").eq("id", homeowner.id);
    expect(names.data).toHaveLength(1);
  });

  it("assigned crew cannot read co-members' profile_contacts", async () => {
    const client = await signInAs(crew);
    expect((await client.from("profile_contacts").select("phone").eq("profile_id", crewLead.id)).data ?? []).toHaveLength(0);
  });

  it("crew reads their crew lead's phone through job_contacts but no other member's phone", async () => {
    const client = await signInAs(crew);
    const { data, error } = await client.rpc("job_contacts", { p_job: jobA });
    expect(error).toBeNull();
    const lead = (data ?? []).find((row) => row.user_id === crewLead.id);
    const owner = (data ?? []).find((row) => row.user_id === homeowner.id);
    expect(lead?.phone).toBe("717-555-0100");
    expect(owner).toBeDefined();
    expect(owner?.phone ?? null).toBeNull();
  });

  it("a coworker at the member sub's company sees the job", async () => {
    const coworker = await signInAs(subA2);
    expect((await coworker.from("jobs").select("id").eq("id", jobA)).data).toHaveLength(1);
  });

  it("job_contacts returns nothing to someone not on the job", async () => {
    const outsider = await signInAs(unassignedCrew);
    expect((await outsider.rpc("job_contacts", { p_job: jobA })).data ?? []).toHaveLength(0);
  });

  it("homeowner on job A cannot read job B", async () => {
    const client = await signInAs(homeowner);
    expect((await client.from("jobs").select("id").eq("id", jobB)).data ?? []).toHaveLength(0);
    expect((await client.from("profiles").select("id").eq("id", homeownerB.id)).data ?? []).toHaveLength(0);
  });

  it("a removed member loses access on their next request", async () => {
    const crewClient = await signInAs(crew);
    expect((await crewClient.from("jobs").select("id").eq("id", jobA)).data).toHaveLength(1);
    const officeClient = await signInAs(office);
    expect((await officeClient.rpc("remove_job_member", { p_job: jobA, p_user: crew.id })).error).toBeNull();
    try {
      expect((await crewClient.from("jobs").select("id").eq("id", jobA)).data ?? []).toHaveLength(0);
    } finally {
      expect((await officeClient.rpc("add_job_member", { p_job: jobA, p_user: crew.id })).error).toBeNull();
    }
  });
});

describe("membership changes", () => {
  it("office can add a member", async () => {
    const client = await signInAs(office);
    expect((await client.rpc("add_job_member", { p_job: jobB, p_user: unassignedCrew.id })).error).toBeNull();
    const { data } = await client.from("job_members").select("job_role").eq("job_id", jobB).eq("user_id", unassignedCrew.id).is("removed_at", null);
    expect(data?.[0]?.job_role).toBe("crew");
    await client.rpc("remove_job_member", { p_job: jobB, p_user: unassignedCrew.id });
  });

  it("a crew lead cannot add members", async () => {
    const client = await signInAs(crewLead);
    const { error } = await client.rpc("add_job_member", { p_job: jobA, p_user: unassignedCrew.id });
    expect(error?.code).toBe("42501");
  });

  it("nobody can insert job_members directly", async () => {
    const client = await signInAs(office);
    const { error } = await client.from("job_members").insert({ job_id: jobB, user_id: crew.id, job_role: "crew" });
    expect(error).not.toBeNull();
  });

  it("the job role always follows the profile (a homeowner is never recorded as crew)", async () => {
    const client = await signInAs(office);
    expect((await client.rpc("add_job_member", { p_job: jobB, p_user: homeowner.id })).error).toBeNull();
    const { data } = await client.from("job_members").select("job_role").eq("job_id", jobB).eq("user_id", homeowner.id).is("removed_at", null);
    expect(data?.[0]?.job_role).toBe("homeowner");
    await client.rpc("remove_job_member", { p_job: jobB, p_user: homeowner.id });
  });

  it("office cannot add owner or office users as members", async () => {
    const client = await signInAs(office);
    const { error } = await client.rpc("add_job_member", { p_job: jobA, p_user: office.id });
    expect(error?.code).toBe("22023");
  });
});
