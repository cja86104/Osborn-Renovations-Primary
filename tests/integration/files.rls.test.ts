import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getFileUrl, uploadFile, UploadError } from "~/lib/files/upload.server";
import { adminClient, anonClient } from "./support/clients";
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

let sharedPhoto: Awaited<ReturnType<typeof uploadFile>>;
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
  sharedPdf = (await uploadFile(officeCtx, { bytes: PDF, originalName: "care-guide.pdf", jobId: jobA, audience: "job_shared_homeowner" })).fileId;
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
    const derivative = sharedPhoto.derivatives[0]?.id ?? "";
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
  it("field roles cannot publish to the public website bucket", async () => {
    await expect(
      uploadFile(await ctxFor(crew), { bytes: photo, originalName: "x.jpg", jobId: null, audience: "staff", publishToSite: true }),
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

async function expectStorageDenied(identity: TestIdentity, fileId: string) {
  const client = await signInAs(identity);
  const { error } = await client.storage.from("private-files").download(`${fileId}/original`);
  expect(error).not.toBeNull();
}

describe("named grants to a homeowner", () => {
  let grantedPhoto: Awaited<ReturnType<typeof uploadFile>>;
  let pricedContract: string;
  beforeAll(async () => {
    const officeCtx = await ctxFor(office);
    grantedPhoto = await uploadFile(officeCtx, {
      bytes: photo, originalName: "tile.jpg", jobId: jobA, audience: "named_users", grants: [{ userId: homeownerA.id }],
    });
    pricedContract = (await uploadFile(officeCtx, {
      bytes: PDF, originalName: "contract.pdf", jobId: jobA, audience: "named_users", grants: [{ userId: homeownerA.id }],
      documentKind: "contract",
    })).fileId;
  });

  it("give the homeowner the photo's derivative", async () => {
    expect(await getFileUrl(await ctxFor(homeownerA), grantedPhoto.derivatives[0]?.id ?? "")).not.toBeNull();
  });
  it("never give the homeowner the original photo, by app or by direct storage request", async () => {
    await expectUnreadable(homeownerA, grantedPhoto.fileId);
    await expectStorageDenied(homeownerA, grantedPhoto.fileId);
  });
  it("give the homeowner a priced contract shared only with them", async () => {
    expect(await getFileUrl(await ctxFor(homeownerA), pricedContract)).not.toBeNull();
    const client = await signInAs(homeownerA);
    expect((await client.storage.from("private-files").download(`${pricedContract}/original`)).error).toBeNull();
  });
  it("keep that contract from the crew and every trade on the same job", async () => {
    await expectUnreadable(crew, pricedContract);
    await expectUnreadable(plumber, pricedContract, plumbing);
    await expectUnreadable(electrician, pricedContract, electric);
    for (const person of [crew, plumber, electrician]) await expectStorageDenied(person, pricedContract);
  });
  it("keep that contract from the other homeowner", async () => {
    await expectUnreadable(homeownerB, pricedContract);
  });
  it("record the contract as a priced document", async () => {
    const { data, error } = await adminClient().from("files").select("document_kind, audience").eq("id", pricedContract).single();
    if (error !== null) throw new Error(error.message);
    expect(data).toEqual({ document_kind: "contract", audience: "named_users" });
  });
});

describe("priced documents are shared with named people only", () => {
  const audiences = ["job_shared_homeowner", "job_team", "staff"] as const;
  it("the upload refuses a priced document under any other audience", async () => {
    const officeCtx = await ctxFor(office);
    for (const kind of ["contract", "estimate", "change_order", "invoice", "bid"] as const) {
      for (const audience of audiences) {
        await expect(
          uploadFile(officeCtx, { bytes: PDF, originalName: `${kind}.pdf`, jobId: jobA, audience, documentKind: kind }),
        ).rejects.toMatchObject({ code: "not_allowed" });
      }
    }
  });
  it("the database refuses one even when the app is bypassed", async () => {
    const officeClient = await signInAs(office);
    for (const audience of audiences) {
      const id = crypto.randomUUID();
      const row = await officeClient.from("files").insert({
        id, bucket: "private-files", path: `${id}/original`, job_id: jobA, audience, status: "pending",
        mime_type: "application/pdf", byte_size: PDF.length, sha256: "0".repeat(64), uploaded_by: office.id, document_kind: "estimate",
      });
      expect(row.error?.code).toBe("23514");
    }
  });
  it("a priced document can't be published to the website", async () => {
    await expect(
      uploadFile(await ctxFor(office), { bytes: photo, originalName: "bid.jpg", jobId: null, audience: "staff", publishToSite: true, documentKind: "bid" }),
    ).rejects.toMatchObject({ code: "not_allowed" });
  });
});

describe("named grants end when job access ends", () => {
  let jobC: string;
  let crewC: TestIdentity;
  let plumberC: TestIdentity;
  let plumbingC: string;
  let grantedToCrew: string;
  let grantedToCompany: string;
  beforeAll(async () => {
    jobC = await createJob("Files Test Job C");
    crewC = await createIdentity({ role: "crew" });
    plumbingC = await createSubCompany("Removal Plumbing Co", "Plumbing");
    plumberC = await createIdentity({ role: "sub", subCompanyId: plumbingC });
    await addMemberAsFixture(jobC, crewC.id);
    await addMemberAsFixture(jobC, plumberC.id);
    const officeCtx = await ctxFor(office);
    grantedToCrew = (await uploadFile(officeCtx, {
      bytes: PDF, originalName: "punch-list.pdf", jobId: jobC, audience: "named_users", grants: [{ userId: crewC.id }],
    })).fileId;
    grantedToCompany = (await uploadFile(officeCtx, {
      bytes: PDF, originalName: "plumbing-bid-c.pdf", jobId: jobC, audience: "named_users", grants: [{ subCompanyId: plumbingC }],
    })).fileId;
  });
  afterAll(async () => {
    await removeTestFiles([jobC]);
  });

  it("a person granted a file reads it while on the job", async () => {
    expect(await getFileUrl(await ctxFor(crewC), grantedToCrew)).not.toBeNull();
    expect(await getFileUrl(await ctxFor(plumberC, plumbingC), grantedToCompany)).not.toBeNull();
  });
  it("a person removed from the job loses their named file, by app and by storage", async () => {
    const officeClient = await signInAs(office);
    expect((await officeClient.rpc("remove_job_member", { p_job: jobC, p_user: crewC.id })).error).toBeNull();
    await expectUnreadable(crewC, grantedToCrew);
    await expectStorageDenied(crewC, grantedToCrew);
  });
  it("a sub company loses its named file once its last member leaves the job", async () => {
    const officeClient = await signInAs(office);
    expect((await officeClient.rpc("remove_job_member", { p_job: jobC, p_user: plumberC.id })).error).toBeNull();
    await expectUnreadable(plumberC, grantedToCompany, plumbingC);
    await expectStorageDenied(plumberC, grantedToCompany);
  });
});

describe("the public website bucket", () => {
  let published: Awaited<ReturnType<typeof uploadFile>>;
  beforeAll(async () => {
    const tagged = await sharp(photo).withExif({ IFD0: { Copyright: "Osborn test camera" } }).jpeg().toBuffer();
    expect((await sharp(tagged).metadata()).exif).toBeDefined();
    published = await uploadFile(await ctxFor(office), {
      bytes: tagged, originalName: "showcase.jpg", jobId: null, audience: "staff", publishToSite: true,
    });
  });
  afterAll(async () => {
    const admin = adminClient();
    const ids = [published.fileId, ...published.derivatives.map((d) => d.id)];
    const { data } = await admin.from("files").select("bucket, path").in("id", ids);
    for (const row of data ?? []) await admin.storage.from(row.bucket).remove([row.path]);
    await admin.from("files").delete().eq("id", published.fileId);
  });

  it("keeps the original private and publishes only metadata-free derivatives", async () => {
    const admin = adminClient();
    const { data } = await admin.from("files").select("id, bucket, variant").in("id", [published.fileId, ...published.derivatives.map((d) => d.id)]);
    const rows = data ?? [];
    expect(rows.find((r) => r.id === published.fileId)?.bucket).toBe("private-files");
    expect(rows.filter((r) => r.bucket === "public-site").map((r) => r.variant).sort()).toEqual(["w1600", "w400"]);
    const site = anonClient().storage.from("public-site");
    const original = await fetch(site.getPublicUrl(`${published.fileId}/original`).data.publicUrl);
    expect(original.ok).toBe(false);
    const first = published.derivatives[0];
    expect(first).toBeDefined();
    const shown = await fetch(site.getPublicUrl(`${first?.id ?? ""}/${first?.variant ?? ""}`).data.publicUrl);
    expect(shown.ok).toBe(true);
    const meta = await sharp(Buffer.from(await shown.arrayBuffer())).metadata();
    expect(meta.exif).toBeUndefined();
  });
  it("staff get a working link to the published copy", async () => {
    const first = published.derivatives[0];
    const url = await getFileUrl(await ctxFor(office), first?.id ?? "");
    expect(url).not.toBeNull();
    expect((await fetch(url ?? "")).ok).toBe(true);
  });
  it("refuses to publish a job's photo, a PDF or a restricted audience", async () => {
    const officeCtx = await ctxFor(office);
    await expect(
      uploadFile(officeCtx, { bytes: photo, originalName: "x.jpg", jobId: jobA, audience: "job_team", publishToSite: true }),
    ).rejects.toMatchObject({ code: "not_allowed" });
    await expect(
      uploadFile(officeCtx, { bytes: PDF, originalName: "x.pdf", jobId: null, audience: "staff", publishToSite: true }),
    ).rejects.toMatchObject({ code: "not_allowed" });
    await expect(
      uploadFile(officeCtx, { bytes: photo, originalName: "x.jpg", jobId: null, audience: "named_users", publishToSite: true, grants: [{ userId: homeownerA.id }] }),
    ).rejects.toMatchObject({ code: "not_allowed" });
  });
  it("the database refuses an original in the public bucket, even from office", async () => {
    const officeClient = await signInAs(office);
    const id = crypto.randomUUID();
    const row = await officeClient.from("files").insert({
      id, bucket: "public-site", path: `${id}/original`, job_id: null, audience: "staff", status: "pending",
      mime_type: "image/jpeg", byte_size: photo.length, sha256: "0".repeat(64), uploaded_by: office.id,
    });
    expect(row.error?.code).toBe("23514");
    const stored = await officeClient.storage.from("public-site").upload(`${id}/original`, photo, { contentType: "image/jpeg" });
    expect(stored.error).not.toBeNull();
  });
});
