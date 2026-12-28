/**
 * Sending an invoice against Osborn Testing (0049, app/lib/invoices.server.ts): the PDF is drawn from the signed
 * contract, stored, recorded with its fingerprint and opened to the homeowner who signed; and the cron's clean-up of
 * invoice PDFs that never went out, which never takes one filed on a job or shared with a person.
 */
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { raiseDueInvoices, sendInvoiceFrom, sweepUnsentInvoicePdfs } from "~/lib/invoices.server";
import type { PdfBrand } from "~/lib/proposal-pdf.server";
import { adminClient, type TestClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { countersignFixture, createContractTemplateFixture, disposeContractTemplate, homeownerSignsFixture, sendContractFixture, wonJobFixture, type SentContract } from "./support/contracts";
import { createAuthOnlyUser, createIdentity, createJob, disposeIdentities, signInAs, type TestIdentity } from "./support/identities";
import { createKitchenTemplateFixture, disposeLeads, disposeTemplates } from "./support/leads";

const RUN = randomUUID().slice(0, 8);
const brand: PdfBrand = { companyName: "Invoice Test Co", logo: null, primary: "#0F2340", secondary: "#C8A878", phone: null, email: null, addressLines: [], timezone: "America/New_York" };
const letter = { brand: () => Promise.resolve(brand), portalAddress: "app.example.test", online: true };
const swept: { id: string; path: string }[] = [];
let owner: TestIdentity | undefined;

beforeAll(ensureCompanySettings);
afterAll(async () => {
  const failures: string[] = [];
  const step = async (what: string, run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (error) {
      failures.push(`${what}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  if (swept.length > 0) {
    await step("swept objects", async () => {
      const { error } = await adminClient().storage.from("private-files").remove(swept.map((f) => f.path));
      if (error !== null) throw new Error(error.message);
    });
    await step("swept files", async () => {
      const { error } = await adminClient().from("files").delete().in("id", swept.map((f) => f.id));
      if (error !== null) throw new Error(error.message);
    });
  }
  await step("leads", () => disposeLeads(owner));
  await step("contract template", disposeContractTemplate);
  await step("templates", disposeTemplates);
  await step("identities", disposeIdentities);
  if (failures.length > 0) throw new Error(failures.join("\n"));
}, 120_000);

describe("sending", () => {
  let office: TestIdentity;
  let homeowner: TestIdentity;
  let sent: SentContract;

  beforeAll(async () => {
    owner = await createIdentity({ role: "owner" });
    office = await createIdentity({ role: "office" });
    homeowner = await createAuthOnlyUser();
    const templateId = await createKitchenTemplateFixture(`Invoice kitchen ${RUN}`);
    await createContractTemplateFixture(owner, RUN);
    sent = await sendContractFixture(office, await wonJobFixture(office, templateId, `Invoice ${RUN}`), [{ name: "Dana Miller", email: homeowner.email }]);
    await homeownerSignsFixture(homeowner, "Dana Miller", sent.requests[0]?.key ?? "");
    await countersignFixture(owner, sent);
  }, 120_000);

  /** Sends it, then checks the record, the stored file and who can open it. */
  async function sendAndCheck(db: TestClient, invoiceId: string, sentBy: string | null) {
    const admin = adminClient();
    expect(await sendInvoiceFrom(db, admin, letter, invoiceId)).toBe(true);
    const invoice = await admin.from("invoices").select("status, pdf_file_id, pdf_sha256, sent_by, file:files!invoices_pdf_file_id_fkey(path, status, document_kind, audience, original_name)").eq("id", invoiceId).single();
    if (invoice.error !== null) throw new Error(invoice.error.message);
    expect(invoice.data).toMatchObject({ status: "open", sent_by: sentBy, file: { status: "ready", document_kind: "invoice", audience: "named_users" } });
    const path = invoice.data.file?.path ?? "";
    const theirs = await (await signInAs(homeowner)).storage.from("private-files").download(path);
    if (theirs.error !== null) throw new Error(theirs.error.message);
    const bytes = new Uint8Array(await theirs.data.arrayBuffer());
    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe("%PDF-");
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(invoice.data.pdf_sha256);
  }

  it("the office sends the signing payment, and the homeowner who signed can open its PDF", async () => {
    await raiseDueInvoices(adminClient(), sent.contractId);
    const made = await adminClient().from("invoices").select("id, sort").eq("contract_id", sent.contractId);
    if (made.error !== null) throw new Error(made.error.message);
    expect(made.data).toHaveLength(1);
    await sendAndCheck(await signInAs(office), made.data[0]?.id ?? "", office.id);
  });

  it("the server sends one the same way, with nobody recorded as the sender", async () => {
    const billed = await (await signInAs(office)).rpc("bill_payment", { p_contract: sent.contractId, p_sort: 1 });
    if (billed.error !== null) throw new Error(billed.error.message);
    await sendAndCheck(adminClient(), billed.data, null);
  });
});

async function invoicePdf(over: { job_id?: string; created_at?: string }): Promise<string> {
  const id = randomUUID();
  const path = `${id}/original`;
  const bytes = new TextEncoder().encode(`%PDF-1.4\n%${id}\n`);
  const admin = adminClient();
  const stored = await admin.storage.from("private-files").upload(path, bytes, { contentType: "application/pdf" });
  if (stored.error !== null) throw new Error(stored.error.message);
  swept.push({ id, path });
  const row = await admin.from("files").insert({
    id,
    bucket: "private-files",
    path,
    audience: "named_users",
    status: "ready",
    mime_type: "application/pdf",
    byte_size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    document_kind: "invoice",
    created_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
    ...over,
  });
  if (row.error !== null) throw new Error(row.error.message);
  return id;
}

it("removes an unsent invoice PDF after an hour, and keeps a recent one, one filed on a job and one shared with someone", async () => {
  const admin = adminClient();
  const person = await createIdentity({ role: "homeowner" });
  const unsent = await invoicePdf({});
  const recent = await invoicePdf({ created_at: new Date().toISOString() });
  const onJob = await invoicePdf({ job_id: await createJob("Invoice PDF sweep") });
  const shared = await invoicePdf({});
  const grant = await admin.from("file_grants").insert({ file_id: shared, user_id: person.id });
  if (grant.error !== null) throw new Error(grant.error.message);
  await sweepUnsentInvoicePdfs(admin, new Date());
  const left = await admin.from("files").select("id").in("id", [unsent, recent, onJob, shared]);
  expect(left.data?.map((f) => f.id).sort()).toEqual([recent, onJob, shared].sort());
});
