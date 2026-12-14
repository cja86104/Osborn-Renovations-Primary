import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { updateJob } from "~/lib/jobs.server";
import { adminClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { ctxFor } from "./support/ctx";
import { getTestEnv } from "./support/env";
import {
  addMemberAsFixture,
  createIdentity,
  createJob,
  createSubCompany,
  disposeIdentities,
  jobSite,
  signInAs,
  trackJob,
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

describe("job site (0018)", () => {
  it("office updates a job's address through its property (0024)", async () => {
    const site = {
      address_line1: "214 Walnut St",
      address_line2: null,
      city: "Carlisle",
      region: "PA",
      postal_code: "17013",
      site_lat: 40.2015,
      site_lng: -77.1889,
      site_pin_source: "hand" as const,
    };
    // The job panel's save (save_job, 0028); a job's house is never written through the job row (0029).
    const current = await adminClient().from("jobs").select("name, status").eq("id", jobA).single();
    if (current.error !== null) throw new Error(current.error.message);
    await updateJob(await ctxFor(office), jobA, {
      name: current.data.name,
      status: current.data.status,
      ...site,
      workDetails: "Gut the hall bath",
      crewNotes: "Lockbox 4417",
    });
    const job = await adminClient().from("jobs").select("property_id, work_details").eq("id", jobA).single();
    expect(job.data?.property_id).not.toBeNull();
    // Work details and crew notes save with the rest of the job (0033).
    expect(job.data?.work_details).toBe("Gut the hall bath");
    const notes = await adminClient().from("job_crew_notes").select("body").eq("job_id", jobA).single();
    expect(notes.data?.body).toBe("Lockbox 4417");
    const stored = await jobSite(jobA);
    expect(stored).toEqual(site);
  });

  it("job members cannot read the job's property, and crew cannot change it", async () => {
    const stored = await adminClient().from("jobs").select("property_id").eq("id", jobA).single();
    const propertyId = stored.data?.property_id ?? null;
    expect(propertyId).not.toBeNull();
    for (const person of [homeowner, crew]) {
      const client = await signInAs(person);
      expect((await client.from("properties").select("id")).data ?? []).toHaveLength(0);
      const { data } = await client.from("properties").update({ city: "Elsewhere" }).eq("id", propertyId ?? "").select("id");
      expect(data ?? []).toHaveLength(0);
    }
    expect((await jobSite(jobA)).city).toBe("Carlisle");
  });

  it("office cannot delete a job that has had members", async () => {
    const { error } = await (await signInAs(office)).rpc("delete_job", { p_job: jobA });
    expect(error?.code).toBe("22023");
  });

  it("office deletes an empty pre-construction job", async () => {
    const officeClient = await signInAs(office);
    const created = await officeClient.from("jobs").insert({ name: "Delete Me Job" }).select("id").single();
    expect(created.error).toBeNull();
    const id = created.data?.id ?? "";
    trackJob(id);
    const { error } = await officeClient.rpc("delete_job", { p_job: id });
    expect(error).toBeNull();
    expect((await officeClient.from("jobs").select("id").eq("id", id)).data).toHaveLength(0);
  });
});
