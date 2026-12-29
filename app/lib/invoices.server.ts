/**
 * Invoices on the server (Phase 5A; spec docs/superpowers/specs/2026-12-27-phase-5a-payments-design.md): sending one
 * (prepare → draw the PDF → store it → finish), what owner and office do from the job panel and Settings · Payments,
 * sending the automatic ones, and billing right after a contract is executed. Postgres decides what can be billed and by whom (0049); this module calls it and words its refusals.
 */
import { z } from "zod";
import type { ServerCtx } from "~/lib/auth/session.server";
import { parseDollarsToCents } from "~/lib/cost-library";
import { getServerEnv } from "~/lib/env.server";
import { cleanUpAfter, pdfName, removeUnusedPdf, storePdfAsServer, type StoredPdf } from "~/lib/files/stored-pdf.server";
import { shapeHomeownerInvoice, shapeMyPayments, type HomeownerInvoice, type MyPayments } from "~/lib/homeowner-payments";
import { normalizeId } from "~/lib/ids";
import { shapeMoneyList } from "~/lib/money-list";
import { renderInvoicePdf, type InvoicePayWays } from "~/lib/invoice-pdf.server";
import { shapeInvoiceView, shapePaymentsCard, type InvoiceView, type PaymentsCard } from "~/lib/payments";
import type { PdfBrand } from "~/lib/proposal-pdf.server";
import { loadPdfBrand } from "~/lib/proposals.server";
import { stripeSettings, stripeStatus } from "~/lib/stripe/client.server";
import { closeOpenPages, sendRefund, stripePorts } from "~/lib/stripe/payments.server";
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

/** An id as Postgres stores it, or the words for one that names nothing. */
function mustId(raw: string): string {
  const id = normalizeId(raw);
  if (id === null) throw new InvoiceError(GONE);
  return id;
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

/** What an invoice waiting for review will show, with today as its day. Refused once it is sent or voided. */
async function invoiceToSend(db: AppSupabaseClient, invoiceId: string): Promise<InvoiceView> {
  const { data, error } = await db.rpc("prepare_invoice_send", { p_invoice: invoiceId });
  if (error !== null) fail(error);
  if (data === null || typeof data !== "object" || Array.isArray(data)) throw new InvoiceError(GONE);
  // The company as the signed contract names it.
  const invoice = await db.from("invoices").select("revision_id").eq("id", invoiceId).single();
  if (invoice.error !== null) fail(invoice.error);
  // Only a contract's invoice is sent with a PDF; a quick job's (0053) is open from the start.
  if (invoice.data.revision_id === null) throw new InvoiceError(GONE);
  const revision = await db.from("contract_revisions").select("document").eq("id", invoice.data.revision_id).single();
  if (revision.error !== null) fail(revision.error);
  return shapeInvoiceView({ ...data, company: partyCompany.parse(revision.data.document).parties.company });
}

/**
 * Sends one invoice. `db` asks as the person sending (so the invoice records them) or as the server; the PDF is always
 * stored as the server.
 */
export function sendInvoiceFrom(db: AppSupabaseClient, admin: AppSupabaseClient, letter: { brand(): Promise<PdfBrand> } & InvoicePayWays, invoiceId: string): Promise<boolean> {
  return sendInvoiceWith(
    {
      prepare: (id) => invoiceToSend(db, id),
      async pdf(view) {
        return renderInvoicePdf(view, await letter.brand(), { portalAddress: letter.portalAddress, online: letter.online });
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

/** How this invoice can be paid: online only while Stripe is connected here, and always by check. */
const payWays = (): InvoicePayWays => ({ portalAddress: new URL(getServerEnv().PUBLIC_ORIGIN).host, online: stripeStatus().state === "on" });

/** Sends an invoice to the contract's homeowners (owner and office). False when it was already sent. */
export async function sendInvoice(ctx: ServerCtx, invoiceId: string): Promise<boolean> {
  const id = mustId(invoiceId);
  try {
    return await sendInvoiceFrom(ctx.supabase, createSupabaseAdminClient(), { brand: () => loadPdfBrand(ctx), ...payWays() }, id);
  } catch (error) {
    if (error instanceof InvoiceError) throw error;
    // The PDF couldn't be drawn or stored: nothing was sent, and the invoice still waits.
    console.error(`Invoice ${id} couldn't be sent.`, error);
    throw new InvoiceError("The invoice couldn't be sent. It is still here: try again.");
  }
}

/**
 * The PDF behind Preview and View PDF: the stored one's file id once sent, else one drawn now for an invoice still in
 * review (nothing is stored). Null when there is none: voided before it was sent, or not an invoice.
 */
export async function invoicePdf(ctx: ServerCtx, invoiceId: string): Promise<{ fileId: string } | { bytes: Uint8Array } | null> {
  const id = mustId(invoiceId);
  const { data, error } = await ctx.supabase.from("invoices").select("status, pdf_file_id").eq("id", id).maybeSingle();
  if (error !== null) fail(error);
  if (data === null) return null;
  if (data.pdf_file_id !== null) return { fileId: data.pdf_file_id };
  if (data.status !== "review") return null;
  const [view, brand] = await Promise.all([invoiceToSend(ctx.supabase, id), loadPdfBrand(ctx)]);
  return { bytes: await renderInvoicePdf(view, brand, payWays()) };
}

// ───────────────────────── What the office does ─────────────────────────

/** Where a homeowner opens an invoice (Copy link). */
export const invoiceAddress = (invoiceId: string) => `${new URL(getServerEnv().PUBLIC_ORIGIN).origin}/portal/invoices/${invoiceId}`;

export type BillOutcome = {
  number: number;
  /** review: waits here. sent: went out now. already: it had been sent before. waiting: automatic, and the cron sends it. */
  outcome: "review" | "sent" | "already" | "waiting";
};

export async function billPaymentWith(ports: {
  bill(): Promise<string>;
  read(invoiceId: string): Promise<{ number: number; status: string; automatic: boolean }>;
  send(invoiceId: string): Promise<boolean>;
}): Promise<BillOutcome> {
  const id = await ports.bill();
  const { number, status, automatic } = await ports.read(id);
  if (status !== "review") return { number, outcome: "already" };
  if (!automatic) return { number, outcome: "review" };
  try {
    await ports.send(id);
    return { number, outcome: "sent" };
  } catch (error) {
    if (!(error instanceof InvoiceError)) throw error;
    // The cron may have sent it in between; otherwise it tries again within minutes.
    return { number, outcome: (await ports.read(id)).status === "open" ? "sent" : "waiting" };
  }
}

/** Stage reached, Bill now and Bill again: makes the payment's invoice, and sends it when the company sends automatically. */
export function billPayment(ctx: ServerCtx, contractId: string, sort: number): Promise<BillOutcome> {
  const contract = mustId(contractId);
  return billPaymentWith({
    async bill() {
      const { data, error } = await ctx.supabase.rpc("bill_payment", { p_contract: contract, p_sort: sort });
      if (error !== null) fail(error);
      return data;
    },
    async read(id) {
      const { data, error } = await ctx.supabase.from("invoices").select("number, status, send_when_ready").eq("id", id).single();
      if (error !== null) fail(error);
      return { number: data.number, status: data.status, automatic: data.send_when_ready };
    },
    send: (id) => sendInvoice(ctx, id),
  });
}

/** Send email (one that was held) and Resend: how many emails are on their way. */
export async function emailInvoice(ctx: ServerCtx, invoiceId: string): Promise<number> {
  const { data, error } = await ctx.supabase.rpc("send_invoice_email", { p_invoice: mustId(invoiceId) });
  if (error !== null) fail(error);
  return data;
}

/** Closes a homeowner's open payment page first; Postgres refuses once money is on the invoice or on its way. */
export async function voidInvoice(ctx: ServerCtx, invoiceId: string, reason: string): Promise<void> {
  const id = mustId(invoiceId);
  if (reason.trim() !== "") await closeOpenPages(ctx, { invoice: id });
  const { error } = await ctx.supabase.rpc("void_invoice", { p_invoice: id, p_reason: reason });
  if (error !== null) fail(error);
}

const RECORD = {
  amount: "Enter the amount received, such as $1,250.00.",
  day: "Enter the day it was received.",
  refund: "Enter the amount to refund, such as $500.00.",
};
const dollarsText = (message: string) =>
  z.string({ error: message }).transform((text, ctx) => {
    const cents = parseDollarsToCents(text, 99_999_999_999);
    if (cents !== null && cents > 0) return cents;
    ctx.addIssue({ code: "custom", message });
    return z.NEVER;
  });
/** Blank is none; Postgres trims, counts and says when one is needed. */
const optionalText = z.string().optional().transform((v) => (v === undefined || v.trim() === "" ? null : v));

/** Record a payment: a check, cash or other money that came in outside Stripe. */
export const recordPaymentSchema = z.object({
  invoiceId: z.uuid(),
  method: z.enum(["check", "cash", "other"], { error: "Choose check, cash or other." }),
  amount: dollarsText(RECORD.amount),
  receivedOn: z.iso.date({ error: RECORD.day }),
  reference: optionalText,
  fileId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()),
});

/** Closes a homeowner's open payment page first; Postgres refuses while a payment is on its way or once it is paid. */
export async function recordPayment(ctx: ServerCtx, input: z.output<typeof recordPaymentSchema>): Promise<void> {
  await closeOpenPages(ctx, { invoice: input.invoiceId });
  const { error } = await ctx.supabase.rpc("record_offline_payment", {
    p_invoice: input.invoiceId,
    p_method: input.method,
    p_amount_cents: input.amount,
    p_received_on: input.receivedOn,
    ...(input.reference === null ? {} : { p_reference: input.reference }),
    ...(input.fileId === undefined ? {} : { p_file: input.fileId }),
  });
  if (error !== null) fail(error);
}

/** For a check or cash recorded by mistake: the entry stays, marked Taken back, and the owners are told. */
export async function takeBackPayment(ctx: ServerCtx, paymentId: string, reason: string): Promise<void> {
  const { error } = await ctx.supabase.rpc("take_back_payment", { p_payment: mustId(paymentId), p_reason: reason });
  if (error !== null) fail(error);
}

export const refundSchema = z.object({ paymentId: z.uuid(), amount: dollarsText(RECORD.refund), reason: z.string(), reference: optionalText });
const startedRefund = z.object({ refund: z.uuid(), online: z.boolean(), amount_cents: z.int(), intent: z.string().nullable() });

/** recorded: given back by hand. sent: Stripe has it. refused: Stripe won't make it. waiting: no answer; the cron asks again. */
export type RefundOutcome = "recorded" | "sent" | "refused" | "waiting";

export async function refundWith(ports: {
  online(): Promise<boolean>;
  connected(): boolean;
  start(): Promise<{ refund: string; online: boolean; amount_cents: number; intent: string | null }>;
  send(refund: { id: string; amountCents: number }, intentId: string): Promise<"sent" | "refused">;
  report(error: unknown): void;
}): Promise<RefundOutcome> {
  // Asked before anything is written: a refund that can't be sent would only wait.
  if ((await ports.online()) && !ports.connected()) throw new InvoiceError("Online payments aren't connected, so Stripe can't refund this now.");
  const started = await ports.start();
  if (!started.online || started.intent === null) return "recorded";
  try {
    return await ports.send({ id: started.refund, amountCents: started.amount_cents }, started.intent);
  } catch (error) {
    ports.report(error);
    return "waiting";
  }
}

/** An owner refunds all or part of a payment (Postgres refuses anyone else): through Stripe when it was paid there. */
export function refundPayment(ctx: ServerCtx, input: z.output<typeof refundSchema>): Promise<RefundOutcome> {
  return refundWith({
    async online() {
      const { data, error } = await ctx.supabase.from("payments").select("method").eq("id", input.paymentId).maybeSingle();
      if (error !== null) fail(error);
      if (data === null) throw new InvoiceError("That payment no longer exists. Reload the page.");
      return data.method === "bank" || data.method === "card";
    },
    connected: () => stripeStatus().state === "on",
    async start() {
      const { data, error } = await ctx.supabase.rpc("start_refund", {
        p_payment: input.paymentId,
        p_amount_cents: input.amount,
        p_reason: input.reason,
        ...(input.reference === null ? {} : { p_reference: input.reference }),
      });
      if (error !== null) fail(error);
      return startedRefund.parse(data);
    },
    send(refund, intentId) {
      const settings = stripeSettings();
      if (settings === null) throw new Error("Stripe isn't connected");
      return sendRefund(stripePorts(createSupabaseAdminClient(), settings.client), input.paymentId, intentId, refund);
    },
    report(error) {
      console.error(`A refund of payment ${input.paymentId} got no answer from Stripe: ${error instanceof Error ? error.name : "unknown"}. It is tried again.`);
    },
  });
}

/** The job panel's Payments card: null until the job's contract is executed (cancelled ones keep theirs). */
export async function paymentsCardForJob(ctx: ServerCtx, jobId: string): Promise<PaymentsCard | null> {
  const id = normalizeId(jobId);
  if (id === null) return null;
  const { data, error } = await ctx.supabase.rpc("payments_card", { p_job: id });
  if (error !== null) fail(error);
  return data === null ? null : shapePaymentsCard(data);
}

/** Every invoice across jobs, for the Money screen. */
export async function moneyList(ctx: ServerCtx): Promise<ReturnType<typeof shapeMoneyList>> {
  const { data, error } = await ctx.supabase.rpc("money_list");
  if (error !== null) fail(error);
  return shapeMoneyList(data);
}

// ───────────────────────── Settings · Payments ─────────────────────────

const CARD_LIMIT = "Enter a card limit from $0.01 to $999,999.99, or leave it empty.";
/** The form: hold or send, and the largest payment by card (empty takes no cards). Stripe's own limit is $999,999.99. */
export const paymentSettingsSchema = z
  .object({
    when: z.enum(["hold", "auto"], { error: "Choose what happens when a payment comes due." }),
    cardLimit: z.string({ error: CARD_LIMIT }).transform((text, ctx) => {
      if (text.trim() === "") return null;
      const cents = parseDollarsToCents(text, 99_999_999);
      if (cents !== null && cents > 0) return cents;
      ctx.addIssue({ code: "custom", message: CARD_LIMIT });
      return z.NEVER;
    }),
  })
  .transform((v) => ({ sendAutomatically: v.when === "auto", cardLimitCents: v.cardLimit }));
export type PaymentSettings = z.output<typeof paymentSettingsSchema>;

export async function getPaymentSettings(ctx: ServerCtx): Promise<PaymentSettings> {
  const { data, error } = await ctx.supabase.from("company_payment_settings").select("send_automatically, card_limit_cents").single();
  if (error !== null) fail(error);
  return { sendAutomatically: data.send_automatically, cardLimitCents: data.card_limit_cents };
}

/** Owner only (Postgres refuses anyone else). Reads the row back, so success means it was saved. */
export async function savePaymentSettings(ctx: ServerCtx, input: PaymentSettings): Promise<void> {
  const { error } = await ctx.supabase.rpc("save_payment_settings", {
    p_send_automatically: input.sendAutomatically,
    ...(input.cardLimitCents === null ? {} : { p_card_limit_cents: input.cardLimitCents }),
  });
  if (error !== null) fail(error);
  const saved = await getPaymentSettings(ctx);
  if (saved.sendAutomatically !== input.sendAutomatically || saved.cardLimitCents !== input.cardLimitCents) {
    throw new InvoiceError("Someone else changed these settings just now. Reload to see them.");
  }
}

// ───────────────────────── What a homeowner sees ─────────────────────────

/** A homeowner's own invoice, or null when it isn't theirs: they didn't sign its contract, or it was never sent. */
export async function invoiceForHomeowner(ctx: ServerCtx, invoiceId: string): Promise<HomeownerInvoice | null> {
  const id = normalizeId(invoiceId);
  if (id === null) return null;
  const { data, error } = await ctx.supabase.rpc("invoice_for_homeowner", { p_invoice: id });
  if (error?.code === "42501") return null;
  if (error !== null) throw new Error(`read an invoice: ${error.message}`);
  return shapeHomeownerInvoice(data);
}

/** The payment schedule of every contract this homeowner signed, newest first. */
export async function myPayments(ctx: ServerCtx): Promise<MyPayments[]> {
  const { data, error } = await ctx.supabase.rpc("my_payments");
  if (error !== null) throw new Error(`read payments: ${error.message}`);
  return shapeMyPayments(data);
}

// ───────────────────────── Automatic sending ─────────────────────────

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
    (id) => sendInvoiceFrom(admin, admin, { brand: () => (brand ??= loadPdfBrand({ supabase: admin }, createSupabaseAnonClient())), ...payWays() }, id),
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
