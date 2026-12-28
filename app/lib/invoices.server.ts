/**
 * Invoices on the server (Phase 5A; spec docs/superpowers/specs/2026-12-27-phase-5a-payments-design.md): sending one
 * (prepare → draw the PDF → store it → finish), sending the automatic ones, and billing right after a contract is
 * executed. Postgres decides what can be billed and by whom (0049); this module calls it and words its refusals.
 */
import { z } from "zod";
import type { ServerCtx } from "~/lib/auth/session.server";
import { getServerEnv } from "~/lib/env.server";
import { cleanUpAfter, pdfName, removeUnusedPdf, storePdfAsServer, type StoredPdf } from "~/lib/files/stored-pdf.server";
import { normalizeId } from "~/lib/ids";
import { renderInvoicePdf } from "~/lib/invoice-pdf.server";
import { shapeInvoiceView, type InvoiceView } from "~/lib/payments";
import type { PdfBrand } from "~/lib/proposal-pdf.server";
import { loadPdfBrand } from "~/lib/proposals.server";
import { createSupabaseAdminClient, createSupabaseAnonClient, type AppSupabaseClient } from "~/lib/supabase/server.server";

// ───────────────────────── Errors ─────────────────────────

export class InvoiceError extends Error {
  override name = "InvoiceError";
}

const GONE = "That invoice no longer exists. Reload the page.";
const NOT_SAVED = "Nothing was saved. Try again.";

/** Words a refusal from the invoice functions. 0049's 22023 and 42501 messages are written for people. */
export function invoiceErrorFor(error: { code?: string; message?: string }): InvoiceError {
  const message = error.message ?? "";
  switch (error.code) {
    case "22023":
      return new InvoiceError(message);
    case "42501":
      return new InvoiceError(message === "" ? "You can't do that with this invoice." : message);
    case "P0002":
      return new InvoiceError(GONE);
    case "40001":
    case "40P01":
    case "55P03":
      return new InvoiceError("Someone else changed this invoice. Reload to see it.");
    default:
      return new InvoiceError(NOT_SAVED);
  }
}

function fail(error: { code?: string; message?: string }): never {
  throw invoiceErrorFor(error);
}

// ───────────────────────── The stored PDFs ─────────────────────────

async function heldByInvoice(admin: AppSupabaseClient, fileId: string): Promise<boolean> {
  const { data, error } = await admin.from("invoices").select("id").eq("pdf_file_id", fileId).limit(1);
  if (error !== null) throw new Error(`check an invoice PDF's use: ${error.message}`);
  return data.length > 0;
}

function removeInvoicePdf(admin: AppSupabaseClient, pdf: Pick<StoredPdf, "fileId" | "path">): Promise<void> {
  return removeUnusedPdf(admin, pdf, "invoice", (fileId) => heldByInvoice(admin, fileId));
}

// ───────────────────────── Sending ─────────────────────────

/** The steps of sending, apart so the clean-up can be tested without Supabase. */
export type SendInvoicePorts = {
  prepare(invoiceId: string): Promise<InvoiceView>;
  pdf(view: InvoiceView): Promise<Uint8Array>;
  store(bytes: Uint8Array, view: InvoiceView): Promise<StoredPdf>;
  /** False when someone else sent it first. `day` is the day drawn on the PDF. */
  finish(invoiceId: string, day: string, pdf: StoredPdf): Promise<boolean>;
  removePdf(pdf: StoredPdf): Promise<void>;
};

/**
 * Sends an invoice waiting for review: true when this call did it. Any failure leaves it waiting, with nothing half
 * sent. A PDF the invoice turned out to hold (finish went through, its answer lost) is kept by removePdf.
 */
export async function sendInvoiceWith(ports: SendInvoicePorts, invoiceId: string): Promise<boolean> {
  const view = await ports.prepare(invoiceId);
  const pdf = await ports.store(await ports.pdf(view), view);
  let first: boolean;
  try {
    first = await ports.finish(invoiceId, view.day, pdf);
  } catch (error) {
    return cleanUpAfter(error, "The invoice wasn't sent, and its PDF couldn't be removed.", () => ports.removePdf(pdf));
  }
  if (!first) await ports.removePdf(pdf);
  return first;
}

const partyCompany = z.object({ parties: z.object({ company: z.object({ legal_name: z.string(), identifiers: z.array(z.object({ label: z.string(), value: z.string() })) }) }) });

/**
 * Sends one invoice. `db` asks as the person sending (so the invoice records them) or as the server; the PDF is always
 * stored as the server.
 */
export function sendInvoiceFrom(db: AppSupabaseClient, admin: AppSupabaseClient, letter: { brand(): Promise<PdfBrand>; portalAddress: string }, invoiceId: string): Promise<boolean> {
  return sendInvoiceWith(
    {
      async prepare(id) {
        const { data, error } = await db.rpc("prepare_invoice_send", { p_invoice: id });
        if (error !== null) fail(error);
        if (data === null || typeof data !== "object" || Array.isArray(data)) throw new InvoiceError(GONE);
        // The company as the signed contract names it.
        const invoice = await db.from("invoices").select("revision_id").eq("id", id).single();
        if (invoice.error !== null) fail(invoice.error);
        const revision = await db.from("contract_revisions").select("document").eq("id", invoice.data.revision_id).single();
        if (revision.error !== null) fail(revision.error);
        return shapeInvoiceView({ ...data, company: partyCompany.parse(revision.data.document).parties.company });
      },
      async pdf(view) {
        // Paying online arrives with Stripe (Task 5); until then the PDF says how to pay by check.
        return renderInvoicePdf(view, await letter.brand(), { portalAddress: letter.portalAddress, online: false });
      },
      store: (bytes, view) =>
        storePdfAsServer(admin, { bytes, originalName: pdfName(`Invoice ${String(view.number)}`, view.name), kind: "invoice", what: "invoice" }, (fileId) => heldByInvoice(admin, fileId)),
      async finish(id, day, pdf) {
        const { data, error } = await db.rpc("finish_invoice_send", { p_invoice: id, p_day: day, p_pdf_file: pdf.fileId, p_sha256: pdf.sha256 });
        if (error !== null) fail(error);
        return data;
      },
      removePdf: (pdf) => removeInvoicePdf(admin, pdf),
    },
    invoiceId,
  );
}

const portalAddress = () => new URL(getServerEnv().PUBLIC_ORIGIN).host;

/** Sends an invoice to the contract's homeowners (owner and office). False when it was already sent. */
export function sendInvoice(ctx: ServerCtx, invoiceId: string): Promise<boolean> {
  const id = normalizeId(invoiceId);
  if (id === null) throw new InvoiceError(GONE);
  return sendInvoiceFrom(ctx.supabase, createSupabaseAdminClient(), { brand: () => loadPdfBrand(ctx), portalAddress: portalAddress() }, id);
}

/** Sends each on its own: one that fails is reported and never holds up the next. */
export async function sendWaitingInvoicesWith(
  list: () => Promise<string[]>,
  sendOne: (invoiceId: string) => Promise<boolean>,
  report: (invoiceId: string, error: unknown) => void,
): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 };
  for (const id of await list()) {
    try {
      if (await sendOne(id)) result.sent += 1;
    } catch (error) {
      result.failed += 1;
      report(id, error);
    }
  }
  return result;
}

/** Sends the invoices made while the company sends automatically (secret key: after execution, and from the cron). */
export function sendWaitingInvoices(admin: AppSupabaseClient): Promise<{ sent: number; failed: number }> {
  let brand: Promise<PdfBrand> | null = null;
  return sendWaitingInvoicesWith(
    async () => {
      const { data, error } = await admin.rpc("invoices_awaiting_send");
      if (error !== null) throw new Error(`list invoices to send: ${error.message}`);
      return data;
    },
    (id) => sendInvoiceFrom(admin, admin, { brand: () => (brand ??= loadPdfBrand({ supabase: admin }, createSupabaseAnonClient())), portalAddress: portalAddress() }, id),
    (id, error) => {
      console.error(`Invoice ${id} couldn't be sent; it waits and is tried again.`, error);
    },
  );
}

// ───────────────────────── Making them ─────────────────────────

/** The clock: signing payments of executed contracts, and dated ones whose date has come. Returns how many were made. */
export async function raiseDueInvoices(admin: AppSupabaseClient, contractId?: string): Promise<number> {
  const { data, error } = await admin.rpc("raise_due_invoices", contractId === undefined ? {} : { p_contract: contractId });
  if (error !== null) throw new Error(`make due invoices: ${error.message}`);
  return data;
}

/** Billing is a step of its own: a failure is reported and never undoes the contract's execution. */
export async function billAfterExecutionWith(ports: { raise(): Promise<unknown>; send(): Promise<unknown>; report(error: unknown): void }): Promise<void> {
  try {
    await ports.raise();
    await ports.send();
  } catch (error) {
    ports.report(error);
  }
}

/** Bills an executed contract's signing payment at once, and sends it when the company sends automatically. */
export function billAfterExecution(admin: AppSupabaseClient, revisionId: string): Promise<void> {
  return billAfterExecutionWith({
    async raise() {
      const { data, error } = await admin.from("contract_revisions").select("contract_id").eq("id", revisionId).single();
      if (error !== null) throw new Error(`read the executed contract: ${error.message}`);
      await raiseDueInvoices(admin, data.contract_id);
    },
    send: () => sendWaitingInvoices(admin),
    report(error) {
      console.error("The executed contract couldn't be billed now; the cron tries again.", error);
    },
  });
}

// ───────────────────────── The cron ─────────────────────────

/** Tells owner and office, once each, about open invoices whose due day has passed. */
export async function raiseOverdueInvoices(admin: AppSupabaseClient): Promise<number> {
  const { data, error } = await admin.rpc("raise_overdue_invoices");
  if (error !== null) throw new Error(`report overdue invoices: ${error.message}`);
  return data;
}

/**
 * Removes invoice PDFs over an hour old that a send cut off part-way left behind: held by no invoice, on no job or lead
 * and shared with nobody. An invoice someone filed on a job, or shared, is never one of these.
 */
export async function sweepUnsentInvoicePdfs(admin: AppSupabaseClient, now: Date): Promise<number> {
  const { data, error } = await admin
    .from("files")
    .select("id, path, invoice:invoices!invoices_pdf_file_id_fkey(id), grants:file_grants(id)")
    .eq("document_kind", "invoice")
    .eq("mime_type", "application/pdf")
    .lt("created_at", new Date(now.getTime() - 3_600_000).toISOString())
    .is("job_id", null)
    .is("lead_id", null)
    .is("invoice", null)
    .is("grants", null)
    .limit(200);
  if (error !== null) throw new Error(`list unsent invoice PDFs: ${error.message}`);
  for (const file of data) await removeInvoicePdf(admin, { fileId: file.id, path: file.path });
  return data.length;
}
