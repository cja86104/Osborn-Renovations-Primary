/**
 * The cron's clean-up of contract PDFs that never went out (0044, app/lib/contracts.server.ts): it removes what a cut-off
 * Send or execution left, and never a contract someone filed on a job or shared with a person.
 */
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { sweepUnsentContractPdfs } from "~/lib/contracts.server";
import { adminClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { createIdentity, createJob, disposeIdentities } from "./support/identities";

const made: { id: string; path: string }[] = [];

async function contractPdf(over: { job_id?: string; created_at?: string }): Promise<string> {
  const id = randomUUID();
  const path = `${id}/original`;
  const bytes = new TextEncoder().encode(`%PDF-1.4\n%${id}\n`);
  const admin = adminClient();
  const stored = await admin.storage.from("private-files").upload(path, bytes, { contentType: "application/pdf" });
  if (stored.error !== null) throw new Error(stored.error.message);
  made.push({ id, path });
  const row = await admin.from("files").insert({
    id,
    bucket: "private-files",
    path,
    audience: "named_users",
    status: "ready",
    mime_type: "application/pdf",
    byte_size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    document_kind: "contract",
    created_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
    ...over,
  });
  if (row.error !== null) throw new Error(row.error.message);
  return id;
}

beforeAll(ensureCompanySettings);
afterAll(async () => {
  const admin = adminClient();
  const objects = await admin.storage.from("private-files").remove(made.map((f) => f.path));
  if (objects.error !== null) throw new Error(objects.error.message);
  const rows = await admin.from("files").delete().in("id", made.map((f) => f.id));
  if (rows.error !== null) throw new Error(rows.error.message);
  await disposeIdentities();
});

it("removes an unsent contract PDF after an hour, and keeps a recent one, one filed on a job and one shared with someone", async () => {
  const admin = adminClient();
  const homeowner = await createIdentity({ role: "homeowner" });
  const unsent = await contractPdf({});
  const recent = await contractPdf({ created_at: new Date().toISOString() });
  const onJob = await contractPdf({ job_id: await createJob("Contract PDF sweep") });
  const shared = await contractPdf({});
  const grant = await admin.from("file_grants").insert({ file_id: shared, user_id: homeowner.id });
  if (grant.error !== null) throw new Error(grant.error.message);
  await sweepUnsentContractPdfs(admin, new Date());
  const left = await admin.from("files").select("id").in("id", [unsent, recent, onJob, shared]);
  expect(left.data?.map((f) => f.id).sort()).toEqual([recent, onJob, shared].sort());
});
