// Lead photos straight to storage (Phase 2 spec §8) against Osborn Testing. Run by Chris: `npm run db:test -- direct-upload`.
import { createHash } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeImageDerivatives } from "~/lib/files/derivatives.server";
import { finishLeadPhotoUpload, startLeadPhotoUpload, sweepAbandonedLeadUploads } from "~/lib/files/direct-upload.server";
import { createLead, newLeadSchema, winLead } from "~/lib/leads.server";
import { adminClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { ctxFor } from "./support/ctx";
import { createIdentity, createJob, disposeIdentities, signInAs, trackJob, type TestIdentity } from "./support/identities";

const RUN = crypto.randomUUID().slice(0, 8);
let office: TestIdentity;
let crew: TestIdentity;
let leadId = "";
let photo: Buffer;

beforeAll(async () => {
  await ensureCompanySettings();
  office = await createIdentity({ role: "office", displayName: `Upload Office ${RUN}` });
  crew = await createIdentity({ role: "crew", displayName: `Upload Crew ${RUN}` });
  photo = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#8a6d3b" } }).jpeg().toBuffer();
  const { id } = await createLead(
    await ctxFor(office),
    newLeadSchema.parse({
      name: `Upload Test ${RUN}`,
      phone: "7175550148",
      address_line1: "1 Upload St",
      city: "Carlisle",
      description: "Porch",
      source: "website",
      ownerId: office.id,
      nextStep: "Call back",
      nextStepDue: "2030-01-02T10:00",
    }),
    "America/New_York",
    () => Promise.resolve({ status: "unavailable" as const }),
  );
  leadId = id;
});

afterAll(async () => {
  const admin = adminClient();
  const failures: string[] = [];
  const files = await admin.from("files").select("id, path").eq("lead_id", leadId);
  if (files.error !== null) failures.push(files.error.message);
  const paths = (files.data ?? []).map((f) => f.path);
  if (paths.length > 0) {
    const removed = await admin.storage.from("private-files").remove(paths);
    if (removed.error !== null) failures.push(removed.error.message);
  }
  const lead = await admin.from("leads").select("customer_id, property_id").eq("id", leadId).single();
  for (const [name, run] of [
    ["files", () => admin.from("files").delete().eq("lead_id", leadId).not("derivative_of", "is", null)],
    ["file originals", () => admin.from("files").delete().eq("lead_id", leadId)],
    ["notifications", () => admin.from("notifications").delete().eq("entity_id", leadId)],
    ["job", () => admin.from("jobs").delete().eq("lead_id", leadId)],
    ["activity", () => admin.from("lead_activities").delete().eq("lead_id", leadId)],
    ["lead", () => admin.from("leads").delete().eq("id", leadId)],
    ["property", () => admin.from("properties").delete().eq("id", lead.data?.property_id ?? "")],
    ["customer", () => admin.from("customers").delete().eq("id", lead.data?.customer_id ?? "")],
  ] as const) {
    const { error } = await run();
    if (error !== null) failures.push(`${name}: ${error.message}`);
  }
  try {
    await disposeIdentities();
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
  }
  if (failures.length > 0) throw new Error(`Cleanup failed:\n${failures.join("\n")}`);
});

const declared = (bytes: Buffer) => ({
  to: { leadId },
  mimeType: "image/jpeg" as const,
  byteSize: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex"),
  originalName: "porch.jpg",
});

async function put(signedUrl: string, bytes: Buffer): Promise<void> {
  const response = await fetch(signedUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg", "x-upsert": "false" }, body: new Blob([new Uint8Array(bytes)]) });
  expect(response.ok).toBe(true);
}

describe("lead photos straight to storage", () => {
  it("office signs, uploads and finishes a lead photo: ready, office-only, with derivatives", async () => {
    const ctx = await ctxFor(office);
    const { fileId, signedUrl } = await startLeadPhotoUpload(ctx, declared(photo));
    await put(signedUrl, photo);
    await finishLeadPhotoUpload(ctx, adminClient(), fileId);
    const { data } = await adminClient().from("files").select("status, audience, variant").or(`id.eq.${fileId},derivative_of.eq.${fileId}`);
    expect(data?.map((f) => f.variant).sort()).toEqual(["original", "w1600", "w400"]);
    expect(new Set(data?.map((f) => `${f.status}/${f.audience}`))).toEqual(new Set(["ready/office"]));
  });

  it("bytes that don't match what was declared are refused and nothing is left", async () => {
    const ctx = await ctxFor(office);
    const other = await sharp({ create: { width: 10, height: 10, channels: 3, background: "#000000" } }).jpeg().toBuffer();
    const { fileId, signedUrl } = await startLeadPhotoUpload(ctx, declared(photo));
    await put(signedUrl, other);
    await expect(finishLeadPhotoUpload(ctx, adminClient(), fileId)).rejects.toThrow("didn't upload completely");
    const { data } = await adminClient().from("files").select("id").eq("id", fileId);
    expect(data).toHaveLength(0);
  });

  it("a photo added after Win belongs to the job too, derivatives included (Phase 2 final review #5)", async () => {
    const ctx = await ctxFor(office);
    const jobId = await winLead(ctx, leadId, { jobName: `Upload Job ${RUN}`, invite: false });
    trackJob(jobId);
    const { fileId, signedUrl } = await startLeadPhotoUpload(ctx, declared(photo));
    await put(signedUrl, photo);
    await finishLeadPhotoUpload(ctx, adminClient(), fileId);
    const { data } = await adminClient().from("files").select("job_id").or(`id.eq.${fileId},derivative_of.eq.${fileId}`);
    expect(data?.map((f) => f.job_id)).toEqual([jobId, jobId, jobId]);
  });

  it("finishing the same upload twice makes one set of derivatives (Phase 2 final review #10)", async () => {
    const ctx = await ctxFor(office);
    const { fileId, signedUrl } = await startLeadPhotoUpload(ctx, declared(photo));
    await put(signedUrl, photo);
    // One finish makes the photo; the other either sees it ready or is told it is still being finished (deep review:
    // a repeat never reports success for a photo that isn't ready).
    const results = await Promise.allSettled([finishLeadPhotoUpload(ctx, adminClient(), fileId), finishLeadPhotoUpload(ctx, adminClient(), fileId)]);
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
    for (const r of results) if (r.status === "rejected") expect(String(r.reason)).toContain("still being finished");
    const { data } = await adminClient().from("files").select("variant").eq("derivative_of", fileId);
    expect(data?.map((f) => f.variant).sort()).toEqual(["w1600", "w400"]);
    const original = await adminClient().from("files").select("status").eq("id", fileId).single();
    expect(original.data?.status).toBe("ready");
  });

  it("a finish that fails part-way leaves no copies behind, and trying again makes the photo ready (deep review)", async () => {
    const ctx = await ctxFor(office);
    const { fileId, signedUrl } = await startLeadPhotoUpload(ctx, declared(photo));
    await put(signedUrl, photo);
    // The second copy is refused by the database (a type files can't hold), after the first was already made.
    const failing = async (bytes: Buffer) => {
      const [first] = await makeImageDerivatives(bytes);
      if (first === undefined) throw new Error("no derivative");
      return [first, { ...first, variant: "w400" as const, mimeType: "image/gif" }];
    };
    await expect(finishLeadPhotoUpload(ctx, adminClient(), fileId, failing)).rejects.toThrow();
    const left = await adminClient().from("files").select("id").eq("derivative_of", fileId);
    expect(left.data).toHaveLength(0);
    const pending = await adminClient().from("files").select("status").eq("id", fileId).single();
    expect(pending.data?.status).toBe("pending");
    await finishLeadPhotoUpload(ctx, adminClient(), fileId);
    const { data } = await adminClient().from("files").select("variant, status").or(`id.eq.${fileId},derivative_of.eq.${fileId}`);
    expect(data?.map((f) => f.variant).sort()).toEqual(["original", "w1600", "w400"]);
    expect(new Set(data?.map((f) => f.status))).toEqual(new Set(["ready"]));
  });

  it("an upload abandoned for more than a day is removed; a recent one and finished photos stay (deep review)", async () => {
    const ctx = await ctxFor(office);
    const old = await startLeadPhotoUpload(ctx, declared(photo));
    await put(old.signedUrl, photo);
    const recent = await startLeadPhotoUpload(ctx, declared(photo));
    const aged = await adminClient()
      .from("files")
      .update({ created_at: new Date(Date.now() - 25 * 3_600_000).toISOString() })
      .eq("id", old.fileId)
      .select("id");
    expect(aged.data).toHaveLength(1);
    const readyBefore = await adminClient().from("files").select("id").eq("lead_id", leadId).eq("status", "ready");
    expect(await sweepAbandonedLeadUploads(adminClient(), new Date())).toBeGreaterThanOrEqual(1);
    expect((await adminClient().from("files").select("id").eq("id", old.fileId)).data).toHaveLength(0);
    expect((await adminClient().from("files").select("id").eq("id", recent.fileId)).data).toHaveLength(1);
    const readyAfter = await adminClient().from("files").select("id").eq("lead_id", leadId).eq("status", "ready");
    expect(readyAfter.data?.length).toBe(readyBefore.data?.length);
    const stored = await adminClient().storage.from("private-files").download(`${old.fileId}/original`);
    expect(stored.error).not.toBeNull();
  });

  it("crew cannot start a lead photo upload, or read one by its storage path", async () => {
    await expect(startLeadPhotoUpload(await ctxFor(crew), declared(photo))).rejects.toThrow();
    const { data } = await adminClient().from("files").select("path").eq("lead_id", leadId).eq("status", "ready").limit(1).single();
    const download = await (await signInAs(crew)).storage.from("private-files").download(data?.path ?? "");
    expect(download.error).not.toBeNull();
  });

  it("the photo of a check goes onto its job and no lead, for owner and office only", async () => {
    const jobId = await createJob(`Check photo ${RUN}`);
    const ctx = await ctxFor(office);
    const input = { ...declared(photo), to: { jobId } };
    const { fileId, signedUrl } = await startLeadPhotoUpload(ctx, input);
    await put(signedUrl, photo);
    await finishLeadPhotoUpload(ctx, adminClient(), fileId);
    const { data } = await adminClient().from("files").select("id, path, status, audience, job_id, lead_id").eq("job_id", jobId);
    expect(data?.find((f) => f.id === fileId)).toMatchObject({ status: "ready", audience: "office", job_id: jobId, lead_id: null });
    await expect(startLeadPhotoUpload(await ctxFor(crew), input)).rejects.toThrow();
    await expect(startLeadPhotoUpload(ctx, { ...input, to: { jobId: crypto.randomUUID() } })).rejects.toThrow();
    await adminClient().storage.from("private-files").remove((data ?? []).map((f) => f.path));
    await adminClient().from("files").delete().eq("job_id", jobId).not("derivative_of", "is", null);
    await adminClient().from("files").delete().eq("job_id", jobId);
  });
});
