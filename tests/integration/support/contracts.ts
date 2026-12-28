// Contract fixtures for integration and browser tests in the shared Osborn Testing installation (Phase 4): a job won
// from a lead with its contract sent the way the app sends one, by the office person's own calls. Everything is removed
// by disposeLeads (removeContractsOfJobs below), then the template version by disposeContractTemplate.
import { createHash, randomUUID } from "node:crypto";
import { adminClient } from "./clients";
import { signInAs, type TestIdentity } from "./identities";
import { createLeadFixture, estimateWithVersionFixture } from "./leads";

export type FixtureSigner = { name: string; email: string };
export type SentContract = {
  jobId: string;
  contractId: string;
  revisionId: string;
  sha256: string;
  /** Homeowners in the order given, each with their own link key. */
  requests: { id: string; email: string; key: string }[];
  ownerRequestId: string;
};

const createdTemplateVersions: number[] = [];

/**
 * Saves a contract template with one plain section and one marked "Initial here", as the newest version (Send uses the
 * newest). Any template the company has saved stays; disposeContractTemplate removes this one.
 */
export async function createContractTemplateFixture(owner: TestIdentity, label: string): Promise<void> {
  const session = await signInAs(owner);
  const { data, error } = await session.rpc("save_contract_template", {
    p_sections: [
      { key: null, title: `Scope of work ${label}`, text: "The work described in this contract.", initial: false },
      { key: null, title: `Changes to the work ${label}`, text: "Changes are made in writing and signed.", initial: true },
    ],
  });
  if (error !== null) throw new Error(`contract template fixture: ${error.message}`);
  createdTemplateVersions.push(data);
}

/** Removes the fixture's template versions; run after disposeLeads, since a version a contract uses can't go. */
export async function disposeContractTemplate(): Promise<void> {
  const numbers = createdTemplateVersions.splice(0);
  if (numbers.length === 0) return;
  const { data, error } = await adminClient().from("contract_template_versions").delete().in("number", numbers).select("number");
  if (error !== null) throw new Error(`contract template versions: ${error.message}`);
  if (data.length !== numbers.length) throw new Error(`contract template versions: removed ${String(data.length)} of ${String(numbers.length)}`);
}

/** A stand-in PDF, stored and recorded with the secret key as a contract's (or an invoice's) file. */
async function storePdf(uploadedBy: string | null, kind: "contract" | "invoice" = "contract"): Promise<{ fileId: string; sha256: string }> {
  const admin = adminClient();
  const fileId = randomUUID();
  const path = `${fileId}/original`;
  const bytes = new TextEncoder().encode(`%PDF-1.4\n%stand-in ${fileId}\n`);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const stored = await admin.storage.from("private-files").upload(path, bytes, { contentType: "application/pdf" });
  if (stored.error !== null) throw new Error(`contract pdf object: ${stored.error.message}`);
  const file = await admin.from("files").insert({
    id: fileId,
    bucket: "private-files",
    path,
    audience: "named_users",
    status: "ready",
    mime_type: "application/pdf",
    byte_size: bytes.length,
    sha256,
    document_kind: kind,
    uploaded_by: uploadedBy,
  });
  if (file.error !== null) throw new Error(`contract pdf record: ${file.error.message}`);
  return { fileId, sha256 };
}

/** A lead of `office`'s with a saved kitchen estimate, won into a job with nothing sent: priced from picks agreed in person. */
export async function wonJobFixture(office: TestIdentity, templateId: string, name: string): Promise<{ jobId: string; source: { version: string; picks: Record<string, string> } }> {
  const lead = await createLeadFixture({ name, ownerId: office.id });
  const estimateId = await estimateWithVersionFixture(office, lead.leadId, templateId);
  const admin = adminClient();
  const version = await admin.from("estimate_versions").select("id").eq("estimate_id", estimateId).single();
  if (version.error !== null) throw new Error(`contract fixture version: ${version.error.message}`);
  const sections = await admin.from("estimate_version_sections").select("id").eq("version_id", version.data.id);
  if (sections.error !== null) throw new Error(`contract fixture sections: ${sections.error.message}`);
  const better = await admin.from("estimate_version_options").select("id, section_id").in("section_id", sections.data.map((x) => x.id)).eq("name", "Better");
  if (better.error !== null) throw new Error(`contract fixture options: ${better.error.message}`);
  const picks = Object.fromEntries(better.data.map((o) => [o.section_id, o.id]));
  const session = await signInAs(office);
  const won = await session.rpc("win_lead", { p_lead: lead.leadId, p_job_name: name });
  if (won.error !== null) throw new Error(`contract fixture win: ${won.error.message}`);
  return { jobId: won.data, source: { version: version.data.id, picks } };
}

/** Saves the draft and sends it (prepare, a stored PDF, finish) as `office`. Calling it again sends the next revision. */
export async function sendContractFixture(
  office: TestIdentity,
  job: { jobId: string; source: { version: string; picks: Record<string, string> } },
  signers: FixtureSigner[],
): Promise<SentContract> {
  const session = await signInAs(office);
  const saved = await session.rpc("save_contract_draft", {
    p_job: job.jobId,
    p_draft: {
      source: job.source,
      // Cabinets · Better $11,950.00 and Demolition $1,450.00.
      schedule: [
        { name: "Deposit", amount_cents: 446667, due_kind: "on_signing", due_on: null, stage: null },
        { name: "Cabinets installed", amount_cents: 446667, due_kind: "at_stage", due_on: null, stage: "Cabinets set and level" },
        { name: "Completion", amount_cents: 446666, due_kind: "on_date", due_on: "2027-03-26", stage: null },
      ],
      start_on: "2027-02-08",
      finish_on: "2027-03-26",
      signers,
      include_insurance: false,
      trade_partner_ids: [],
    },
  });
  if (saved.error !== null) throw new Error(`contract fixture draft: ${saved.error.message}`);
  const prepared = await session.rpc("prepare_contract", { p_contract: saved.data });
  if (prepared.error !== null) throw new Error(`contract fixture prepare: ${prepared.error.message}`);
  const pdf = await storePdf(office.id);
  const finished = await session.rpc("finish_contract_send", { p_revision: prepared.data, p_pdf_file: pdf.fileId, p_sha256: pdf.sha256 });
  if (finished.error !== null) throw new Error(`contract fixture send: ${finished.error.message}`);
  const requests = await adminClient().from("signing_requests").select("id, signer_role, signer_email, link_key").eq("document_id", prepared.data);
  if (requests.error !== null) throw new Error(`contract fixture requests: ${requests.error.message}`);
  const owner = requests.data.find((r) => r.signer_role === "owner");
  if (owner === undefined) throw new Error("contract fixture: no owner request");
  return {
    jobId: job.jobId,
    contractId: saved.data,
    revisionId: prepared.data,
    sha256: pdf.sha256,
    requests: signers.map((s) => {
      const r = requests.data.find((x) => x.signer_email === s.email);
      if (r?.link_key == null) throw new Error(`contract fixture: no request for ${s.email}`);
      return { id: r.id, email: s.email, key: r.link_key };
    }),
    ownerRequestId: owner.id,
  };
}

/** A homeowner opens their link and signs, initialing every marked section, as the signing page does. */
export async function homeownerSignsFixture(homeowner: TestIdentity, name: string, key: string): Promise<void> {
  const session = await signInAs(homeowner);
  const redeemed = await session.rpc("redeem_signing_link", { p_key: key });
  if (redeemed.error !== null) throw new Error(`open signing link fixture: ${redeemed.error.message}`);
  const { data, error } = await adminClient().from("signing_requests").select("id, document_sha256, initials_required").eq("link_key", key).single();
  if (error !== null) throw new Error(`signing request fixture: ${error.message}`);
  const signed = await session.rpc("sign_document", {
    p_request: data.id,
    p_sha256: data.document_sha256,
    p_typed_name: name,
    p_method: "typed",
    p_initials: Object.fromEntries(data.initials_required.map((k) => [k, "DM"])),
  });
  if (signed.error !== null) throw new Error(`homeowner sign fixture: ${signed.error.message}`);
  if (!(signed.data as { ok: boolean }).ok) throw new Error("homeowner sign fixture: refused");
}

/** The owner countersigns and the executed PDF is recorded, as the server does after the last signature. */
export async function countersignFixture(owner: TestIdentity, sent: SentContract): Promise<void> {
  const session = await signInAs(owner);
  const signed = await session.rpc("sign_document", { p_request: sent.ownerRequestId, p_sha256: sent.sha256, p_typed_name: "Fixture Owner", p_method: "typed" });
  if (signed.error !== null) throw new Error(`countersign fixture: ${signed.error.message}`);
  const result = signed.data as { ok: boolean; reason: string | null; last: boolean };
  if (!result.ok || !result.last) throw new Error(`countersign fixture: ${result.reason ?? "someone hasn't signed yet"}`);
  const pdf = await storePdf(null);
  const done = await adminClient().rpc("finish_contract_execution", { p_revision: sent.revisionId, p_pdf_file: pdf.fileId, p_sha256: pdf.sha256 });
  if (done.error !== null) throw new Error(`execute fixture: ${done.error.message}`);
}

/** Bills the stage payment (Cabinets installed, $4,466.67) and sends its invoice, as `office` does. Its id. */
export async function sendInvoiceFixture(office: TestIdentity, contractId: string): Promise<string> {
  const session = await signInAs(office);
  const billed = await session.rpc("bill_payment", { p_contract: contractId, p_sort: 1 });
  if (billed.error !== null) throw new Error(`bill fixture: ${billed.error.message}`);
  const prepared = await session.rpc("prepare_invoice_send", { p_invoice: billed.data });
  if (prepared.error !== null) throw new Error(`invoice prepare fixture: ${prepared.error.message}`);
  const pdf = await storePdf(null, "invoice");
  const sent = await session.rpc("finish_invoice_send", { p_invoice: billed.data, p_day: (prepared.data as { day: string }).day, p_pdf_file: pdf.fileId, p_sha256: pdf.sha256 });
  if (sent.error !== null) throw new Error(`invoice send fixture: ${sent.error.message}`);
  if (!sent.data) throw new Error("invoice send fixture: it was already sent");
  return billed.data;
}

/**
 * Removes the contracts of these jobs with everything about them: signing requests (signatures go with them),
 * deliveries, queued email, notifications, the revisions and their PDFs. A job can't be removed before its contract.
 */
export async function removeContractsOfJobs(jobIds: string[]): Promise<void> {
  if (jobIds.length === 0) return;
  const admin = adminClient();
  const must = <T>(what: string, r: { data: T; error: { message: string } | null }): T => {
    if (r.error !== null) throw new Error(`${what}: ${r.error.message}`);
    return r.data;
  };
  const contracts = must("read contracts", await admin.from("contracts").select("id").in("job_id", jobIds)) ?? [];
  if (contracts.length === 0) return;
  const contractIds = contracts.map((c) => c.id);
  const revisions = must("read revisions", await admin.from("contract_revisions").select("id, sent_pdf_file_id, executed_pdf_file_id").in("contract_id", contractIds)) ?? [];
  const revisionIds = revisions.map((r) => r.id);
  const fileIds = revisions.flatMap((r) => [r.sent_pdf_file_id, r.executed_pdf_file_id]).filter((id) => id !== null);
  const requests = must("read requests", await admin.from("signing_requests").select("id").eq("document_kind", "contract").in("document_id", revisionIds)) ?? [];
  const deliveries = must("read deliveries", await admin.from("document_deliveries").select("id").eq("document_kind", "contract").in("document_id", revisionIds)) ?? [];
  for (const prefix of [...requests.map((r) => `contract:${r.id}:`), ...deliveries.map((d) => `contract_executed:${d.id}:`)]) {
    must("queued contract email", await admin.from("outbound_operations").delete().like("operation_key", `${prefix}%`));
  }
  // Contract events notify every active owner and office, real people included: their items and any email for them go.
  const notifications = must("read contract notifications", await admin.from("notifications").select("id").in("entity_id", contractIds)) ?? [];
  if (notifications.length > 0) {
    must("emails about contracts", await admin.from("outbound_operations").delete().in("operation_key", notifications.map((n) => `notification:${n.id}`)));
    must("contract notifications", await admin.from("notifications").delete().in("id", notifications.map((n) => n.id)));
  }
  must("deliveries", await admin.from("document_deliveries").delete().eq("document_kind", "contract").in("document_id", revisionIds));
  must("signing requests", await admin.from("signing_requests").delete().eq("document_kind", "contract").in("document_id", revisionIds));
  // Invoices hold their contract (0049). The cron can bill it again in between, so that is tried again.
  for (let attempt = 1; ; attempt += 1) {
    const invoices = must("read invoices", await admin.from("invoices").select("id, pdf_file_id").in("contract_id", contractIds)) ?? [];
    const invoiceIds = invoices.map((i) => i.id);
    // Payments hold their invoice (0050); their returns and refunds go with them.
    const paid = must("read payments", await admin.from("payments").select("id, refunds(id)").in("invoice_id", invoiceIds)) ?? [];
    for (const { id } of paid.flatMap((x) => x.refunds)) must("queued refund email", await admin.from("outbound_operations").delete().like("operation_key", `refund:${id}:%`));
    const payments = must("payments", await admin.from("payments").delete().in("invoice_id", invoiceIds).select("id")) ?? [];
    for (const { id } of payments) {
      for (const template of ["payment_received", "payment_failed"]) must("queued payment email", await admin.from("outbound_operations").delete().like("operation_key", `${template}:${id}:%`));
    }
    must("invoices", await admin.from("invoices").delete().in("id", invoiceIds));
    fileIds.push(...invoices.map((i) => i.pdf_file_id).filter((id) => id !== null));
    for (const id of invoiceIds) must("queued invoice email", await admin.from("outbound_operations").delete().like("operation_key", `invoice:${id}:%`));
    const told = must("read invoice notifications", await admin.from("notifications").select("id").in("entity_id", invoiceIds)) ?? [];
    if (told.length > 0) {
      must("emails about invoices", await admin.from("outbound_operations").delete().in("operation_key", told.map((n) => `notification:${n.id}`)));
      must("invoice notifications", await admin.from("notifications").delete().in("id", told.map((n) => n.id)));
    }
    const removed = await admin.from("contracts").delete().in("id", contractIds);
    if (removed.error?.code === "23503" && attempt < 3) continue;
    must("contracts", removed);
    break;
  }
  if (fileIds.length === 0) return;
  const files = must("read contract files", await admin.from("files").select("path").in("id", fileIds)) ?? [];
  must("contract file objects", await admin.storage.from("private-files").remove(files.map((f) => f.path)));
  must("contract files", await admin.from("files").delete().in("id", fileIds));
}
