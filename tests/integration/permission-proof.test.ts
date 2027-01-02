/**
 * Phase 1 permission proof (spec §6.7), plus Phase 2's lead tables and lead photos, staff pay (0037), proposals (0038), contracts (0042–0047), invoices and payments (0049–0051), quick jobs (0053–0054), and messages (0055–0059). Fresh identities for every role sign in and query tables and storage
 * directly. Every refusal is paired with a control that shows the same query returning data for someone who
 * should see it, so a refusal can't pass because the query itself was broken.
 */
import { createHash } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppRole } from "~/lib/auth/roles";
import { createInvitationToken } from "~/lib/auth/tokens.server";
import { getFileUrl, uploadFile } from "~/lib/files/upload.server";
import { adminClient, anonClient, type TestClient } from "./support/clients";
import {
  countersignFixture,
  createContractTemplateFixture,
  disposeContractTemplate,
  homeownerSignsFixture,
  sendContractFixture,
  sendInvoiceFixture,
  wonJobFixture,
  type SentContract,
} from "./support/contracts";
import {
  createKitchenTemplateFixture,
  createLeadFixture,
  createTemplateFixture,
  disposeLeads,
  disposeTemplates,
  estimateWithVersionFixture,
  sendProposalFixture,
} from "./support/leads";
import { ensureCompanySettings } from "./support/company";
import { ctxFor } from "./support/ctx";
import { getTestEnv } from "./support/env";
import { removeTestFiles } from "./support/files";
import { uploadMessageFile } from "./support/messages";
import {
  addMemberAsFixture,
  createAuthOnlyUser,
  createIdentity,
  createJob,
  createSubCompany,
  disposeIdentities,
  signInAs,
  trackJob,
  type TestIdentity,
} from "./support/identities";

const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");

let owner: TestIdentity;
let office: TestIdentity;
let crewLead: TestIdentity;
let crew: TestIdentity;
let unassignedCrew: TestIdentity;
let sub1: TestIdentity;
let sub2: TestIdentity;
let homeowner: TestIdentity;
let roleTarget: TestIdentity;
let sub1Company: string;
let sub2Company: string;
let jobA: string;
let jobB: string;
let jobC: string;
let laborRateId: string | null = null;

const jobs: string[] = [];
const invitedEmails: string[] = [];

type JobFiles = { photo: Awaited<ReturnType<typeof uploadFile>>; sharedPdf: string; teamPdf: string; staffPdf: string };
const filesOn = new Map<string, JobFiles>();
let sub1Bid: string;
let otherJobSharedPdf: string;

function subCompanyOf(identity: TestIdentity): string | null {
  if (identity.id === sub1.id) return sub1Company;
  if (identity.id === sub2.id) return sub2Company;
  return null;
}

function job(jobId: string): JobFiles {
  const found = filesOn.get(jobId);
  if (found === undefined) throw new Error(`No fixture files for job ${jobId}`);
  return found;
}

/** The app's own read path: a signed link, or null when the person may not read the file. */
async function appLink(identity: TestIdentity, fileId: string): Promise<string | null> {
  return getFileUrl(await ctxFor(identity, subCompanyOf(identity)), fileId);
}

/**
 * A direct storage request for the file's stored object, made with the person's own session. It asks storage itself each
 * time (`cacheNonce`): Supabase's download cache hands someone the copy it gave them before, until their sign-in token
 * runs out, without asking again who may read it (Supabase docs, "Authenticated URLs and CDN caching").
 */
async function downloads(identity: TestIdentity, fileId: string): Promise<boolean> {
  const row = await adminClient().from("files").select("bucket, path").eq("id", fileId).single();
  if (row.error !== null) throw new Error(`file ${fileId}: ${row.error.message}`);
  const client = await signInAs(identity);
  return (await client.storage.from(row.data.bucket).download(row.data.path, { cacheNonce: crypto.randomUUID() })).error === null;
}

/** File rows the person can select directly on the given jobs. */
async function visibleFileIds(identity: TestIdentity, jobIds: string[]): Promise<string[]> {
  const client = await signInAs(identity);
  const { data, error } = await client.from("files").select("id").in("job_id", jobIds);
  if (error !== null) throw new Error(`files for ${identity.role}: ${error.message}`);
  return data.map((f) => f.id).sort();
}

async function expectNoAccess(identity: TestIdentity, fileId: string): Promise<void> {
  expect(await appLink(identity, fileId)).toBeNull();
  expect(await downloads(identity, fileId)).toBe(false);
}

async function expectAccess(identity: TestIdentity, fileId: string): Promise<void> {
  expect(await appLink(identity, fileId)).not.toBeNull();
  expect(await downloads(identity, fileId)).toBe(true);
}

async function invite(
  by: TestIdentity,
  role: AppRole,
  options: { email?: string; jobId?: string } = {},
): Promise<{ tokenHash: string; errorCode: string | null }> {
  const email = options.email ?? `p-${crypto.randomUUID()}@example.test`;
  invitedEmails.push(email.toLowerCase());
  const { tokenHash } = createInvitationToken();
  const client = await signInAs(by);
  const { error } = await client.rpc("create_invitation", {
    p_email: email,
    p_display_name: "Permission Proof Invitee",
    p_role: role,
    p_token_hash: tokenHash,
    p_expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    ...(options.jobId !== undefined ? { p_job: options.jobId } : {}),
  });
  return { tokenHash, errorCode: error === null ? null : error.code };
}

async function profileRole(userId: string): Promise<string | null> {
  const { data, error } = await adminClient().from("profiles").select("role").eq("id", userId).maybeSingle();
  if (error !== null) throw new Error(`profile ${userId}: ${error.message}`);
  return data?.role ?? null;
}

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner" });
  office = await createIdentity({ role: "office" });
  crewLead = await createIdentity({ role: "crew_lead" });
  crew = await createIdentity({ role: "crew" });
  unassignedCrew = await createIdentity({ role: "crew" });
  roleTarget = await createIdentity({ role: "crew" });
  sub1Company = await createSubCompany("Proof Plumbing Co", "Plumbing");
  sub2Company = await createSubCompany("Proof Electric Co", "Electrical");
  sub1 = await createIdentity({ role: "sub", subCompanyId: sub1Company });
  sub2 = await createIdentity({ role: "sub", subCompanyId: sub2Company });
  homeowner = await createIdentity({ role: "homeowner" });

  jobA = await createJob("Permission Proof Job A");
  jobs.push(jobA);
  jobB = await createJob("Permission Proof Job B");
  jobs.push(jobB);
  jobC = await createJob("Permission Proof Job C");
  jobs.push(jobC);
  for (const person of [crewLead, crew, sub1, sub2, homeowner]) await addMemberAsFixture(jobA, person.id);
  await addMemberAsFixture(jobB, homeowner.id);

  const day = String(1 + Math.floor(Math.random() * 27)).padStart(2, "0");
  const rate = await adminClient()
    .from("labor_rates")
    .insert({ role: "crew", rate_cents_per_hour: 3700, effective_from: `1903-03-${day}` })
    .select("id")
    .single();
  if (rate.error !== null) throw new Error(`labor rate fixture: ${rate.error.message}`);
  laborRateId = rate.data.id;

  const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#7a6a50" } }).jpeg().toBuffer();
  const officeCtx = await ctxFor(office);
  for (const jobId of [jobA, jobB]) {
    filesOn.set(jobId, {
      photo: await uploadFile(officeCtx, { bytes: photo, originalName: "site.jpg", jobId, audience: "job_shared_homeowner" }),
      sharedPdf: (await uploadFile(officeCtx, { bytes: PDF, originalName: "care.pdf", jobId, audience: "job_shared_homeowner" })).fileId,
      teamPdf: (await uploadFile(officeCtx, { bytes: PDF, originalName: "plans.pdf", jobId, audience: "job_team" })).fileId,
      staffPdf: (await uploadFile(officeCtx, { bytes: PDF, originalName: "costs.pdf", jobId, audience: "staff" })).fileId,
    });
  }
  sub1Bid = (await uploadFile(officeCtx, {
    bytes: PDF, originalName: "plumbing-bid.pdf", jobId: jobA, audience: "named_users",
    grants: [{ subCompanyId: sub1Company }], documentKind: "bid",
  })).fileId;
  otherJobSharedPdf = (await uploadFile(officeCtx, {
    bytes: PDF, originalName: "other.pdf", jobId: jobC, audience: "job_shared_homeowner",
  })).fileId;
});

afterAll(async () => {
  const failures: string[] = [];
  const step = async (name: string, run: () => Promise<void>): Promise<void> => {
    try {
      await run();
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  await step("invitations", async () => {
    if (invitedEmails.length === 0) return;
    const { error } = await adminClient().from("invitations").delete().in("email", invitedEmails);
    if (error !== null) throw new Error(error.message);
  });
  await step("labor rate", async () => {
    if (laborRateId === null) return;
    const { data, error } = await adminClient().from("labor_rates").delete().eq("id", laborRateId).select("id");
    if (error !== null) throw new Error(error.message);
    if (data.length !== 1) throw new Error(`expected 1 labor rate removed, got ${String(data.length)}`);
  });
  await step("files", async () => {
    if (jobs.length > 0) await removeTestFiles(jobs);
  });
  await step("cost library", disposeLibrary);
  // Leads with estimates go through the owner's delete_customer (0035), so before the identities.
  await step("leads", () => disposeLeads(owner));
  // Contracts go with their leads' jobs (disposeLeads); a template version can go only once no contract uses it.
  await step("contract template", disposeContractTemplate);
  await step("templates", disposeTemplates);
  await step("identities", disposeIdentities);
  if (failures.length > 0) throw new Error(`Cleanup failed:\n${failures.join("\n")}`);
});

describe("unassigned crew cannot read the job, its members or its files", () => {
  it("control: assigned crew read all three", async () => {
    const client = await signInAs(crew);
    expect((await client.from("jobs").select("id").eq("id", jobA)).data).toHaveLength(1);
    expect(((await client.from("job_members").select("id").eq("job_id", jobA)).data ?? []).length).toBeGreaterThan(0);
    expect(await visibleFileIds(crew, [jobA])).toContain(job(jobA).teamPdf);
    await expectAccess(crew, job(jobA).teamPdf);
  });
  it("unassigned crew get no job row and no members", async () => {
    const client = await signInAs(unassignedCrew);
    const jobRows = await client.from("jobs").select("id").eq("id", jobA);
    expect(jobRows.error).toBeNull();
    expect(jobRows.data).toHaveLength(0);
    const members = await client.from("job_members").select("id").eq("job_id", jobA);
    expect(members.error).toBeNull();
    expect(members.data).toHaveLength(0);
  });
  it("unassigned crew get no file rows and no file, by app or by direct storage request", async () => {
    expect(await visibleFileIds(unassignedCrew, [jobA, jobB, jobC])).toEqual([]);
    for (const fileId of [job(jobA).teamPdf, job(jobA).staffPdf, job(jobA).sharedPdf]) await expectNoAccess(unassignedCrew, fileId);
  });
});

describe("two subs on one job: only the granted one opens the file", () => {
  it("sub 1 sees the row and opens the file shared with their company", async () => {
    expect(await visibleFileIds(sub1, [jobA])).toContain(sub1Bid);
    await expectAccess(sub1, sub1Bid);
  });
  it("sub 2 on the same job gets no row and no file, by app or by direct storage request", async () => {
    expect(await visibleFileIds(sub2, [jobA])).not.toContain(sub1Bid);
    await expectNoAccess(sub2, sub1Bid);
  });
});

describe("a homeowner on two jobs sees only shared derivatives and PDFs on their own jobs", () => {
  it("the file rows they can select are exactly the shared derivatives and shared PDFs of jobs A and B", async () => {
    const expected = [jobA, jobB]
      .flatMap((jobId) => [...job(jobId).photo.derivatives.map((d) => d.id), job(jobId).sharedPdf])
      .sort();
    expect(expected.length).toBeGreaterThan(2);
    expect(await visibleFileIds(homeowner, [jobA, jobB, jobC])).toEqual(expected);
  });
  it("they open every shared derivative and shared PDF on each of their jobs", async () => {
    for (const jobId of [jobA, jobB]) {
      for (const derivative of job(jobId).photo.derivatives) await expectAccess(homeowner, derivative.id);
      await expectAccess(homeowner, job(jobId).sharedPdf);
    }
  });
  it("they never get an original photo, a team, staff or priced file, or the other job's shared file", async () => {
    for (const jobId of [jobA, jobB]) {
      await expectNoAccess(homeowner, job(jobId).photo.fileId);
      await expectNoAccess(homeowner, job(jobId).teamPdf);
      await expectNoAccess(homeowner, job(jobId).staffPdf);
    }
    await expectNoAccess(homeowner, sub1Bid);
    await expectNoAccess(homeowner, otherJobSharedPdf);
  });
});

describe("leads and customers are owner and office only (Phase 2 spec §2, §9)", () => {
  const TABLES = ["customers", "properties", "leads", "lead_activities", "site_visits", "company_lead_settings"] as const;
  let leadFile = "";
  beforeAll(async () => {
    const { leadId } = await createLeadFixture({ name: "Permission Proof Lead", ownerId: office.id });
    await adminClient().from("lead_activities").insert({ lead_id: leadId, kind: "note", body: "A note only office may read" });
    await adminClient().from("site_visits").insert({ lead_id: leadId, starts_at: new Date(Date.now() + 86_400_000).toISOString() });
    // A lead photo record ('office' audience) and its object, as the direct upload leaves them.
    const id = crypto.randomUUID();
    const path = `${id}/original`;
    const photo = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#777777" } }).jpeg().toBuffer();
    const stored = await adminClient().storage.from("private-files").upload(path, photo, { contentType: "image/jpeg" });
    if (stored.error !== null) throw new Error(stored.error.message);
    const row = await adminClient().from("files").insert({
      id,
      bucket: "private-files",
      path,
      lead_id: leadId,
      audience: "office",
      status: "ready",
      mime_type: "image/jpeg",
      byte_size: photo.length,
      sha256: createHash("sha256").update(photo).digest("hex"),
      uploaded_by: office.id,
    });
    if (row.error !== null) throw new Error(row.error.message);
    leadFile = id;
  });
  it("control: office reads every lead table and the lead photo", async () => {
    const client = await signInAs(office);
    for (const table of TABLES) expect(((await client.from(table).select("*").limit(1)).data ?? []).length, table).toBe(1);
    expect(await getFileUrl(await ctxFor(office), leadFile)).not.toBeNull();
  });
  it("crew lead, crew, sub and homeowner read none of them, and cannot open the lead photo by app or by storage path", async () => {
    for (const person of [crewLead, crew, sub1, homeowner]) {
      const client = await signInAs(person);
      for (const table of TABLES) expect((await client.from(table).select("*")).data ?? [], `${person.role} ${table}`).toHaveLength(0);
      await expectNoAccess(person, leadFile);
    }
  });
});

// ───────────────────────── Phase 3A: cost library and estimates (0035) ─────────────────────────

const RUN3A = crypto.randomUUID().slice(0, 8);
const library = { codeId: "", itemId: "", assemblyId: "" };

/** Removes the cost library rows this file made (assembly parts, assembly, item, code), checking each count. */
async function disposeLibrary(): Promise<void> {
  const admin = adminClient();
  const failures: string[] = [];
  if (library.assemblyId !== "") {
    const parts = await admin.from("assembly_items").delete().eq("assembly_id", library.assemblyId);
    if (parts.error !== null) failures.push(`assembly items: ${parts.error.message}`);
    const assembly = await admin.from("assemblies").delete().eq("id", library.assemblyId).select("id");
    if (assembly.error !== null || assembly.data.length !== 1) failures.push(`assembly: ${assembly.error?.message ?? "not removed"}`);
  }
  if (library.itemId !== "") {
    const item = await admin.from("cost_items").delete().eq("id", library.itemId).select("id");
    if (item.error !== null || item.data.length !== 1) failures.push(`cost item: ${item.error?.message ?? "not removed"}`);
  }
  if (library.codeId !== "") {
    const code = await admin.from("cost_codes").delete().eq("id", library.codeId).select("id");
    if (code.error !== null || code.data.length !== 1) failures.push(`cost code: ${code.error?.message ?? "not removed"}`);
  }
  if (failures.length > 0) throw new Error(failures.join("; "));
}

describe("the cost library and estimates are owner and office only (Phase 3A spec, 0035)", () => {
  const TABLES = [
    "cost_codes",
    "cost_items",
    "assemblies",
    "assembly_items",
    "estimates",
    "estimate_sections",
    "estimate_options",
    "estimate_lines",
    "estimate_versions",
    "estimate_version_sections",
    "estimate_version_options",
    "estimate_version_lines",
    "estimate_templates",
  ] as const;
  const ids = { estimate: "", version: "", template: "", lead: "", draftLines: [] as string[], versionLines: [] as string[] };

  /** The ids of the draft's lines and the saved version's lines, read with the secret key. */
  async function draftLineIds(estimateId: string): Promise<string[]> {
    const admin = adminClient();
    const sections = await admin.from("estimate_sections").select("id").eq("estimate_id", estimateId);
    if (sections.error !== null) throw new Error(sections.error.message);
    const options = await admin.from("estimate_options").select("id").in("section_id", sections.data.map((r) => r.id));
    if (options.error !== null) throw new Error(options.error.message);
    const lines = await admin.from("estimate_lines").select("id").in("option_id", options.data.map((r) => r.id));
    if (lines.error !== null) throw new Error(lines.error.message);
    return lines.data.map((r) => r.id);
  }
  async function versionLineIds(versionId: string): Promise<string[]> {
    const admin = adminClient();
    const sections = await admin.from("estimate_version_sections").select("id").eq("version_id", versionId);
    if (sections.error !== null) throw new Error(sections.error.message);
    const options = await admin.from("estimate_version_options").select("id").in("section_id", sections.data.map((r) => r.id));
    if (options.error !== null) throw new Error(options.error.message);
    const lines = await admin.from("estimate_version_lines").select("id").in("option_id", options.data.map((r) => r.id));
    if (lines.error !== null) throw new Error(lines.error.message);
    return lines.data.map((r) => r.id);
  }

  beforeAll(async () => {
    const admin = adminClient();
    const code = await admin.from("cost_codes").insert({ code: `PP-${RUN3A}`, name: `Proof ${RUN3A}` }).select("id").single();
    if (code.error !== null) throw new Error(code.error.message);
    library.codeId = code.data.id;
    const item = await admin
      .from("cost_items")
      .insert({ kind: "material", name: `Proof item ${RUN3A}`, unit: "each", unit_cost_cents: 1000, markup_bps: 2500, cost_code_id: library.codeId })
      .select("id")
      .single();
    if (item.error !== null) throw new Error(item.error.message);
    library.itemId = item.data.id;
    const assembly = await admin.from("assemblies").insert({ name: `Proof assembly ${RUN3A}`, unit: "each" }).select("id").single();
    if (assembly.error !== null) throw new Error(assembly.error.message);
    library.assemblyId = assembly.data.id;
    const part = await admin.from("assembly_items").insert({ assembly_id: library.assemblyId, cost_item_id: library.itemId, qty_per_unit_milli: 1000, sort: 0 });
    if (part.error !== null) throw new Error(part.error.message);
    const { leadId } = await createLeadFixture({ name: `Permission Proof Estimate ${RUN3A}`, ownerId: office.id });
    ids.lead = leadId;
    ids.template = await createTemplateFixture(`Proof template ${RUN3A}`, 50_000);
    ids.estimate = await estimateWithVersionFixture(office, leadId, ids.template);
    const version = await admin.from("estimate_versions").select("id").eq("estimate_id", ids.estimate).single();
    if (version.error !== null) throw new Error(version.error.message);
    ids.version = version.data.id;
    ids.draftLines = await draftLineIds(ids.estimate);
    ids.versionLines = await versionLineIds(ids.version);
    expect(ids.draftLines).toHaveLength(1);
    expect(ids.versionLines).toHaveLength(1);
  });

  it("control: owner and office read every 3A table", async () => {
    for (const person of [owner, office]) {
      const client = await signInAs(person);
      for (const table of TABLES) expect(((await client.from(table).select("*").limit(1)).data ?? []).length, `${person.role} ${table}`).toBe(1);
    }
  });

  it("crew lead, crew, sub and homeowner read none of the 3A tables", async () => {
    for (const person of [crewLead, crew, sub1, homeowner]) {
      const client = await signInAs(person);
      for (const table of TABLES) expect((await client.from(table).select("*")).data ?? [], `${person.role} ${table}`).toHaveLength(0);
    }
  });

  it("nobody signed in writes a 3A table directly, owner and office included: every write goes through a function", async () => {
    const before = await adminClient().from("cost_codes").select("name").eq("id", library.codeId).single();
    for (const person of [owner, office, crewLead, crew, sub1, homeowner]) {
      const client = await signInAs(person);
      const inserted = await client.from("cost_codes").insert({ code: `X-${RUN3A}`, name: "Direct" }).select("id");
      expect(inserted.error, `${person.role} insert cost_codes`).not.toBeNull();
      const updated = await client.from("cost_codes").update({ name: "Changed" }).eq("id", library.codeId).select("id");
      expect(updated.data ?? [], `${person.role} update cost_codes`).toHaveLength(0);
      const deleted = await client.from("estimate_templates").delete().eq("id", ids.template).select("id");
      expect(deleted.data ?? [], `${person.role} delete estimate_templates`).toHaveLength(0);
      const lines = await client.from("estimate_lines").delete().in("id", ids.draftLines).select("id");
      expect(lines.data ?? [], `${person.role} delete estimate_lines`).toHaveLength(0);
    }
    const after = await adminClient().from("cost_codes").select("name").eq("id", library.codeId).single();
    expect(after.data?.name).toBe(before.data?.name);
    const template = await adminClient().from("estimate_templates").select("id").eq("id", ids.template);
    expect(template.data).toHaveLength(1);
    expect((await adminClient().from("estimate_lines").select("id").in("id", ids.draftLines)).data).toHaveLength(1);
  });

  it("crew lead, crew, sub and homeowner are refused by every 3A function (42501), and nothing changes", async () => {
    const stamp = await adminClient().from("estimates").select("draft_saved_at").eq("id", ids.estimate).single();
    if (stamp.error !== null) throw new Error(stamp.error.message);
    const expected = stamp.data.draft_saved_at;
    for (const person of [crewLead, crew, sub1, homeowner]) {
      const client = await signInAs(person);
      const calls = {
        save_cost_code: () => client.rpc("save_cost_code", { p_code: `Y-${RUN3A}`, p_name: "Refused" }),
        save_cost_item: () => client.rpc("save_cost_item", { p_id: library.itemId, p_item: {} }),
        save_assembly: () => client.rpc("save_assembly", { p_id: library.assemblyId, p_assembly: {}, p_items: [] }),
        set_cost_code_archived: () => client.rpc("set_cost_code_archived", { p_id: library.codeId, p_archived: true }),
        set_cost_item_archived: () => client.rpc("set_cost_item_archived", { p_id: library.itemId, p_archived: true }),
        set_assembly_archived: () => client.rpc("set_assembly_archived", { p_id: library.assemblyId, p_archived: true }),
        library_lines: () => client.rpc("library_lines", { p_item: library.itemId, p_qty_milli: 1000 }),
        current_labor_rate_cents: () => client.rpc("current_labor_rate_cents", { p_role: "crew" }),
        start_estimate: () => client.rpc("start_estimate", { p_lead: ids.lead }),
        save_estimate_draft: () => client.rpc("save_estimate_draft", { p_estimate: ids.estimate, p_expected: expected, p_title: "Refused", p_sections: [] }),
        save_estimate_version: () => client.rpc("save_estimate_version", { p_estimate: ids.estimate, p_expected: expected }),
        copy_version_to_draft: () => client.rpc("copy_version_to_draft", { p_version: ids.version, p_expected: expected }),
        save_estimate_template: () => client.rpc("save_estimate_template", { p_from_version: ids.version, p_name: `Refused ${RUN3A}` }),
        delete_estimate_template: () => client.rpc("delete_estimate_template", { p_id: ids.template }),
      };
      for (const [name, call] of Object.entries(calls)) {
        const { error } = await call();
        expect(error?.code, `${person.role} ${name}`).toBe("42501");
      }
    }
    const admin = adminClient();
    const after = await admin.from("estimates").select("draft_saved_at").eq("id", ids.estimate).single();
    expect(Date.parse(after.data?.draft_saved_at ?? "")).toBe(Date.parse(expected));
    expect((await admin.from("estimate_versions").select("id").eq("estimate_id", ids.estimate)).data).toHaveLength(1);
    expect((await admin.from("cost_codes").select("id").eq("code", `Y-${RUN3A}`)).data).toHaveLength(0);
    expect((await admin.from("estimate_templates").select("id").eq("name", `Refused ${RUN3A}`)).data).toHaveLength(0);
    const archived = await admin.from("cost_items").select("archived_at").eq("id", library.itemId).single();
    expect(archived.data?.archived_at).toBeNull();
  });

  it("the secret key cannot write the saved-version tables: a saved version never changes", async () => {
    const admin = adminClient();
    const version = await admin.from("estimate_versions").update({ label: "Rewritten" }).eq("id", ids.version).select("id");
    expect(version.error).not.toBeNull();
    const lines = await admin.from("estimate_version_lines").delete().in("id", ids.versionLines).select("id");
    expect(lines.error).not.toBeNull();
    expect((await admin.from("estimate_version_lines").select("id").in("id", ids.versionLines)).data).toHaveLength(1);
    const kept = await admin.from("estimate_versions").select("label").eq("id", ids.version).single();
    expect(kept.data?.label).toBeNull();
  });
});

// Phase 3B proposals (0038–0041; spec 2026-12-15 §7): the four proposal tables are owner and office only at every
// layer; the homeowner reaches a proposal only through the functions, and only one sent to them that they opened.
describe("proposals are owner and office, or the recipient through the functions (0038)", () => {
  const RUN3B = crypto.randomUUID().slice(0, 8);
  const TABLES = ["proposals", "proposal_acceptances", "proposal_events", "proposal_recipients"] as const;
  let recipient: TestIdentity;
  let proposalId = "";
  let linkKey = "";
  let pdfFileId = "";
  let versionId = "";
  let leadId = "";

  beforeAll(async () => {
    recipient = await createAuthOnlyUser();
    const lead = await createLeadFixture({ name: `Permission Proof Proposal ${RUN3B}`, ownerId: office.id, email: recipient.email });
    leadId = lead.leadId;
    const templateId = await createTemplateFixture(`Proof proposal template ${RUN3B}`, 80_000);
    const estimateId = await estimateWithVersionFixture(office, leadId, templateId);
    const version = await adminClient().from("estimate_versions").select("id").eq("estimate_id", estimateId).single();
    if (version.error !== null) throw new Error(version.error.message);
    versionId = version.data.id;
    const sent = await sendProposalFixture(office, versionId, { email: recipient.email });
    proposalId = sent.proposalId;
    linkKey = sent.key;
    const row = await adminClient().from("proposals").select("pdf_file_id").eq("id", proposalId).single();
    if (row.error !== null || row.data.pdf_file_id === null) throw new Error("the sent proposal has no PDF");
    pdfFileId = row.data.pdf_file_id;
    // The recipient opens the link and accepts, so every proposal table holds a row for this proposal.
    const session = await signInAs(recipient);
    const redeemed = await session.rpc("redeem_proposal_link", { p_key: linkKey });
    if (redeemed.error !== null) throw new Error(redeemed.error.message);
    const view = await session.rpc("proposal_for_homeowner", { p_proposal: proposalId });
    if (view.error !== null) throw new Error(view.error.message);
    // As the portal page does on an open proposal (portal.proposals.$proposalId.tsx): this writes the 'opened' event.
    const opened = await session.rpc("record_proposal_open", { p_proposal: proposalId });
    if (opened.error !== null) throw new Error(opened.error.message);
    const total = (view.data as { recommended_total_cents: number }).recommended_total_cents;
    const accepted = await session.rpc("accept_proposal", { p_proposal: proposalId, p_picks: {}, p_total_cents: total, p_typed_name: `Proof ${RUN3B}` });
    if (accepted.error !== null) throw new Error(accepted.error.message);
    expect(accepted.data).toMatchObject({ ok: true });
  });

  const rowsOf = async (client: Awaited<ReturnType<typeof signInAs>>, table: (typeof TABLES)[number]) =>
    table === "proposals"
      ? client.from(table).select("*").eq("id", proposalId)
      : client.from(table).select("*").eq("proposal_id", proposalId);

  it("control: owner and office read every proposal table", async () => {
    for (const person of [owner, office]) {
      const client = await signInAs(person);
      for (const table of TABLES) expect(((await rowsOf(client, table)).data ?? []).length, `${person.role} ${table}`).toBeGreaterThan(0);
    }
  });

  it("crew lead, crew, sub and homeowners read none of the proposal tables, the recipient included", async () => {
    for (const person of [crewLead, crew, sub1, homeowner, recipient]) {
      const client = await signInAs(person);
      for (const table of TABLES) expect((await rowsOf(client, table)).data ?? [], `${person.role} ${table}`).toHaveLength(0);
    }
  });

  it("nobody signed in writes a proposal table directly, owner and office included", async () => {
    for (const person of [owner, office, recipient]) {
      const client = await signInAs(person);
      const updated = await client.from("proposals").update({ status: "withdrawn" }).eq("id", proposalId).select("id");
      expect(updated.data ?? [], `${person.role} update proposals`).toHaveLength(0);
      const removed = await client.from("proposal_acceptances").delete().eq("proposal_id", proposalId).select("proposal_id");
      expect(removed.data ?? [], `${person.role} delete proposal_acceptances`).toHaveLength(0);
    }
    const kept = await adminClient().from("proposals").select("status").eq("id", proposalId).single();
    expect(kept.data?.status).toBe("accepted");
    expect((await adminClient().from("proposal_acceptances").select("proposal_id").eq("proposal_id", proposalId)).data).toHaveLength(1);
  });

  it("everyone but owner and office is refused by the office's proposal functions (42501)", async () => {
    for (const person of [crewLead, crew, sub1, homeowner, recipient]) {
      const client = await signInAs(person);
      const calls = {
        prepare_proposal: () => client.rpc("prepare_proposal", { p_version: versionId, p_email: recipient.email }),
        finish_proposal: () => client.rpc("finish_proposal", { p_proposal: proposalId, p_pdf_file: pdfFileId }),
        discard_proposal: () => client.rpc("discard_proposal", { p_proposal: proposalId }),
        withdraw_proposal: () => client.rpc("withdraw_proposal", { p_proposal: proposalId }),
        revive_proposal: () => client.rpc("revive_proposal", { p_proposal: proposalId, p_expires_on: "2099-01-01" }),
        send_proposal_email: () => client.rpc("send_proposal_email", { p_proposal: proposalId }),
        proposal_card: () => client.rpc("proposal_card", { p_lead: leadId }),
        proposal_for_office: () => client.rpc("proposal_for_office", { p_proposal: proposalId }),
      };
      for (const [name, call] of Object.entries(calls)) expect((await call()).error?.code, `${person.role} ${name}`).toBe("42501");
    }
  });

  it("control: the recipient reads their proposal through the functions and lists it", async () => {
    const client = await signInAs(recipient);
    const view = await client.rpc("proposal_for_homeowner", { p_proposal: proposalId });
    expect(view.error).toBeNull();
    const mine = await client.rpc("my_proposals");
    expect((mine.data ?? []).map((p) => p.id)).toEqual([proposalId]);
  });

  it("a homeowner who isn't the recipient can't open, list or answer it, and staff can't use the homeowner's functions", async () => {
    for (const person of [homeowner, owner, office, crew, sub1]) {
      const client = await signInAs(person);
      const calls = {
        redeem_proposal_link: () => client.rpc("redeem_proposal_link", { p_key: linkKey }),
        proposal_for_homeowner: () => client.rpc("proposal_for_homeowner", { p_proposal: proposalId }),
        record_proposal_open: () => client.rpc("record_proposal_open", { p_proposal: proposalId }),
        accept_proposal: () => client.rpc("accept_proposal", { p_proposal: proposalId, p_picks: {}, p_total_cents: 80_000, p_typed_name: "Not them" }),
        decline_proposal: () => client.rpc("decline_proposal", { p_proposal: proposalId }),
        ask_proposal_question: () => client.rpc("ask_proposal_question", { p_proposal: proposalId, p_text: "Not them" }),
      };
      for (const [name, call] of Object.entries(calls)) expect((await call()).error?.code, `${person.role} ${name}`).toBe("42501");
      expect((await client.rpc("my_proposals")).data ?? [], `${person.role} my_proposals`).toHaveLength(0);
    }
    const events = await adminClient().from("proposal_events").select("kind").eq("proposal_id", proposalId).in("kind", ["question", "declined"]);
    expect(events.data).toHaveLength(0);
  });

  it("only the recipient (and owner and office) can fetch the proposal's PDF", async () => {
    expect(await appLink(recipient, pdfFileId), "recipient").not.toBeNull();
    expect(await appLink(owner, pdfFileId), "owner").not.toBeNull();
    for (const person of [homeowner, crewLead, crew, sub1]) {
      expect(await appLink(person, pdfFileId), `${person.role} link`).toBeNull();
      expect(await downloads(person, pdfFileId), `${person.role} download`).toBe(false);
    }
  });
});

// Phase 4 contracts (0042–0047; spec 2026-12-17 §9, §12): the contract and signing tables are owner and office only at
// every layer; a homeowner reaches a contract only through the functions, and only one they are named to sign; an owner
// countersigns; and both sides end up with the same executed PDF.
describe("contracts are owner and office, or their signers through the functions (0044)", () => {
  const RUN4 = crypto.randomUUID().slice(0, 8);
  const TABLES = [
    "contracts",
    "contract_revisions",
    "contract_payment_items",
    "contract_template_versions",
    "signing_requests",
    "signatures",
    "document_deliveries",
  ] as const;
  let dana: TestIdentity;
  let sam: TestIdentity;
  let sent: SentContract;
  /** A second contract, still out for signing: what is refused here would change something. */
  let open: SentContract;
  let openSigner: TestIdentity;
  let draftSource: { version: string; picks: Record<string, string> };
  const pdfs = { sent: "", executed: "", executedSha: "" };

  beforeAll(async () => {
    [dana, sam, openSigner] = [await createAuthOnlyUser(), await createAuthOnlyUser(), await createAuthOnlyUser()];
    const templateId = await createKitchenTemplateFixture(`Proof contract kitchen ${RUN4}`);
    await createContractTemplateFixture(owner, RUN4);
    const job1 = await wonJobFixture(office, templateId, `Permission Proof Contract ${RUN4}`);
    sent = await sendContractFixture(office, job1, [
      { name: "Dana Miller", email: dana.email },
      { name: "Sam Miller", email: sam.email },
    ]);
    const job2 = await wonJobFixture(office, templateId, `Permission Proof Open Contract ${RUN4}`);
    draftSource = job2.source;
    open = await sendContractFixture(office, job2, [{ name: "Open Signer", email: openSigner.email }]);
    // Billing stays shut at every step until the last signature's PDF is stored (blueprint acceptance).
    const billing = async () => (await (await signInAs(owner)).rpc("contract_billing_open", { p_job: sent.jobId })).data;
    expect(await billing(), "sent").toBe(false);
    await homeownerSignsFixture(dana, "Dana Miller", sent.requests[0]?.key ?? "");
    expect(await billing(), "one homeowner signed").toBe(false);
    await homeownerSignsFixture(sam, "Sam Miller", sent.requests[1]?.key ?? "");
    expect(await billing(), "every homeowner signed").toBe(false);
    await countersignFixture(owner, sent);
    expect(await billing(), "executed").toBe(true);
    const revision = await adminClient().from("contract_revisions").select("sent_pdf_file_id, executed_pdf_file_id, executed_sha256").eq("id", sent.revisionId).single();
    if (revision.error !== null) throw new Error(revision.error.message);
    pdfs.sent = revision.data.sent_pdf_file_id ?? "";
    pdfs.executed = revision.data.executed_pdf_file_id ?? "";
    pdfs.executedSha = revision.data.executed_sha256 ?? "";
  }, 120_000);

  it("control: owner and office read every contract table", async () => {
    for (const person of [owner, office]) {
      const client = await signInAs(person);
      for (const table of TABLES) expect(((await client.from(table).select("*").limit(1)).data ?? []).length, `${person.role} ${table}`).toBe(1);
    }
  });

  it("crew lead, crew, sub and homeowners read none of them, the signers included", async () => {
    for (const person of [crewLead, crew, sub1, homeowner, dana, openSigner]) {
      const client = await signInAs(person);
      for (const table of TABLES) expect((await client.from(table).select("*")).data ?? [], `${person.role} ${table}`).toHaveLength(0);
    }
  });

  it("nobody signed in writes them directly, owner and office included, and the secret key can't rewrite a sent contract", async () => {
    for (const person of [owner, office, openSigner]) {
      const client = await signInAs(person);
      const tries = {
        "update contracts": await client.from("contracts").update({ status: "executed" }).eq("id", open.contractId).select("id"),
        "update contract_revisions": await client.from("contract_revisions").update({ total_cents: 1 }).eq("id", open.revisionId).select("id"),
        "delete contract_payment_items": await client.from("contract_payment_items").delete().eq("revision_id", open.revisionId).select("revision_id"),
        "update signing_requests": await client.from("signing_requests").update({ status: "signed" }).eq("id", open.requests[0]?.id ?? "").select("id"),
        "delete signatures": await client.from("signatures").delete().eq("request_id", sent.requests[0]?.id ?? "").select("request_id"),
        "update document_deliveries": await client.from("document_deliveries").update({ status: "sent" }).eq("document_id", sent.revisionId).select("id"),
        "delete contract_template_versions": await client.from("contract_template_versions").delete().gt("number", 0).select("number"),
      };
      for (const [name, result] of Object.entries(tries)) {
        expect(result.error?.code, `${person.role} ${name}`).toBe("42501");
        expect(result.data ?? [], `${person.role} ${name}`).toHaveLength(0);
      }
    }
    const admin = adminClient();
    expect((await admin.from("contract_revisions").update({ total_cents: 1 }).eq("id", sent.revisionId).select("id")).error).not.toBeNull();
    expect((await admin.from("signatures").update({ typed_name: "Someone else" }).eq("request_id", sent.requests[0]?.id ?? "").select("request_id")).error).not.toBeNull();
    const kept = await admin.from("contracts").select("status").eq("id", open.contractId).single();
    expect(kept.data?.status).toBe("sent");
    expect((await admin.from("signatures").select("typed_name").eq("request_id", sent.requests[0]?.id ?? "").single()).data?.typed_name).toBe("Dana Miller");
    expect((await admin.from("contract_payment_items").select("sort").eq("revision_id", open.revisionId)).data).toHaveLength(3);
  });

  it("everyone but owner and office is refused by the office's contract functions (42501)", async () => {
    const delivery = await adminClient().from("document_deliveries").select("id").eq("document_id", sent.revisionId).limit(1).single();
    if (delivery.error !== null) throw new Error(delivery.error.message);
    const requestId = open.requests[0]?.id ?? "";
    for (const person of [crewLead, crew, sub1, homeowner, openSigner]) {
      const client = await signInAs(person);
      const calls = {
        save_contract_draft: () => client.rpc("save_contract_draft", { p_job: open.jobId, p_draft: { source: draftSource } }),
        prepare_contract: () => client.rpc("prepare_contract", { p_contract: open.contractId }),
        finish_contract_send: () => client.rpc("finish_contract_send", { p_revision: open.revisionId, p_pdf_file: pdfs.sent, p_sha256: open.sha256 }),
        discard_contract_revision: () => client.rpc("discard_contract_revision", { p_revision: open.revisionId }),
        send_contract_emails: () => client.rpc("send_contract_emails", { p_contract: open.contractId }),
        resend_signing_email: () => client.rpc("resend_signing_email", { p_request: requestId }),
        resend_contract_copy: () => client.rpc("resend_contract_copy", { p_delivery: delivery.data.id }),
        withdraw_contract: () => client.rpc("withdraw_contract", { p_contract: open.contractId, p_reason: "Refused" }),
        cancel_contract: () => client.rpc("cancel_contract", { p_contract: sent.contractId, p_agreed_by: "Refused", p_reason: "Refused" }),
        contract_card: () => client.rpc("contract_card", { p_job: open.jobId }),
        contract_billing_open: () => client.rpc("contract_billing_open", { p_job: sent.jobId }),
        current_contract_template: () => client.rpc("current_contract_template"),
        save_contract_template: () => client.rpc("save_contract_template", { p_sections: [{ key: null, title: "Refused", text: "Refused", initial: false }] }),
        set_job_customer: () => client.rpc("set_job_customer", { p_job: open.jobId, p_customer_name: "Refused", p_phone: "7175550100" }),
        send_job_invite: () => client.rpc("send_job_invite", { p_job: open.jobId, p_token: "0".repeat(64) }),
      };
      for (const [name, call] of Object.entries(calls)) expect((await call()).error?.code, `${person.role} ${name}`).toBe("42501");
    }
  });

  it("only an owner cancels, countersigns or saves the template, and nobody signed in finishes a contract", async () => {
    const officeClient = await signInAs(office);
    expect((await officeClient.rpc("cancel_contract", { p_contract: sent.contractId, p_agreed_by: "Office", p_reason: "Refused" })).error?.code).toBe("42501");
    expect((await officeClient.rpc("sign_document", { p_request: open.ownerRequestId, p_sha256: open.sha256, p_typed_name: "Office", p_method: "typed" })).error?.code).toBe("42501");
    expect((await officeClient.rpc("contract_for_signer", { p_request: open.ownerRequestId })).error?.code).toBe("42501");
    expect((await officeClient.rpc("save_contract_template", { p_sections: [{ key: null, title: "Refused", text: "Refused", initial: false }] })).error?.code).toBe("42501");
    for (const person of [owner, office, dana]) {
      const client = await signInAs(person);
      expect((await client.rpc("finish_contract_execution", { p_revision: sent.revisionId, p_pdf_file: pdfs.executed, p_sha256: pdfs.executedSha })).error?.code, person.role).toBe("42501");
      expect((await client.rpc("contracts_awaiting_execution")).error?.code, person.role).toBe("42501");
    }
  });

  it("an owner can't countersign before every homeowner has signed", async () => {
    const { data, error } = await (await signInAs(owner)).rpc("sign_document", { p_request: open.ownerRequestId, p_sha256: open.sha256, p_typed_name: "Too soon", p_method: "typed" });
    expect(error).toBeNull();
    expect(data).toMatchObject({ ok: false, reason: "not_your_turn" });
  });

  it("control: a signer reads their contract through the functions and lists it", async () => {
    const client = await signInAs(dana);
    const view = await client.rpc("contract_for_signer", { p_request: sent.requests[0]?.id ?? "" });
    expect(view.error).toBeNull();
    expect(JSON.stringify(view.data)).not.toMatch(/unit_cost|cost_cents|markup|margin|overhead/);
    expect(((await client.rpc("my_contracts")).data ?? []).map((c) => c.contract_id)).toEqual([sent.contractId]);
  });

  it("anyone who isn't the signer, another homeowner on the same contract included, can't open, read or sign for them", async () => {
    const request = open.requests[0];
    for (const person of [homeowner, dana, owner, office, crew, sub1]) {
      const client = await signInAs(person);
      const calls = {
        redeem_signing_link: () => client.rpc("redeem_signing_link", { p_key: request?.key ?? "" }),
        contract_for_signer: () => client.rpc("contract_for_signer", { p_request: request?.id ?? "" }),
        record_signing_open: () => client.rpc("record_signing_open", { p_request: request?.id ?? "" }),
        sign_document: () => client.rpc("sign_document", { p_request: request?.id ?? "", p_sha256: open.sha256, p_typed_name: "Not them", p_method: "typed" }),
      };
      for (const [name, call] of Object.entries(calls)) expect((await call()).error?.code, `${person.role} ${name}`).toBe("42501");
    }
    // Two homeowners on one contract each have their own request.
    const samRequest = sent.requests[1];
    const danaClient = await signInAs(dana);
    expect((await danaClient.rpc("contract_for_signer", { p_request: samRequest?.id ?? "" })).error?.code).toBe("42501");
    expect((await danaClient.rpc("redeem_signing_link", { p_key: samRequest?.key ?? "" })).error?.code).toBe("42501");
    const untouched = await adminClient().from("signing_requests").select("status, user_id, opened_at").eq("id", request?.id ?? "").single();
    expect(untouched.data).toEqual({ status: "pending", user_id: null, opened_at: null });
  });

  it("both PDFs reach the signers, owner and office, and nobody else", async () => {
    for (const fileId of [pdfs.sent, pdfs.executed]) {
      for (const person of [dana, sam, owner, office]) expect(await appLink(person, fileId), person.role).not.toBeNull();
      for (const person of [homeowner, openSigner, crewLead, crew, sub1]) {
        expect(await appLink(person, fileId), `${person.role} link`).toBeNull();
        expect(await downloads(person, fileId), `${person.role} download`).toBe(false);
      }
    }
  });

  it("every homeowner is sent the one executed PDF, and a resend keeps its fingerprint (blueprint acceptance)", async () => {
    const admin = adminClient();
    const read = async () => {
      const { data, error } = await admin.from("document_deliveries").select("id, file_id, file_sha256, recipient_email").eq("document_id", sent.revisionId).order("recipient_email");
      if (error !== null) throw new Error(error.message);
      return data;
    };
    const before = await read();
    expect(before.map((d) => d.recipient_email)).toEqual([dana.email, sam.email].sort());
    for (const d of before) expect([d.file_id, d.file_sha256]).toEqual([pdfs.executed, pdfs.executedSha]);
    const settings = await admin.from("company_lead_settings").select("homeowner_messages_enabled").single();
    if (settings.error !== null) throw new Error(settings.error.message);
    const messages = async (on: boolean) => {
      const { data, error } = await admin.from("company_lead_settings").update({ homeowner_messages_enabled: on }).eq("id", true).select("id");
      if (error !== null || data.length !== 1) throw new Error("homeowner messages setting not changed");
    };
    try {
      await messages(true);
      // Nothing already on its way, so the resend is a new one whatever the switch was when the contract was sent.
      await admin.from("outbound_operations").delete().in("recipient", [dana.email, sam.email]);
      const resent = await (await signInAs(office)).rpc("resend_contract_copy", { p_delivery: before[0]?.id ?? "" });
      expect(resent.error).toBeNull();
    } finally {
      await messages(settings.data.homeowner_messages_enabled);
    }
    expect(await read()).toEqual(before);
  });

  it("a replaced revision can't be signed (blueprint acceptance)", async () => {
    const first = open;
    const client = await signInAs(openSigner);
    const redeemed = await client.rpc("redeem_signing_link", { p_key: first.requests[0]?.key ?? "" });
    expect(redeemed.error).toBeNull();
    await sendContractFixture(office, { jobId: first.jobId, source: draftSource }, [{ name: "Open Signer", email: openSigner.email }]);
    const { data, error } = await client.rpc("sign_document", { p_request: first.requests[0]?.id ?? "", p_sha256: first.sha256, p_typed_name: "Open Signer", p_method: "typed" });
    expect(error).toBeNull();
    expect(data).toMatchObject({ ok: false, reason: "voided" });
    expect((await adminClient().from("signatures").select("request_id").eq("request_id", first.requests[0]?.id ?? "")).data).toHaveLength(0);
  });
});

describe("invoices and payments are owner and office, or the signers through the functions (0049–0051)", () => {
  const RUN5 = crypto.randomUUID().slice(0, 8);
  const STAGE = 446667;
  let dana: TestIdentity;
  let sam: TestIdentity;
  let otherSigner: TestIdentity;
  let paid: SentContract;
  let other: SentContract;
  let invoice = "";
  /** Sent on the other contract and never paid: what is refused here would change something. */
  let target = "";
  let check = "";
  let pdf = "";
  let messagesWere: boolean | null = null;

  const setMessages = async (on: boolean): Promise<void> => {
    const { data, error } = await adminClient().from("company_lead_settings").update({ homeowner_messages_enabled: on }).eq("id", true).select("id");
    if (error !== null || data.length !== 1) throw new Error("homeowner messages setting not changed");
  };
  const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const ok = <T,>(what: string, r: { data: T; error: { message: string } | null }): T => {
    if (r.error !== null) throw new Error(`${what}: ${r.error.message}`);
    return r.data;
  };
  const totals = async (id: string) => ok("totals", await adminClient().rpc("invoice_totals", { p_invoice: id }))?.[0];
  const PRIVATE = ["Private reason", "PROOF-CHECK", "PROOF-REFUND"];
  const recordCheck = async (by: TestIdentity, id: string, cents: number, reference: string) =>
    (await signInAs(by)).rpc("record_offline_payment", { p_invoice: id, p_method: "check", p_amount_cents: cents, p_received_on: today(), p_reference: reference });

  beforeAll(async () => {
    const lead = await adminClient().from("company_lead_settings").select("homeowner_messages_enabled").single();
    if (lead.error !== null) throw new Error(lead.error.message);
    messagesWere = lead.data.homeowner_messages_enabled;
    await setMessages(false);
    [dana, sam, otherSigner] = [await createAuthOnlyUser(), await createAuthOnlyUser(), await createAuthOnlyUser()];
    const templateId = await createKitchenTemplateFixture(`Proof payment kitchen ${RUN5}`);
    await createContractTemplateFixture(owner, RUN5);
    paid = await sendContractFixture(office, await wonJobFixture(office, templateId, `Permission Proof Payment ${RUN5}`), [
      { name: "Dana Miller", email: dana.email },
      { name: "Sam Miller", email: sam.email },
    ]);
    await homeownerSignsFixture(dana, "Dana Miller", paid.requests[0]?.key ?? "");
    await homeownerSignsFixture(sam, "Sam Miller", paid.requests[1]?.key ?? "");
    await countersignFixture(owner, paid);
    other = await sendContractFixture(office, await wonJobFixture(office, templateId, `Permission Proof Other Payment ${RUN5}`), [{ name: "Other Signer", email: otherSigner.email }]);
    await homeownerSignsFixture(otherSigner, "Other Signer", other.requests[0]?.key ?? "");
    await countersignFixture(owner, other);
    // People on the job who signed nothing: being on it gives them no view of its money.
    for (const person of [homeowner, crewLead, crew, sub1]) await addMemberAsFixture(paid.jobId, person.id);
    invoice = await sendInvoiceFixture(office, paid.contractId);
    target = await sendInvoiceFixture(office, other.contractId);
    const file = await adminClient().from("invoices").select("pdf_file_id").eq("id", invoice).single();
    pdf = file.data?.pdf_file_id ?? "";
    // A check with a refund, and one taken back, so every table has a row.
    check = ok("check", await recordCheck(office, invoice, 100000, "PROOF-CHECK 1")) ?? "";
    ok("refund", await (await signInAs(owner)).rpc("start_refund", { p_payment: check, p_amount_cents: 5000, p_reason: "Private reason", p_reference: "PROOF-REFUND" }));
    const mistake = ok("mistake", await recordCheck(office, invoice, 1000, "PROOF-CHECK 2")) ?? "";
    ok("take back", await (await signInAs(office)).rpc("take_back_payment", { p_payment: mistake, p_reason: "Private reason" }));
  }, 180_000);

  afterAll(async () => {
    if (messagesWere !== null) await setMessages(messagesWere);
  });

  /** Rows each person can select: `payments` and `invoices` only by column, since a Stripe page's address and a pay link's key are granted to nobody. */
  const rows = async (person: TestIdentity) => {
    const client = await signInAs(person);
    return {
      invoices: (await client.from("invoices").select("id").limit(1)).data ?? [],
      payments: (await client.from("payments").select("id").limit(1)).data ?? [],
      payment_reversals: (await client.from("payment_reversals").select("*").limit(1)).data ?? [],
      refunds: (await client.from("refunds").select("*").limit(1)).data ?? [],
      company_payment_settings: (await client.from("company_payment_settings").select("*").limit(1)).data ?? [],
    };
  };

  it("control: owner and office read every payment table", async () => {
    for (const person of [owner, office]) for (const [table, found] of Object.entries(await rows(person))) expect(found.length, `${person.role} ${table}`).toBe(1);
  });

  it("crew lead, crew, sub and homeowners read none of them, the signers included", async () => {
    for (const person of [crewLead, crew, sub1, homeowner, dana, sam]) for (const [table, found] of Object.entries(await rows(person))) expect(found, `${person.role} ${table}`).toHaveLength(0);
  });

  it("nobody signed in reads a payment page's address or Stripe's messages, the owner included", async () => {
    for (const person of [owner, office, dana]) {
      const client = await signInAs(person);
      expect((await client.from("payments").select("stripe_session_url").limit(1)).error?.code, person.role).toBe("42501");
      expect((await client.from("stripe_events").select("*").limit(1)).error?.code, person.role).toBe("42501");
    }
  });

  it("nobody signed in writes them directly, owner and office included, and the secret key can't rewrite money", async () => {
    for (const person of [owner, office, dana]) {
      const client = await signInAs(person);
      const tries = {
        "update invoices": await client.from("invoices").update({ amount_cents: 1 }).eq("id", invoice).select("id"),
        "delete invoices": await client.from("invoices").delete().eq("id", target).select("id"),
        "insert payments": await client.from("payments").insert({ invoice_id: target, method: "cash", amount_cents: 1, status: "succeeded" }).select("id"),
        "update payments": await client.from("payments").update({ amount_cents: 1 }).eq("id", check).select("id"),
        "delete payments": await client.from("payments").delete().eq("id", check).select("id"),
        "delete payment_reversals": await client.from("payment_reversals").delete().eq("payment_id", check).select("id"),
        "update refunds": await client.from("refunds").update({ amount_cents: 1 }).eq("payment_id", check).select("id"),
        "update company_payment_settings": await client.from("company_payment_settings").update({ send_automatically: true }).eq("id", true).select("id"),
      };
      for (const [name, result] of Object.entries(tries)) {
        expect(result.error?.code, `${person.role} ${name}`).toBe("42501");
        expect(result.data ?? [], `${person.role} ${name}`).toHaveLength(0);
      }
    }
    const admin = adminClient();
    expect((await admin.from("invoices").update({ amount_cents: 1 }).eq("id", invoice).select("id")).error?.code).toBe("42501");
    expect((await admin.from("payments").update({ amount_cents: 1 }).eq("id", check).select("id")).error?.code).toBe("42501");
    expect((await admin.from("refunds").update({ amount_cents: 1 }).eq("payment_id", check).select("id")).error?.code).toBe("42501");
    expect(await totals(invoice)).toMatchObject({ received_cents: 101000, reversed_cents: 1000, refunded_cents: 5000, balance_cents: STAGE - 100000 });
  });

  it("everyone but owner and office is refused by the office's payment functions (42501), and nothing changes", async () => {
    for (const person of [crewLead, crew, sub1, homeowner, dana, otherSigner]) {
      const client = await signInAs(person);
      const calls = {
        bill_payment: () => client.rpc("bill_payment", { p_contract: other.contractId, p_sort: 2 }),
        prepare_invoice_send: () => client.rpc("prepare_invoice_send", { p_invoice: target }),
        finish_invoice_send: () => client.rpc("finish_invoice_send", { p_invoice: target, p_day: today(), p_pdf_file: pdf, p_sha256: "a".repeat(64) }),
        send_invoice_email: () => client.rpc("send_invoice_email", { p_invoice: target }),
        void_invoice: () => client.rpc("void_invoice", { p_invoice: target, p_reason: "Refused" }),
        record_offline_payment: () => recordCheck(person, target, 1000, "Refused"),
        take_back_payment: () => client.rpc("take_back_payment", { p_payment: check, p_reason: "Refused" }),
        start_refund: () => client.rpc("start_refund", { p_payment: check, p_amount_cents: 1000, p_reason: "Refused", p_reference: "Refused" }),
        save_payment_settings: () => client.rpc("save_payment_settings", { p_send_automatically: true }),
        payments_card: () => client.rpc("payments_card", { p_job: paid.jobId }),
        money_list: () => client.rpc("money_list"),
      };
      for (const [name, call] of Object.entries(calls)) expect((await call()).error?.code, `${person.role} ${name}`).toBe("42501");
    }
    expect(await totals(target)).toMatchObject({ received_cents: 0, balance_cents: STAGE });
    expect((await adminClient().from("invoices").select("status").eq("id", target).single()).data?.status).toBe("open");
  });

  it("only an owner refunds or changes the payment settings", async () => {
    const client = await signInAs(office);
    expect((await client.rpc("start_refund", { p_payment: check, p_amount_cents: 1000, p_reason: "Refused", p_reference: "Refused" })).error?.code).toBe("42501");
    expect((await client.rpc("save_payment_settings", { p_send_automatically: true })).error?.code).toBe("42501");
    expect(await totals(invoice)).toMatchObject({ refunded_cents: 5000 });
  });

  it("nobody signed in can say what Stripe said, or run the clock's work", async () => {
    for (const person of [owner, office, dana]) {
      const client = await signInAs(person);
      const calls = {
        record_payment_state: () => client.rpc("record_payment_state", { p_payment: check, p_status: "succeeded", p_bank_check: false }),
        record_refund_state: () => client.rpc("record_refund_state", { p_payment: check, p_amount_cents: 1, p_status: "succeeded" }),
        record_dispute: () => client.rpc("record_dispute", { p_payment: check, p_dispute: "du_refused", p_amount_cents: 1, p_outcome: "taken" }),
        attach_checkout_session: () => client.rpc("attach_checkout_session", { p_payment: check, p_session: "cs_refused", p_url: "https://refused.example.test", p_expires_at: new Date().toISOString() }),
        begin_stripe_event: () => client.rpc("begin_stripe_event", { p_id: `evt_${RUN5}`, p_type: "refused" }),
        finish_stripe_event: () => client.rpc("finish_stripe_event", { p_id: `evt_${RUN5}` }),
        payments_to_check: () => client.rpc("payments_to_check", { p_limit: 1 }),
        raise_due_invoices: () => client.rpc("raise_due_invoices", {}),
        raise_overdue_invoices: () => client.rpc("raise_overdue_invoices"),
        invoices_awaiting_send: () => client.rpc("invoices_awaiting_send"),
        invoice_totals: () => client.rpc("invoice_totals", { p_invoice: invoice }),
      };
      for (const [name, call] of Object.entries(calls)) expect((await call()).error?.code, `${person.role} ${name}`).toBe("42501");
    }
  });

  it("control: each signer reads their invoice and their payments, without a fee, a reason, a reference or anything of Stripe's", async () => {
    for (const person of [dana, sam]) {
      const client = await signInAs(person);
      const view = await client.rpc("invoice_for_homeowner", { p_invoice: invoice });
      expect(view.error, person.email).toBeNull();
      const mine = await client.rpc("my_payments", {});
      expect((mine.data as { contract_id: string }[] | null)?.map((c) => c.contract_id)).toEqual([paid.contractId]);
      for (const answer of [view.data, mine.data]) {
        const text = JSON.stringify(answer);
        expect(text).not.toMatch(/"[a-z_]*(fee|stripe|reason|reference|email)[a-z_]*":/);
        for (const secret of PRIVATE) expect(text).not.toContain(secret);
      }
    }
  });

  it("anyone who didn't sign can't read or pay an invoice, a homeowner on the same job and the staff included", async () => {
    for (const person of [homeowner, otherSigner, owner, office, crewLead, crew, sub1]) {
      const client = await signInAs(person);
      expect((await client.rpc("invoice_for_homeowner", { p_invoice: invoice })).error?.code, `${person.role} read`).toBe("42501");
      expect((await client.rpc("start_payment", { p_invoice: invoice, p_method: "bank" })).error?.code, `${person.role} pay`).toBe("42501");
      const mine = ((await client.rpc("my_payments", {})).data ?? []) as { contract_id: string }[];
      expect(mine.map((c) => c.contract_id), `${person.role} list`).not.toContain(paid.contractId);
    }
    expect((await adminClient().from("payments").select("id").eq("invoice_id", invoice).in("method", ["bank", "card"])).data).toHaveLength(0);
  });

  it("the invoice's PDF reaches the signers, owner and office, and nobody else", async () => {
    for (const person of [dana, sam, owner, office]) await expectAccess(person, pdf);
    for (const person of [homeowner, otherSigner, crewLead, crew, sub1]) await expectNoAccess(person, pdf);
  });

  it("a payment told twice, and an old message after a new one, leave one payment and the right balance (blueprint acceptance)", async () => {
    const started = ok("start", await (await signInAs(dana)).rpc("start_payment", { p_invoice: invoice, p_method: "bank" })) as { payment?: string; amount_cents?: number };
    const payment = started.payment ?? "";
    expect(started.amount_cents).toBe(STAGE - 100000);
    // Sam taps Pay at the same time: the same payment.
    expect(ok("start again", await (await signInAs(sam)).rpc("start_payment", { p_invoice: invoice, p_method: "bank" }))).toMatchObject({ payment });
    const say = async (status: string) =>
      ok(status, await adminClient().rpc("record_payment_state", { p_payment: payment, p_status: status, p_bank_check: false, ...(status === "succeeded" ? { p_intent: `pi_${RUN5}`, p_charge: `ch_${RUN5}`, p_fee_cents: 500 } : {}) }));
    expect(await say("processing")).toBe(true);
    expect((await recordCheck(office, invoice, 1000, "PROOF-CHECK 3")).error?.message).toContain("on its way");
    expect(await say("succeeded")).toBe(true);
    expect(await say("succeeded")).toBe(false);
    expect(await say("processing")).toBe(false);
    expect(await totals(invoice)).toMatchObject({ received_cents: STAGE + 1000, balance_cents: 0, overpaid_cents: 0, processing_cents: 0 });
    const online = await adminClient().from("payments").select("status").eq("invoice_id", invoice).in("method", ["bank", "card"]);
    expect(online.data).toEqual([{ status: "succeeded" }]);
    expect((await adminClient().from("invoices").select("id").eq("contract_id", paid.contractId).eq("sort", 1)).data).toHaveLength(1);
  });
});

describe("quick jobs are owner and office, and whoever is going for that job only (0053–0054; spec 2026-12-29 §9)", () => {
  const RUN5B = crypto.randomUUID().slice(0, 8);
  const TOTAL = 18500;
  const NOT_THEIRS = "42501";
  /** Crew and the crew lead go; a trade partner and a homeowner are on it too, which gives them nothing. */
  let job = "";
  /** Nobody in this proof goes to it. Its total is what is refused elsewhere. */
  let otherJob = "";
  let invoice = "";
  let key = "";
  let payment = "";

  const ok = <T,>(what: string, r: { data: T; error: { message: string } | null }): T => {
    if (r.error !== null) throw new Error(`${what}: ${r.error.message}`);
    return r.data;
  };
  const must = <T,>(what: string, r: { data: T; error: { message: string } | null }): NonNullable<T> => {
    const data = ok(what, r);
    if (data === null || data === undefined) throw new Error(`${what}: no data returned`);
    return data;
  };
  const make = (client: TestClient, name: string, going: string[]) =>
    client.rpc("create_quick_job", {
      p_name: `${name} ${RUN5B}`,
      p_site: { address_line1: "12 Test Lane", address_line2: null, city: "Carlisle", region: "PA", postal_code: "17013", site_lat: null, site_lng: null, site_pin_source: null },
      p_scheduled_at: new Date().toISOString(),
      p_going: going,
      p_total_cents: TOTAL,
      p_customer_name: `Proof Rosa ${RUN5B}`,
      p_phone: "7175550148",
    });
  const total = async (jobId: string) => must("total", await adminClient().from("invoices").select("id, amount_cents, link_key").eq("job_id", jobId).neq("status", "void").single());
  /** Every field name in an answer, at any depth. */
  const fields = (value: unknown): string[] =>
    Array.isArray(value) ? value.flatMap(fields) : value === null || typeof value !== "object" ? [] : Object.entries(value).flatMap(([k, v]) => [k, ...fields(v)]);
  const refused = async (who: string, calls: Record<string, () => PromiseLike<{ error: { code: string } | null }>>) => {
    for (const [name, call] of Object.entries(calls)) expect((await call()).error?.code, `${who} ${name}`).toBe(NOT_THEIRS);
  };
  /** What whoever is going may do. */
  const taking = (client: TestClient, jobId: string) => ({
    quick_job_for_taker: () => client.rpc("quick_job_for_taker", { p_job: jobId }),
    set_quick_total: () => client.rpc("set_quick_total", { p_job: jobId, p_total_cents: 5000 }),
    quick_live_payment: () => client.rpc("quick_live_payment", { p_job: jobId }),
  });
  /** What only owner and office may do. */
  const running = (client: TestClient, jobId: string) => ({
    create_quick_job: () => make(client, "Refused", []),
    move_quick_job: () => client.rpc("move_quick_job", { p_job: jobId, p_scheduled_at: "2027-01-05T15:00:00Z" }),
    call_off_quick_job: () => client.rpc("call_off_quick_job", { p_job: jobId, p_reason: "Refused" }),
    quick_job_card: () => client.rpc("quick_job_card", { p_job: jobId }),
    record_offline_payment: () => client.rpc("record_offline_payment", { p_invoice: invoice, p_method: "cash", p_amount_cents: 1000, p_received_on: "2026-12-29" }),
    take_back_payment: () => client.rpc("take_back_payment", { p_payment: payment, p_reason: "Refused" }),
    start_refund: () => client.rpc("start_refund", { p_payment: payment, p_amount_cents: 100, p_reason: "Refused", p_reference: "Refused" }),
    money_list: () => client.rpc("money_list"),
  });

  beforeAll(async () => {
    const client = await signInAs(office);
    job = must("quick job", await make(client, "Proof sink", [crewLead.id, crew.id]));
    trackJob(job);
    otherJob = must("other quick job", await make(client, "Proof door", []));
    trackJob(otherJob);
    for (const person of [sub1, homeowner]) await addMemberAsFixture(job, person.id);
    const live = await total(job);
    invoice = live.id;
    key = live.link_key ?? "";
    // Part of the other one paid by check, so there is a payment to take back and refund.
    payment = must("check", await client.rpc("record_offline_payment", { p_invoice: (await total(otherJob)).id, p_method: "check", p_amount_cents: 5000, p_received_on: new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }), p_reference: "PROOF-QUICK" }));
  }, 60_000);

  it("control: owner and office read quick_jobs, the card and the total with its link", async () => {
    for (const person of [owner, office]) {
      const client = await signInAs(person);
      expect((await client.from("quick_jobs").select("*").eq("job_id", job)).data, person.role).toHaveLength(1);
      expect(ok("card", await client.rpc("quick_job_card", { p_job: job })), person.role).toMatchObject({ job_id: job, total: { key, amount_cents: TOTAL } });
      expect(ok("take", await client.rpc("quick_job_for_taker", { p_job: job })), person.role).toMatchObject({ job_id: job, total: { invoice, key } });
      const quick = (ok("money", await client.rpc("money_list")) as { invoices: { id: string; quick: boolean }[] }).invoices.find((i) => i.id === invoice);
      expect(quick, person.role).toMatchObject({ quick: true });
    }
  });

  it("control: whoever is going sees where to go, who to call and that job's total, and no fee, refund, reference, reason or email", async () => {
    for (const person of [crewLead, crew]) {
      const client = await signInAs(person);
      const take = ok("take", await client.rpc("quick_job_for_taker", { p_job: job }));
      expect(take, person.role).toMatchObject({ job_id: job, customer_phone: "7175550148", address: { line1: "12 Test Lane" }, total: { invoice, key, amount_cents: TOTAL, state: "open" } });
      const today = ok("today", await client.rpc("my_quick_jobs")) as { job_id: string }[];
      expect(today.map((t) => t.job_id), person.role).toContain(job);
      expect(today.map((t) => t.job_id), person.role).not.toContain(otherJob);
      // Today's list never carries a link.
      expect(fields(today), person.role).not.toContain("key");
      expect(fields([take, today]).filter((f) => /fee|refund|reference|reason|email|stripe|recorded/.test(f)), person.role).toEqual([]);
      expect(ok("live", await client.rpc("quick_live_payment", { p_job: job })), person.role).toBeNull();
    }
  });

  it("whoever is going can do nothing else to it, and nothing at all to another quick job", async () => {
    for (const person of [crewLead, crew]) {
      const client = await signInAs(person);
      await refused(person.role, running(client, job));
      await refused(`${person.role} other job`, taking(client, otherJob));
    }
  });

  it("other crew, trade partners and homeowners, on the job or not, are refused by every function", async () => {
    for (const person of [unassignedCrew, sub1, sub2, homeowner]) {
      const client = await signInAs(person);
      await refused(person.role, { ...taking(client, job), ...running(client, job) });
    }
    for (const person of [sub1, homeowner, owner, office]) await refused(person.role, { my_quick_jobs: async () => (await signInAs(person)).rpc("my_quick_jobs") });
    expect(ok("today", await (await signInAs(unassignedCrew)).rpc("my_quick_jobs"))).toEqual([]);
  });

  it("office can't refund a quick job either; an owner can", async () => {
    await refused("office", { start_refund: async () => (await signInAs(office)).rpc("start_refund", { p_payment: payment, p_amount_cents: 100, p_reason: "Refused", p_reference: "Refused" }) });
    ok("owner refund", await (await signInAs(owner)).rpc("start_refund", { p_payment: payment, p_amount_cents: 100, p_reason: "Proof", p_reference: "PROOF-QUICK" }));
  });

  it("only owner and office read the tables; nobody signed in writes them, or reads a link's key or the checks with Stripe", async () => {
    for (const person of [crewLead, crew, unassignedCrew, sub1, homeowner]) {
      const client = await signInAs(person);
      for (const [table, found] of Object.entries({
        quick_jobs: await client.from("quick_jobs").select("job_id").limit(1),
        invoices: await client.from("invoices").select("id").eq("id", invoice),
        payments: await client.from("payments").select("id").eq("id", payment),
      })) {
        expect(found.error, `${person.role} ${table}`).toBeNull();
        expect(found.data, `${person.role} ${table}`).toHaveLength(0);
      }
    }
    for (const person of [owner, office, crewLead, crew, sub1, homeowner]) {
      const client = await signInAs(person);
      await refused(person.role, {
        "select link_key": () => client.from("invoices").select("link_key").eq("id", invoice),
        "select quick_payment_checks": () => client.from("quick_payment_checks").select("*").limit(1),
        "insert quick_jobs": () => client.from("quick_jobs").insert({ job_id: jobC, scheduled_at: new Date().toISOString() }),
        "update quick_jobs": () => client.from("quick_jobs").update({ scheduled_at: new Date().toISOString() }).eq("job_id", job),
        "delete quick_jobs": () => client.from("quick_jobs").delete().eq("job_id", job),
      });
    }
    // The secret key can't rewrite one either.
    await refused("secret key", { "update quick_jobs": () => adminClient().from("quick_jobs").update({ scheduled_at: new Date().toISOString() }).eq("job_id", job) });
  });

  it("the link's functions and the checks with Stripe answer only the server: not a visitor holding the key, nor anyone signed in", async () => {
    const people: [string, TestClient][] = [["visitor", anonClient()]];
    for (const person of [owner, office, crew, homeowner]) people.push([person.role, await signInAs(person)]);
    for (const [who, client] of people) {
      await refused(who, {
        quick_pay_view: () => client.rpc("quick_pay_view", { p_key: key }),
        start_quick_payment: () => client.rpc("start_quick_payment", { p_key: key }),
        claim_payment_check: () => client.rpc("claim_payment_check", { p_payment: payment }),
        note_payment_declined: () => client.rpc("note_payment_declined", { p_payment: payment, p_declined: true }),
      });
    }
    const visitor = anonClient();
    await refused("visitor", { ...taking(visitor, job), ...running(visitor, job), my_quick_jobs: () => visitor.rpc("my_quick_jobs"), quick_jobs: () => visitor.from("quick_jobs").select("job_id").limit(1) });
    // Control: the server reads the page behind the key, and it names nobody.
    const page = ok("page", await adminClient().rpc("quick_pay_view", { p_key: key }));
    expect(page).toMatchObject({ state: "open", amount_cents: TOTAL });
    expect(JSON.stringify(page)).not.toMatch(/Proof Rosa|12 Test Lane|7175550148/);
  });

  it("someone taken off the job loses it at once, and nothing refused above changed anything", async () => {
    const client = await signInAs(crewLead);
    ok("control", await client.rpc("quick_job_for_taker", { p_job: job }));
    ok("remove", await (await signInAs(office)).rpc("remove_job_member", { p_job: job, p_user: crewLead.id }));
    await refused("crew_lead removed", taking(client, job));
    const kept = await total(job);
    expect(kept).toEqual({ id: invoice, amount_cents: TOTAL, link_key: key });
    expect((await adminClient().from("payments").select("id").eq("invoice_id", invoice)).data).toEqual([]);
    expect((await adminClient().from("quick_jobs").select("called_off_at").eq("job_id", job).single()).data).toEqual({ called_off_at: null });
    // Control: whoever is still going changes the total, and the old link stops being the job's.
    expect(ok("set", await (await signInAs(crew)).rpc("set_quick_total", { p_job: job, p_total_cents: 22000, p_replaces: invoice }))).toMatchObject({ ok: true });
    expect((await total(job)).amount_cents).toBe(22000);
    expect(ok("old page", await adminClient().rpc("quick_pay_view", { p_key: key }))).toMatchObject({ state: "replaced" });
  });
});

describe("messages reach only who is in the conversation (0055–0059; spec 2027-01-01 §10, §11)", () => {
  const KINDS = ["team", "company", "other company", "homeowner", "direct", "private"] as const;
  type Kind = (typeof KINDS)[number];
  const NAME = `Proof channel ${crypto.randomUUID().slice(0, 8)}`;
  const WORDS = `proof-words-${crypto.randomUUID().slice(0, 8)}`;
  const FILE = `proof-file-${crypto.randomUUID().slice(0, 8)}.pdf`;
  type Made = { conversation: string; message: string; file: string; to: Record<string, string>; by: TestIdentity };
  const made = new Map<Kind, Made>();
  let secondOwner: TestIdentity;
  let otherHomeowner: TestIdentity;
  let messageJob = "";

  const of = (kind: Kind): Made => {
    const found = made.get(kind);
    if (found === undefined) throw new Error(`no ${kind} conversation`);
    return found;
  };
  /** Everyone asked about, by a name a failure can say. */
  const everyone = () => ({ owner, secondOwner, office, crewLead, crew, unassignedCrew, sub1, sub2, homeowner, otherHomeowner });
  type Who = keyof ReturnType<typeof everyone>;
  /** Spec §10, one line each. The channel was made by the owner with the crew lead and the homeowner. */
  const READERS: Record<Kind, readonly Who[]> = {
    team: ["owner", "secondOwner", "office", "crewLead", "crew"],
    company: ["owner", "secondOwner", "office", "sub1"],
    "other company": ["owner", "secondOwner", "office", "sub2"],
    homeowner: ["owner", "secondOwner", "office", "homeowner"],
    direct: ["owner", "secondOwner", "office", "crew"],
    private: ["owner", "crewLead", "homeowner"],
  };
  const people = () => Object.entries(everyone()) as [Who, TestIdentity][];
  const ctxOf = (person: TestIdentity) => ctxFor(person, subCompanyOf(person));

  async function write(by: TestIdentity, to: Record<string, string>): Promise<Made> {
    const file = await uploadMessageFile(await ctxOf(by), PDF, "application/pdf", FILE);
    const message = crypto.randomUUID();
    const { data, error } = await (await signInAs(by)).rpc("send_message", { p_id: message, p_to: to, p_body: WORDS, p_files: [file] });
    if (error !== null) throw new Error(`send_message: ${error.message}`);
    const answer = data as { ok: boolean; conversation: string };
    if (!answer.ok) throw new Error("send_message was refused");
    return { conversation: answer.conversation, message, file, to, by };
  }

  beforeAll(async () => {
    secondOwner = await createIdentity({ role: "owner" });
    otherHomeowner = await createIdentity({ role: "homeowner" });
    messageJob = await createJob("Permission Proof Messages");
    for (const person of [crewLead, crew, sub1, sub2, homeowner]) await addMemberAsFixture(messageJob, person.id);
    made.set("team", await write(crew, { kind: "team", job: messageJob }));
    made.set("company", await write(sub1, { kind: "company", job: messageJob, company: sub1Company }));
    made.set("other company", await write(sub2, { kind: "company", job: messageJob, company: sub2Company }));
    made.set("homeowner", await write(homeowner, { kind: "homeowner", job: messageJob }));
    made.set("direct", await write(crew, { kind: "direct", person: crew.id }));
    const channel = await (await signInAs(owner)).rpc("create_channel", { p_name: NAME, p_people: [crewLead.id, homeowner.id] });
    if (channel.error !== null) throw new Error(`create_channel: ${channel.error.message}`);
    made.set("private", await write(owner, { conversation: channel.data }));
  }, 120_000);

  it.each(KINDS)("%s: read by exactly who the spec says; to anyone else it is the same as one that never existed", async (kind) => {
    const { conversation } = of(kind);
    for (const [who, person] of people()) {
      const client = await signInAs(person);
      const page = await client.rpc("conversation_page", { p_conversation: conversation });
      const allowed = READERS[kind].includes(who);
      expect((await client.rpc("can_read_conversation", { p_conversation: conversation })).data, `${who} ${kind}`).toBe(allowed);
      if (allowed) {
        expect(JSON.stringify(page.data), `${who} reads ${kind}`).toContain(WORDS);
        continue;
      }
      const never = await client.rpc("conversation_page", { p_conversation: crypto.randomUUID() });
      expect({ data: page.data, error: page.error }, `${who} refused ${kind}`).toEqual({ data: never.data, error: never.error });
      expect(JSON.stringify(page), `${who} refused ${kind}`).not.toContain(WORDS);
    }
  }, 60_000);

  it.each(KINDS)("%s: its file opens for exactly the same people, by app and by direct storage request", async (kind) => {
    const { file } = of(kind);
    for (const [who, person] of people()) {
      const allowed = READERS[kind].includes(who);
      expect([(await appLink(person, file)) !== null, await downloads(person, file)], `${who} ${kind} file`).toEqual([allowed, allowed]);
      const row = await (await signInAs(person)).from("files").select("id").eq("id", file);
      expect(row.data?.length, `${who} ${kind} file row`).toBe(allowed ? 1 : 0);
    }
  }, 120_000);

  it.each(KINDS)("%s: nobody outside it writes in it, marks it or changes what is in it, by its id or by what it is about", async (kind) => {
    const { conversation, message, to, by } = of(kind);
    for (const [who, person] of people()) {
      const client = await signInAs(person);
      const send = (target: Record<string, string>) => client.rpc("send_message", { p_id: crypto.randomUUID(), p_to: target, p_body: "x" });
      if (!READERS[kind].includes(who)) {
        for (const target of [{ conversation }, to]) expect((await send(target)).error?.code, `${who} writes ${kind}`).toBe("42501");
        expect((await client.rpc("mark_conversation_read", { p_conversation: conversation, p_seq: 1 })).error?.code, `${who} marks ${kind}`).toBe("42501");
      }
      // A message is its writer's to change: nobody else's, an owner included.
      if (person.id === by.id) continue;
      expect((await client.rpc("edit_message", { p_id: message, p_body: "x" })).error?.code, `${who} edits ${kind}`).toBe("42501");
      expect((await client.rpc("unsend_message", { p_id: message })).error?.code, `${who} unsends ${kind}`).toBe("42501");
    }
    const kept = await adminClient().from("messages").select("body, edited_at, unsent_at").eq("conversation_id", conversation);
    expect(kept.data).toEqual([{ body: WORDS, edited_at: null, unsent_at: null }]);
  }, 120_000);

  it("the inbox, a job's conversations, who can be written to and No reply needed are owner and office only", async () => {
    const { conversation } = of("homeowner");
    for (const [who, person] of people()) {
      const client = await signInAs(person);
      const answers = [
        await client.rpc("inbox_list"),
        await client.rpc("job_conversations", { p_job: messageJob }),
        await client.rpc("message_targets", { p_job: messageJob }),
        await client.rpc("clear_needs_answer", { p_conversation: conversation, p_seq: 0 }),
      ];
      const staff = person.role === "owner" || person.role === "office";
      expect(answers.map((a) => a.error?.code ?? null), who).toEqual(Array(4).fill(staff ? null : "42501"));
    }
  });

  it("everyone else lists exactly their own, and never learns another company has one", async () => {
    const expected: Partial<Record<Who, Kind[]>> = { crewLead: ["team", "private"], crew: ["team", "direct"], unassignedCrew: [], sub1: ["company"], sub2: ["other company"], homeowner: ["homeowner", "private"], otherHomeowner: [] };
    for (const [who, person] of people()) {
      const kinds = expected[who];
      if (kinds === undefined) continue;
      const { data, error } = await (await signInAs(person)).rpc("my_conversations");
      expect(error).toBeNull();
      // One nobody has written in yet has no id.
      const ids = (data as { id: string | null }[]).map((c) => c.id).filter((id) => id !== null);
      expect(ids.sort(), who).toEqual(kinds.map((k) => of(k).conversation).sort());
      if (who === "sub1") expect(JSON.stringify(data)).not.toContain("Proof Electric Co");
    }
  });

  it("only an owner who is in a channel runs it: another owner, office, and the people in it can't", async () => {
    const { conversation } = of("private");
    for (const [who, person] of people()) {
      const client = await signInAs(person);
      if (person.role !== "owner") expect((await client.rpc("create_channel", { p_name: "x", p_people: [] })).error?.code, `${who} makes`).toBe("42501");
      if (who === "owner") continue;
      const answers = [
        await client.rpc("channel_people", { p_conversation: conversation }),
        await client.rpc("add_to_channel", { p_conversation: conversation, p_user: person.id }),
        await client.rpc("remove_from_channel", { p_conversation: conversation, p_user: crewLead.id }),
        await client.rpc("close_channel", { p_conversation: conversation }),
      ];
      expect(answers.map((a) => a.error?.code), who).toEqual(Array(4).fill("42501"));
      expect(JSON.stringify(answers), who).not.toContain(NAME);
    }
    const control = await (await signInAs(owner)).rpc("channel_people", { p_conversation: conversation });
    expect((control.data as { id: string }[]).map((p) => p.id).sort()).toEqual([owner.id, crewLead.id, homeowner.id].sort());
  });

  it("a channel gives nothing away to another owner or office: not in lists, notifications, the history or the email queue", async () => {
    const { conversation, message, file } = of("private");
    const secrets = [NAME, WORDS, FILE];
    for (const person of [secondOwner, office]) {
      const client = await signInAs(person);
      for (const list of [await client.rpc("inbox_list"), await client.rpc("inbox_list", { p_find: NAME }), await client.rpc("job_conversations", { p_job: messageJob })]) {
        expect(list.error).toBeNull();
        expect(JSON.stringify(list.data)).not.toContain(conversation);
        expect(JSON.stringify(list.data)).not.toContain(NAME);
      }
      expect((await client.from("notifications").select("id").eq("entity_id", conversation)).data, person.role).toEqual([]);
    }
    const client = await signInAs(secondOwner);
    const history = await client.from("audit_log").select("*").in("row_id", [conversation, message, file]);
    expect(history.error).toBeNull();
    // Control: what happened is on record, who and when.
    expect((history.data ?? []).length).toBeGreaterThan(0);
    // The words, the file's name and the channel's are in nobody's history, whatever the conversation.
    const everywhere = await client.from("audit_log").select("*").in("row_id", KINDS.flatMap((k) => [of(k).conversation, of(k).message, of(k).file]));
    // An owner sees who was emailed and when, never what an email holds.
    expect((await client.from("outbound_operations").select("payload").limit(1)).error?.code).toBe("42501");
    const queue = await client.from("outbound_operations").select("operation_key, recipient, template, status, last_error").order("created_at", { ascending: false }).limit(500);
    expect([everywhere.error, queue.error]).toEqual([null, null]);
    for (const secret of secrets) {
      expect(JSON.stringify(everywhere.data)).not.toContain(secret);
      expect(JSON.stringify(queue.data)).not.toContain(secret);
    }
    // Nor does it say that one of these is a private channel.
    expect(JSON.stringify(history.data)).not.toContain('"private"');
  });

  it("nobody signed in reads or writes the message tables directly, owner and office included", async () => {
    const tables = ["conversations", "conversation_members", "conversation_reads", "messages", "message_files", "message_alerts"] as const;
    for (const [who, person] of people()) {
      const client = await signInAs(person);
      for (const table of tables) {
        expect((await client.from(table).select("*").limit(1)).error?.code, `${who} reads ${table}`).toBe("42501");
      }
      const { conversation, message } = of("private");
      const writes = [
        await client.from("conversation_members").insert({ conversation_id: conversation, user_id: person.id }),
        await client.from("messages").update({ body: "x" }).eq("id", message),
        await client.from("messages").delete().eq("id", message),
        await client.from("conversations").update({ closed_at: null }).eq("id", conversation),
      ];
      expect(writes.map((w) => w.error?.code), who).toEqual(Array(4).fill("42501"));
    }
  });

  it("a visitor runs none of it, and only the server runs the alerts", async () => {
    const { conversation } = of("team");
    const visitor = anonClient();
    for (const answer of [
      await visitor.rpc("inbox_list"),
      await visitor.rpc("my_conversations"),
      await visitor.rpc("conversation_page", { p_conversation: conversation }),
      await visitor.rpc("send_message", { p_id: crypto.randomUUID(), p_to: { conversation }, p_body: "x" }),
    ])
      expect(answer.error?.code).toBe("42501");
    for (const client of [visitor, await signInAs(owner)]) {
      expect((await client.rpc("queue_message_alerts")).error?.code).toBe("42501");
      expect((await client.rpc("message_alert_still_due", { p_key: "x" })).error?.code).toBe("42501");
    }
  });

  it("taken off the job or out of a channel, someone loses the words and the file at once", async () => {
    const off = await (await signInAs(owner)).rpc("remove_from_channel", { p_conversation: of("private").conversation, p_user: crewLead.id });
    expect(off.error).toBeNull();
    const gone = await adminClient().from("job_members").update({ removed_at: new Date().toISOString() }).eq("job_id", messageJob).eq("user_id", sub1.id).select("id");
    expect(gone.data).toHaveLength(1);
    for (const [person, kind] of [[crewLead, "private"], [sub1, "company"]] as const) {
      const client = await signInAs(person);
      expect((await client.rpc("can_read_conversation", { p_conversation: of(kind).conversation })).data).toBe(false);
      expect((await client.rpc("send_message", { p_id: crypto.randomUUID(), p_to: { conversation: of(kind).conversation }, p_body: "x" })).error?.code).toBe("42501");
      await expectNoAccess(person, of(kind).file);
      expect((await client.from("notifications").select("id").eq("entity_id", of(kind).conversation)).data).toEqual([]);
    }
  });
});

describe("field roles cannot select company_financial_settings or labor_rates", () => {
  it("control: the owner reads both", async () => {
    const client = await signInAs(owner);
    expect(((await client.from("company_financial_settings").select("id")).data ?? []).length).toBe(1);
    expect((await client.from("labor_rates").select("id").eq("id", laborRateId ?? "")).data).toHaveLength(1);
  });
  it("crew lead, crew, sub and homeowner get nothing from either table", async () => {
    for (const person of [crewLead, crew, sub1, homeowner]) {
      const client = await signInAs(person);
      const financial = await client.from("company_financial_settings").select("id");
      expect(financial.data ?? [], `${person.role} company_financial_settings`).toHaveLength(0);
      const rates = await client.from("labor_rates").select("id");
      expect(rates.data ?? [], `${person.role} labor_rates`).toHaveLength(0);
    }
  });
});

describe("staff pay is owner only (0037)", () => {
  let invitationId = "";
  beforeAll(async () => {
    const admin = adminClient();
    const pay = await admin.from("staff_pay").insert({ profile_id: crew.id, starts_on: "2026-01-01", pay_type: "hourly", amount_cents: 3700 });
    if (pay.error !== null) throw new Error(pay.error.message);
    const email = `p-${crypto.randomUUID()}@example.test`;
    invitedEmails.push(email);
    const { tokenHash } = createInvitationToken();
    const made = await admin
      .from("invitations")
      .insert({ email, display_name: "Pay Proof", intended_role: "crew", token_hash: tokenHash, expires_at: new Date(Date.now() + 86_400_000).toISOString(), invited_by: owner.id })
      .select("id")
      .single();
    if (made.error !== null) throw new Error(made.error.message);
    invitationId = made.data.id;
    const invPay = await admin.from("invitation_pay").insert({ invitation_id: invitationId, pay_type: "daily", amount_cents: 24000 });
    if (invPay.error !== null) throw new Error(invPay.error.message);
  });

  it("control: the owner reads both tables", async () => {
    const client = await signInAs(owner);
    expect((await client.from("staff_pay").select("id").eq("profile_id", crew.id)).data).toHaveLength(1);
    expect((await client.from("invitation_pay").select("invitation_id").eq("invitation_id", invitationId)).data).toHaveLength(1);
  });

  it("office, crew lead, crew, sub and homeowner read neither, their own pay included", async () => {
    for (const person of [office, crewLead, crew, sub1, homeowner]) {
      const client = await signInAs(person);
      expect((await client.from("staff_pay").select("id")).data ?? [], `${person.role} staff_pay`).toHaveLength(0);
      expect((await client.from("invitation_pay").select("invitation_id")).data ?? [], `${person.role} invitation_pay`).toHaveLength(0);
    }
  });

  it("nobody writes either table directly, the owner included", async () => {
    for (const person of [owner, office, crew]) {
      const client = await signInAs(person);
      const insert = await client.from("staff_pay").insert({ profile_id: crew.id, starts_on: "2026-02-01", pay_type: "hourly", amount_cents: 1 });
      expect(insert.error?.code, `${person.role} insert staff_pay`).toBe("42501");
      const update = await client.from("invitation_pay").update({ amount_cents: 1 }).eq("invitation_id", invitationId).select("invitation_id");
      expect(update.data ?? [], `${person.role} update invitation_pay`).toHaveLength(0);
    }
    const still = await adminClient().from("invitation_pay").select("amount_cents").eq("invitation_id", invitationId).single();
    expect(still.data?.amount_cents).toBe(24000);
  });

  it("everyone but the owner is refused by the pay functions (42501), and nothing changes", async () => {
    for (const person of [office, crewLead, crew, sub1, homeowner]) {
      const client = await signInAs(person);
      const calls = {
        set_staff_pay: () => client.rpc("set_staff_pay", { p_person: crew.id, p_type: "hourly", p_amount_cents: 1 }),
        staff_pay_now: () => client.rpc("staff_pay_now", { p_person: crew.id, p_day: "2026-06-01" }),
        invite_staff_with_pay: () =>
          client.rpc("invite_staff_with_pay", {
            p_email: `p-${crypto.randomUUID()}@example.test`,
            p_display_name: "Refused",
            p_role: "crew",
            p_token: createInvitationToken().token,
            p_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
            p_pay_type: "hourly",
            p_amount_cents: 1,
          }),
        add_staff_member: () => client.rpc("add_staff_member", { p_user: crypto.randomUUID(), p_email: "refused@example.test", p_display_name: "Refused", p_role: "crew" }),
      };
      for (const [name, call] of Object.entries(calls)) {
        const { error } = await call();
        expect(error?.code, `${person.role} ${name}`).toBe("42501");
      }
    }
    const pay = await adminClient().from("staff_pay").select("amount_cents").eq("profile_id", crew.id);
    expect(pay.data).toEqual([{ amount_cents: 3700 }]);
  });

  it("only owner and office list who has never signed in", async () => {
    for (const person of [owner, office]) {
      const { error } = await (await signInAs(person)).rpc("staff_never_signed_in");
      expect(error, `${person.role} staff_never_signed_in`).toBeNull();
    }
    for (const person of [crewLead, crew, sub1, homeowner]) {
      const { error } = await (await signInAs(person)).rpc("staff_never_signed_in");
      expect(error?.code, `${person.role} staff_never_signed_in`).toBe("42501");
    }
  });
});

describe("only the owner changes roles or invites owner and office", () => {
  it("the owner changes a staff role", async () => {
    const client = await signInAs(owner);
    expect((await client.rpc("set_user_role", { p_user: roleTarget.id, p_role: "crew_lead" })).error).toBeNull();
    expect(await profileRole(roleTarget.id)).toBe("crew_lead");
  });
  it("every other role is refused and the role stays as the owner set it", async () => {
    for (const person of [office, crewLead, crew, sub1, homeowner]) {
      const client = await signInAs(person);
      const { error } = await client.rpc("set_user_role", { p_user: roleTarget.id, p_role: "crew" });
      expect(error?.code, `${person.role} set_user_role`).toBe("42501");
    }
    expect(await profileRole(roleTarget.id)).toBe("crew_lead");
  });
  it("the owner invites owner and office", async () => {
    expect((await invite(owner, "owner")).errorCode).toBeNull();
    expect((await invite(owner, "office")).errorCode).toBeNull();
  });
  it("office cannot invite owner or office, but can invite crew (control)", async () => {
    expect((await invite(office, "owner")).errorCode).toBe("42501");
    expect((await invite(office, "office")).errorCode).toBe("42501");
    expect((await invite(office, "crew")).errorCode).toBeNull();
  });
  it("field roles cannot invite anyone", async () => {
    for (const person of [crewLead, crew, sub1, homeowner]) {
      for (const role of ["owner", "office", "crew"] as const) {
        expect((await invite(person, role)).errorCode, `${person.role} inviting ${role}`).toBe("42501");
      }
    }
  });
});

describe("invitations fail after expiry, after use and after revocation", () => {
  it("an expired invitation is refused and makes no account", async () => {
    const invitee = await createAuthOnlyUser();
    const { tokenHash, errorCode } = await invite(office, "crew", { email: invitee.email, jobId: jobA });
    expect(errorCode).toBeNull();
    const expired = await adminClient()
      .from("invitations")
      .update({ expires_at: new Date(Date.now() - 60_000).toISOString() })
      .eq("token_hash", tokenHash)
      .select("id");
    expect(expired.data).toHaveLength(1);
    const client = await signInAs(invitee);
    expect((await client.rpc("redeem_invitation", { p_token_hash: tokenHash })).error?.code).toBe("22023");
    expect(await profileRole(invitee.id)).toBeNull();
  });
  it("a used invitation cannot be used again", async () => {
    const invitee = await createAuthOnlyUser();
    const { tokenHash, errorCode } = await invite(office, "crew", { email: invitee.email, jobId: jobA });
    expect(errorCode).toBeNull();
    const client = await signInAs(invitee);
    expect((await client.rpc("redeem_invitation", { p_token_hash: tokenHash })).error).toBeNull();
    expect(await profileRole(invitee.id)).toBe("crew");
    expect((await client.rpc("redeem_invitation", { p_token_hash: tokenHash })).error?.code).toBe("22023");
  });
  it("a revoked invitation is refused and makes no account", async () => {
    const invitee = await createAuthOnlyUser();
    const { tokenHash, errorCode } = await invite(office, "crew", { email: invitee.email, jobId: jobA });
    expect(errorCode).toBeNull();
    const row = await adminClient().from("invitations").select("id").eq("token_hash", tokenHash).single();
    if (row.error !== null) throw new Error(row.error.message);
    expect((await (await signInAs(office)).rpc("revoke_invitation", { p_id: row.data.id })).error).toBeNull();
    const client = await signInAs(invitee);
    expect((await client.rpc("redeem_invitation", { p_token_hash: tokenHash })).error?.code).toBe("22023");
    expect(await profileRole(invitee.id)).toBeNull();
  });
});

describe("audit_log rejects update and delete from every role", () => {
  it("every signed-in role is refused", async () => {
    for (const person of [owner, office, crewLead, crew, sub1, homeowner]) {
      const client = await signInAs(person);
      const updated = await client.from("audit_log").update({ action: "delete" }).eq("row_id", roleTarget.id);
      expect(updated.error?.code, `${person.role} update`).toBe("42501");
      const deleted = await client.from("audit_log").delete().eq("row_id", roleTarget.id);
      expect(deleted.error?.code, `${person.role} delete`).toBe("42501");
    }
  });
  it("the secret key is refused too", async () => {
    const admin = adminClient();
    expect((await admin.from("audit_log").update({ action: "delete" }).eq("row_id", roleTarget.id)).error?.code).toBe("42501");
    expect((await admin.from("audit_log").delete().eq("row_id", roleTarget.id)).error?.code).toBe("42501");
  });
  it("control: the role change above is still on record", async () => {
    const { data, error } = await adminClient()
      .from("audit_log")
      .select("id")
      .eq("table_name", "profiles")
      .eq("row_id", roleTarget.id)
      .eq("action", "update");
    expect(error).toBeNull();
    expect((data ?? []).length).toBeGreaterThan(0);
  });
});
