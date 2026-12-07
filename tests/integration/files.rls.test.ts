import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getFileUrl, uploadFile, UploadError } from "~/lib/files/upload.server";
import { anonClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { ctxFor } from "./support/ctx";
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
import { removeTestFiles } from "./support/files";

const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");
let photo: Buffer;

let office: TestIdentity;
let crew: TestIdentity;
let unassignedCrew: TestIdentity;
let homeownerA: TestIdentity;
let homeownerB: TestIdentity;
let plumber: TestIdentity;
let electrician: TestIdentity;
let plumbing: string;
let electric: string;
let jobA: string;
let jobB: string;

let sharedPhoto: { fileId: string; derivativeIds: string[] };
let sharedPdf: string;
let teamPdf: string;
let staffPdf: string;
let plumbingPdf: string;
let jobBSharedPdf: string;

async function expectUnreadable(identity: TestIdentity, fileId: string, subCompanyId: string | null = null) {
  expect(await getFileUrl(await ctxFor(identity, subCompanyId), fileId)).toBeNull();
}

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#a08060" } }).jpeg().toBuffer();
  office = await createIdentity({ role: "office" });
  crew = await createIdentity({ role: "crew" });
  unassignedCrew = await createIdentity({ role: "crew" });
  homeownerA = await createIdentity({ role: "homeowner" });
  homeownerB = await createIdentity({ role: "homeowner" });
  plumbing = await createSubCompany("Test Plumbing Co", "Plumbing");
  electric = await createSubCompany("Test Electric Co", "Electrical");
  plumber = await createIdentity({ role: "sub", subCompanyId: plumbing });
  electrician = await createIdentity({ role: "sub", subCompanyId: electric });
  jobA = await createJob("Files Test Job A");
  jobB = await createJob("Files Test Job B");
  for (const person of [crew, homeownerA, plumber, electrician]) await addMemberAsFixture(jobA, person.id);
  await addMemberAsFixture(jobB, homeownerB.id);

  const officeCtx = await ctxFor(office);
  sharedPhoto = await uploadFile(officeCtx, { bytes: photo, originalName: "kitchen.jpg", jobId: jobA, audience: "job_shared_homeowner" });
  sharedPdf = (await uploadFile(officeCtx, { bytes: PDF, originalName: "contract.pdf", jobId: jobA, audience: "job_shared_homeowner" })).fileId;
  teamPdf = (await uploadFile(officeCtx, { bytes: PDF, originalName: "plans.pdf", jobId: jobA, audience: "job_team" })).fileId;
  staffPdf = (await uploadFile(officeCtx, { bytes: PDF, originalName: "costs.pdf", jobId: jobA, audience: "staff" })).fileId;
  plumbingPdf = (await uploadFile(officeCtx, {
    bytes: PDF, originalName: "plumbing-bid.pdf", jobId: jobA, audience: "named_users", grants: [{ subCompanyId: plumbing }],
  })).fileId;
  jobBSharedPdf = (await uploadFile(officeCtx, { bytes: PDF, originalName: "b.pdf", jobId: jobB, audience: "job_shared_homeowner" })).fileId;
});

afterAll(async () => {
  await removeTestFiles([jobA, jobB]);
  await disposeIdentities();
});

describe("subs see only their own company's paperwork", () => {
  it("the plumber opens the bid shared with their company", async () => {
    expect(await getFileUrl(await ctxFor(plumber, plumbing), plumbingPdf)).not.toBeNull();
  });
  it("the electrician on the same job cannot", async () => {
    await expectUnreadable(electrician, plumbingPdf, electric);
  });
  it("the electrician cannot fetch the object path directly either", async () => {
    const client = await signInAs(electrician);
    const { error } = await client.storage.from("private-files").download(`${plumbingPdf}/original`);
    expect(error).not.toBeNull();
  });
});

describe("homeowners", () => {
  it("get a link to a shared photo's derivative", async () => {
    const derivative = sharedPhoto.derivativeIds[0] ?? "";
    expect(await getFileUrl(await ctxFor(homeownerA), derivative)).not.toBeNull();
  });
  it("never get the original photo, by app or by direct storage request", async () => {
    await expectUnreadable(homeownerA, sharedPhoto.fileId);
    const client = await signInAs(homeownerA);
    const { error } = await client.storage.from("private-files").download(`${sharedPhoto.fileId}/original`);
    expect(error).not.toBeNull();
  });
  it("get a shared PDF", async () => {
    expect(await getFileUrl(await ctxFor(homeownerA), sharedPdf)).not.toBeNull();
  });
  it("cannot read staff or job-team files", async () => {
    await expectUnreadable(homeownerA, staffPdf);
    await expectUnreadable(homeownerA, teamPdf);
  });
  it("cannot read another job's shared files", async () => {
    await expectUnreadable(homeownerA, jobBSharedPdf);
  });
  it("cannot upload in Phase 1", async () => {
    await expect(
      uploadFile(await ctxFor(homeownerA), { bytes: PDF, originalName: "x.pdf", jobId: jobA, audience: "job_shared_homeowner" }),
    ).rejects.toMatchObject({ code: "not_allowed" });
  });
});

describe("crew", () => {
  it("assigned crew read job-team files", async () => {
    expect(await getFileUrl(await ctxFor(crew), teamPdf)).not.toBeNull();
  });
  it("unassigned crew cannot read job-team files", async () => {
    await expectUnreadable(unassignedCrew, teamPdf);
  });
  it("crew can upload to their own job", async () => {
    const result = await uploadFile(await ctxFor(crew), { bytes: PDF, originalName: "log.pdf", jobId: jobA, audience: "job_team" });
    expect(result.fileId).toMatch(/^[0-9a-f-]{36}$/);
  });
  it("crew cannot upload to a job they are not on", async () => {
    await expect(
      uploadFile(await ctxFor(crew), { bytes: PDF, originalName: "x.pdf", jobId: jobB, audience: "job_team" }),
    ).rejects.toBeInstanceOf(UploadError);
  });
  it("field roles cannot write to the public website bucket", async () => {
    await expect(
      uploadFile(await ctxFor(crew), { bytes: photo, originalName: "x.jpg", jobId: jobA, audience: "job_team", bucket: "public-site" }),
    ).rejects.toMatchObject({ code: "not_allowed" });
  });
});

describe("storage edges", () => {
  it("anonymous visitors cannot download private files", async () => {
    const { error } = await anonClient().storage.from("private-files").download(`${sharedPdf}/original`);
    expect(error).not.toBeNull();
  });
  it("a file whose upload never finished is invisible to job members", async () => {
    const officeClient = await signInAs(office);
    const id = crypto.randomUUID();
    const pending = await officeClient.from("files").insert({
      id, bucket: "private-files", path: `${id}/original`, job_id: jobA, audience: "job_team", status: "pending",
      mime_type: "application/pdf", byte_size: PDF.length, sha256: "0".repeat(64), uploaded_by: office.id,
    });
    expect(pending.error).toBeNull();
    const crewClient = await signInAs(crew);
    expect((await crewClient.from("files").select("id").eq("id", id)).data ?? []).toHaveLength(0);
  });
  it("rejects a file whose contents aren't an allowed type", async () => {
    await expect(
      uploadFile(await ctxFor(office), { bytes: Buffer.from("<html>"), originalName: "x.jpg", jobId: jobA, audience: "job_team" }),
    ).rejects.toMatchObject({ code: "unsupported_type" });
  });
});
