/**
 * Contracts on the server (Phase 4; spec docs/superpowers/specs/2026-12-17-phase-4-contracts-design.md): the draft,
 * Send (prepare → draw the PDF from what was frozen → store it → finish), withdraw and cancel, a signer's link, page
 * and signature, and execution (the last signature's PDF, retried by the cron). Postgres decides who may do what
 * (0044); this module validates input, calls the functions and words their refusals.
 */
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { ServerCtx } from "~/lib/auth/session.server";
import { renderContractPdf, type ContractPdfSigner } from "~/lib/contract-pdf.server";
import {
  CONTRACT_STATUSES,
  DUE_KINDS,
  REQUEST_STATUSES,
  shapeContractView,
  SIGN_REFUSALS,
  type ContractCard,
  type ContractView,
  type MyContract,
  type SignerContract,
  type SignerRole,
  type SignRefusal,
} from "~/lib/contracts";
import type { PriceChoice } from "~/lib/contract-form";
import { cleanText } from "~/lib/cost-library";
import type { Json } from "~/lib/database.types";
import { uploadFile } from "~/lib/files/upload.server";
import { normalizeId } from "~/lib/ids";
import { charCount } from "~/lib/jobs";
import { PRICE_VIEWS } from "~/lib/proposals";
import { loadPdfBrand, requestIp } from "~/lib/proposals.server";
import { DRAWING_MAX, fitSignature } from "~/lib/signature-path";
import { createSupabaseAdminClient, createSupabaseAnonClient, type AppSupabaseClient } from "~/lib/supabase/server.server";

// ───────────────────────── Errors ─────────────────────────

export class ContractError extends Error {
  override name = "ContractError";
}

const GONE = "That contract no longer exists. Reload the page.";
const NOT_SAVED = "Nothing was saved. Try again.";

/** Words a refusal from the contract functions. 0044's 22023 and 42501 messages are written for people. */
export function contractErrorFor(error: { code?: string; message?: string }): ContractError {
  const message = error.message ?? "";
  switch (error.code) {
    case "22023":
      return new ContractError(message);
    case "42501":
      return new ContractError(message === "" ? "You can't do that with this contract." : message);
    case "P0002":
      return new ContractError(message.startsWith("Job") ? "That job no longer exists. Reload the page." : GONE);
    case "40001":
    case "40P01":
    case "55P03":
      return new ContractError("Someone else changed this contract. Reload to see it.");
    default:
      return new ContractError(NOT_SAVED);
  }
}

function fail(error: { code?: string; message?: string }): never {
  throw contractErrorFor(error);
}

function mustId(value: string, message = GONE): string {
  const id = normalizeId(value);
  if (id === null) throw new ContractError(message);
  return id;
}

function check<T>(parsed: { success: true; data: T } | { success: false; error: z.ZodError }): T {
  if (!parsed.success) throw new ContractError(parsed.error.issues[0]?.message ?? "Check the form.");
  return parsed.data;
}

// ───────────────────────── Forms ─────────────────────────

const FORM = "The contract form didn't arrive. Reload the page and try again.";

function parseJson(value: string, ctx: z.RefinementCtx, message: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    ctx.addIssue({ code: "custom", message });
    return z.NEVER;
  }
}
function text(max: number, message: string) {
  return z.string({ error: message }).transform((v) => cleanText(v) ?? "").refine((v) => charCount(v) <= max, { error: message });
}
function required(max: number, message: string) {
  return text(max, message).refine((v) => v !== "", { error: message });
}
const id = z.string({ error: FORM }).refine((v) => normalizeId(v) !== null, { error: FORM }).transform((v) => normalizeId(v) ?? "");
const day = z.iso.date({ error: "Enter a date." }).nullable();

const paymentRow = z
  .object({
    name: text(120, "Keep each payment's name to 120 characters."),
    amountCents: z.number({ error: "Enter each payment's amount." }).int({ error: "Enter each payment's amount." }).min(0, { error: "A payment can't be below $0.00." }),
    dueKind: z.enum(DUE_KINDS, { error: "Say when each payment is due." }),
    dueOn: day,
    stage: text(120, "Keep each stage to 120 characters.").nullable(),
  })
  .transform((r) => ({
    name: r.name,
    amount_cents: r.amountCents,
    due_kind: r.dueKind,
    due_on: r.dueKind === "on_date" ? r.dueOn : null,
    stage: r.dueKind === "at_stage" ? r.stage : null,
  }));

/**
 * The Prepare form, posted as JSON. A draft may be unfinished (Send checks the whole contract in Postgres, down to the
 * cent); this refuses only what no contract could hold, and gives the rest the names save_contract_draft reads.
 */
export const contractDraftSchema = z
  .string({ error: FORM })
  .transform((v, ctx) => parseJson(v, ctx, FORM))
  .pipe(
    z
      .object(
        {
          source: z.object({ version: id, picks: z.record(id, id) }).nullable(),
          schedule: z.array(paymentRow).max(20, { error: "Use 20 payments or fewer." }),
          startOn: day,
          finishOn: day,
          signers: z
            .array(
              z.object({
                name: text(120, "Keep each homeowner's name to 120 characters."),
                email: z
                  .string({ error: FORM })
                  .transform((v) => v.trim().toLowerCase())
                  .refine((v) => v === "" || (v.length <= 254 && z.email().safeParse(v).success), { error: "Check each homeowner's email address." }),
              }),
            )
            .max(4, { error: "Up to four homeowners can sign." }),
          includeInsurance: z.boolean(),
          tradePartnerIds: z.array(id),
        },
        { error: FORM },
      )
      .transform((d) => ({
        source: d.source,
        schedule: d.schedule,
        start_on: d.startOn,
        finish_on: d.finishOn,
        signers: d.signers,
        include_insurance: d.includeInsurance,
        trade_partner_ids: d.tradePartnerIds,
      })),
  );

export const withdrawSchema = z.object({ reason: required(500, "Say why it is withdrawn (up to 500 characters).") });

export const cancelSchema = z.object({
  agreedBy: required(200, "Say who agreed to cancel (up to 200 characters)."),
  reason: required(500, "Say why it is cancelled (up to 500 characters)."),
  settlement: z
    .string()
    .nullish()
    .transform((v) => cleanText(v ?? ""))
    .refine((v) => v === null || charCount(v) <= 2000, { error: "Keep the settlement to 2,000 characters." }),
});

const NAME = "Type your full name to sign.";
const INITIALS = "Initial every marked section with 1 to 4 letters.";
const DRAW = "Draw your signature in the box.";

/** A signature. The drawing must be one the PDF can draw: Postgres checks only its characters. */
export const signSchema = z
  .object({
    agreed: z.literal("on", { error: "Tick the box to say you have read the contract and agree to it." }),
    sha256: z.string({ error: SIGN_REFUSALS.changed }).regex(/^[0-9a-f]{64}$/, { error: SIGN_REFUSALS.changed }),
    method: z.enum(["typed", "drawn"], { error: "Sign by typing your name or by drawing." }),
    typedName: required(120, NAME),
    drawing: z.string().nullish(),
    initials: z
      .string({ error: INITIALS })
      .transform((v, ctx) => parseJson(v, ctx, INITIALS))
      .pipe(z.record(z.string(), z.string().transform((v) => v.trim().toUpperCase()).pipe(z.string().regex(/^[A-Z]{1,4}$/, { error: INITIALS })), { error: INITIALS })),
  })
  .transform((v, ctx) => {
    const drawing = v.method === "drawn" ? (v.drawing ?? "") : null;
    if (drawing !== null && (drawing.length > DRAWING_MAX || fitSignature(drawing, 100, 40) === null)) {
      ctx.addIssue({ code: "custom", message: DRAW });
      return z.NEVER;
    }
    return { sha256: v.sha256, method: v.method, typedName: v.typedName, drawing, initials: v.initials };
  });

// ───────────────────────── The stored PDFs ─────────────────────────

const BUCKET = "private-files";

export type StoredPdf = { fileId: string; path: string; sha256: string };

const sha256Of = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export type RemovePdfPorts = {
  inUse(fileId: string): Promise<boolean>;
  removeObject(path: string): Promise<void>;
  forget(fileId: string): Promise<void>;
};

/** Removes a contract PDF nothing came of: the stored file, then its record. One a revision holds is never touched. */
export async function removeContractPdfWith(ports: RemovePdfPorts, pdf: Pick<StoredPdf, "fileId" | "path">): Promise<void> {
  if (await ports.inUse(pdf.fileId)) return;
  await ports.removeObject(pdf.path);
  await ports.forget(pdf.fileId);
}

function removeContractPdf(admin: AppSupabaseClient, pdf: Pick<StoredPdf, "fileId" | "path">): Promise<void> {
  return removeContractPdfWith(
    {
      async inUse(fileId) {
        const { data, error } = await admin.from("contract_revisions").select("id").or(`sent_pdf_file_id.eq.${fileId},executed_pdf_file_id.eq.${fileId}`).limit(1);
        if (error !== null) throw new Error(`check a contract PDF's use: ${error.message}`);
        return data.length > 0;
      },
      async removeObject(path) {
        const { error } = await admin.storage.from(BUCKET).remove([path]);
        if (error !== null) throw new Error(`remove a contract PDF: ${error.message}`);
      },
      async forget(fileId) {
        const { error } = await admin.from("files").delete().eq("id", fileId);
        if (error !== null) throw new Error(`remove a contract PDF's record: ${error.message}`);
      },
    },
    pdf,
  );
}

/** Stores an executed PDF with the secret key: the cron that may be finishing it has nobody signed in. */
async function storeExecutedPdf(admin: AppSupabaseClient, bytes: Uint8Array, originalName: string): Promise<StoredPdf> {
  const fileId = randomUUID();
  const pdf: StoredPdf = { fileId, path: `${fileId}/original`, sha256: sha256Of(bytes) };
  const row = await admin.from("files").insert({
    id: fileId,
    bucket: BUCKET,
    path: pdf.path,
    variant: "original",
    audience: "named_users",
    status: "pending",
    mime_type: "application/pdf",
    byte_size: bytes.length,
    sha256: pdf.sha256,
    original_name: originalName,
    document_kind: "contract",
  });
  if (row.error !== null) throw new Error(`record the executed contract PDF: ${row.error.message}`);
  try {
    const stored = await admin.storage.from(BUCKET).upload(pdf.path, bytes, { contentType: "application/pdf", upsert: false });
    if (stored.error !== null) throw new Error(`store the executed contract PDF: ${stored.error.message}`);
    const ready = await admin.from("files").update({ status: "ready" }).eq("id", fileId).select("id");
    if (ready.error !== null) throw new Error(`finish the executed contract PDF: ${ready.error.message}`);
    if (ready.data.length !== 1) throw new Error("finish the executed contract PDF: its record was gone");
    return pdf;
  } catch (error) {
    return cleanUpAfter(error, "The executed contract PDF wasn't stored, and what was stored couldn't be removed.", () => removeContractPdf(admin, pdf));
  }
}

/** Runs the clean-up after a failure and rethrows it; when that fails too, both are raised together. */
async function cleanUpAfter(failure: unknown, message: string, cleanUp: () => Promise<void>): Promise<never> {
  try {
    await cleanUp();
  } catch (cleanup) {
    throw new AggregateError([failure, cleanup], message, { cause: cleanup });
  }
  throw failure;
}

const pdfName = (kind: string, title: string) => `${kind} - ${Array.from(title).slice(0, 200).join("")}.pdf`;

// ───────────────────────── The draft and Send ─────────────────────────

/** Saves the Prepare form (the contract is made on the first save). Returns the contract's id. */
export async function saveContractDraft(ctx: ServerCtx, jobId: string, input: unknown): Promise<string> {
  const draft = check(contractDraftSchema.safeParse(input));
  const { data, error } = await ctx.supabase.rpc("save_contract_draft", { p_job: mustId(jobId, "That job no longer exists. Reload the page."), p_draft: draft });
  if (error !== null) fail(error);
  if (typeof data !== "string") throw new ContractError(NOT_SAVED);
  return data;
}

type FrozenContract = { view: ContractView; templateNumber: number };
export type SentRequest = { id: string; role: SignerRole; name: string | null; email: string | null; linkKey: string | null };

/** The steps of Send, apart so the clean-up can be tested without Supabase. */
export type SendPorts = {
  prepare(contractId: string): Promise<string>;
  load(revisionId: string): Promise<FrozenContract>;
  pdf(contract: FrozenContract): Promise<Uint8Array>;
  store(bytes: Uint8Array, contract: FrozenContract): Promise<StoredPdf>;
  finish(revisionId: string, pdf: StoredPdf): Promise<SentRequest[]>;
  discard(revisionId: string): Promise<void>;
  removePdf(pdf: StoredPdf): Promise<void>;
};

/**
 * Freezes the draft as the next revision, draws its PDF, stores it and opens the signing requests. Any failure after
 * prepare discards the revision and its PDF, so nothing half-sent is left. When the revision can't be discarded the
 * PDF stays: the last step may have gone through with only its answer lost.
 */
export async function sendContractWith(ports: SendPorts, contractId: string): Promise<{ revisionId: string; requests: SentRequest[] }> {
  const revisionId = await ports.prepare(contractId);
  let stored: StoredPdf | null = null;
  try {
    const contract = await ports.load(revisionId);
    const bytes = await ports.pdf(contract);
    stored = await ports.store(bytes, contract);
    return { revisionId, requests: await ports.finish(revisionId, stored) };
  } catch (error) {
    return cleanUpAfter(error, "The contract may not have been sent, and its draft revision couldn't be removed.", async () => {
      await ports.discard(revisionId);
      if (stored !== null) await ports.removePdf(stored);
    });
  }
}

const roleSchema = z.enum(["homeowner", "owner"]);
const sentSchema = z.object({
  requests: z.array(z.object({ id: z.string(), role: roleSchema, name: z.string().nullable(), email: z.string().nullable(), link_key: z.string().nullable() })),
});

/** The view a revision's frozen document gives. `sentAt` and `sha256` are the revision's own, once it is sent. */
function frozenView(document: Json, number: number, sentAt: string, sha256: string): ContractView {
  if (document === null || typeof document !== "object" || Array.isArray(document)) throw new ContractError(GONE);
  return shapeContractView({ ...document, revision: number, sent_at: sentAt, sha256 });
}

/** Sends the saved draft to its homeowners (owner and office). */
export async function sendContract(ctx: ServerCtx, contractId: string): Promise<{ revisionId: string; requests: SentRequest[] }> {
  const brandPromise = loadPdfBrand(ctx);
  // Awaited only once a PDF is drawn; a refusal before that must not leave its failure unhandled.
  brandPromise.catch(() => undefined);
  return sendContractWith(
    {
      async prepare(contract) {
        const { data, error } = await ctx.supabase.rpc("prepare_contract", { p_contract: contract });
        if (error !== null) fail(error);
        if (typeof data !== "string") throw new ContractError(NOT_SAVED);
        return data;
      },
      async load(revisionId) {
        const { data, error } = await ctx.supabase
          .from("contract_revisions")
          .select("number, document, contract_template_versions(number)")
          .eq("id", revisionId)
          .single();
        if (error !== null) fail(error);
        // Not sent yet: drawn as sent now, and its fingerprint is of the file this makes.
        return { view: frozenView(data.document, data.number, new Date().toISOString(), ""), templateNumber: data.contract_template_versions.number };
      },
      async pdf(contract) {
        return renderContractPdf(contract.view, await brandPromise, { templateNumber: contract.templateNumber, signing: null });
      },
      async store(bytes, contract) {
        const { fileId, files } = await uploadFile(ctx, {
          bytes: Buffer.from(bytes),
          originalName: pdfName("Contract", contract.view.title),
          jobId: null,
          audience: "named_users",
          documentKind: "contract",
        });
        return { fileId, path: files[0]?.path ?? `${fileId}/original`, sha256: sha256Of(bytes) };
      },
      async finish(revisionId, pdf) {
        const { data, error } = await ctx.supabase.rpc("finish_contract_send", { p_revision: revisionId, p_pdf_file: pdf.fileId, p_sha256: pdf.sha256 });
        if (error !== null) fail(error);
        return sentSchema.parse(data).requests.map((r) => ({ id: r.id, role: r.role, name: r.name, email: r.email, linkKey: r.link_key }));
      },
      async discard(revisionId) {
        const { error } = await ctx.supabase.rpc("discard_contract_revision", { p_revision: revisionId });
        if (error !== null) fail(error);
      },
      // The person's own access can't delete a priced file; this removes only the one this Send just stored.
      removePdf: (pdf) => removeContractPdf(createSupabaseAdminClient(), pdf),
    },
    mustId(contractId),
  );
}

// ───────────────────────── Owner and office ─────────────────────────

/** Sends what is held or failed: the signing emails while homeowners still sign, else the signed copies. Returns how many. */
export async function sendContractEmails(ctx: ServerCtx, contractId: string): Promise<number> {
  const { data, error } = await ctx.supabase.rpc("send_contract_emails", { p_contract: mustId(contractId) });
  if (error !== null) fail(error);
  return data;
}

/** Emails one homeowner their signing link again (0046). */
export async function resendSigningEmail(ctx: ServerCtx, requestId: string): Promise<void> {
  const { error } = await ctx.supabase.rpc("resend_signing_email", { p_request: mustId(requestId) });
  if (error !== null) fail(error);
}

/** Emails one homeowner their signed copy again (0046). */
export async function resendContractCopy(ctx: ServerCtx, deliveryId: string): Promise<void> {
  const { error } = await ctx.supabase.rpc("resend_contract_copy", { p_delivery: mustId(deliveryId) });
  if (error !== null) fail(error);
}

/** A contract's PDF for owner and office, as sent or signed by everyone; null when there is none. */
export async function contractPdfFileId(ctx: ServerCtx, revisionId: string, copy: "sent" | "signed"): Promise<string | null> {
  const { data, error } = await ctx.supabase.from("contract_revisions").select("sent_pdf_file_id, executed_pdf_file_id").eq("id", mustId(revisionId)).maybeSingle();
  if (error !== null) fail(error);
  return (copy === "signed" ? data?.executed_pdf_file_id : data?.sent_pdf_file_id) ?? null;
}

/** The saved versions a job won with no proposal can be priced from, in the card's order, with their options. */
export async function priceChoices(ctx: ServerCtx, card: ContractCard): Promise<PriceChoice[]> {
  if (card.proposal !== null) return [];
  return Promise.all(
    card.versions.map(async (v): Promise<PriceChoice> => {
      const { data, error } = await ctx.supabase
        .from("estimate_version_sections")
        .select("id, name, recommended_option_id")
        .eq("version_id", v.id)
        .order("sort");
      if (error !== null) throw error;
      // At most 100 sections of 3 options each, well inside one answer.
      const options = await ctx.supabase
        .from("estimate_version_options")
        .select("id, section_id, name, price_cents")
        .in("section_id", data.map((s) => s.id))
        .order("sort");
      if (options.error !== null) throw options.error;
      return {
        versionId: v.id,
        number: v.number,
        title: v.title,
        sections: data.map((s) => ({
          id: s.id,
          name: s.name,
          recommendedOptionId: s.recommended_option_id,
          options: options.data.filter((o) => o.section_id === s.id).map((o) => ({ id: o.id, name: o.name, priceCents: o.price_cents })),
        })),
      };
    }),
  );
}

export async function withdrawContract(ctx: ServerCtx, contractId: string, input: unknown): Promise<void> {
  const { reason } = check(withdrawSchema.safeParse(input));
  const { error } = await ctx.supabase.rpc("withdraw_contract", { p_contract: mustId(contractId), p_reason: reason });
  if (error !== null) fail(error);
}

export async function cancelContract(ctx: ServerCtx, contractId: string, input: unknown): Promise<void> {
  const c = check(cancelSchema.safeParse(input));
  const { error } = await ctx.supabase.rpc("cancel_contract", {
    p_contract: mustId(contractId),
    p_agreed_by: c.agreedBy,
    p_reason: c.reason,
    p_settlement: c.settlement ?? undefined,
  });
  if (error !== null) fail(error);
}

const statusSchema = z.enum(CONTRACT_STATUSES);
const requestStatusSchema = z.enum(REQUEST_STATUSES);
const picksSchema = z.record(z.string(), z.string());
const cardSchema = z.object({
  customer: z.object({ name: z.string(), email: z.string().nullable() }).nullable(),
  proposal: z
    .object({
      id: z.string(),
      version_id: z.string(),
      version_number: z.number().int(),
      title: z.string(),
      total_cents: z.number().int(),
      price_view: z.enum(PRICE_VIEWS),
      picks: picksSchema,
      acceptance_kind: z.enum(["homeowner", "in_person"]),
      payment_schedule: z.string().nullable(),
      timing: z.string().nullable(),
    })
    .nullable(),
  versions: z.array(z.object({ id: z.string(), number: z.number().int(), title: z.string(), total_cents: z.number().int() })),
  trade_partners: z.array(z.object({ id: z.string(), name: z.string(), trade: z.string().nullable() })),
  insurance_set: z.boolean(),
  deposit_rules: z.string().nullable(),
  template_saved: z.boolean(),
  messages_on: z.boolean(),
  contract: z
    .object({
      id: z.string(),
      status: statusSchema,
      draft: z.object({
        source: z.object({ version: z.string(), picks: picksSchema }).nullable(),
        schedule: z.array(
          z.object({ name: z.string(), amount_cents: z.number().int(), due_kind: z.enum(DUE_KINDS), due_on: z.string().nullable(), stage: z.string().nullable() }),
        ),
        start_on: z.string().nullable(),
        finish_on: z.string().nullable(),
        signers: z.array(z.object({ name: z.string(), email: z.string() })),
        include_insurance: z.boolean(),
        trade_partner_ids: z.array(z.string()),
      }),
      draft_saved_at: z.string().nullable(),
      email_held_at: z.string().nullable(),
      email_queued_at: z.string().nullable(),
      withdrawn_reason: z.string().nullable(),
      withdrawn_at: z.string().nullable(),
      executed_at: z.string().nullable(),
      cancel_agreed_by: z.string().nullable(),
      cancel_reason: z.string().nullable(),
      cancel_settlement: z.string().nullable(),
      cancelled_at: z.string().nullable(),
      revision: z
        .object({
          id: z.string(),
          number: z.number().int(),
          sent_at: z.string().nullable(),
          total_cents: z.number().int(),
          sent_pdf_file_id: z.string().nullable(),
          sent_sha256: z.string().nullable(),
          executed_pdf_file_id: z.string().nullable(),
          executed_sha256: z.string().nullable(),
        })
        .nullable(),
      signers: z.array(
        z.object({
          request_id: z.string(),
          role: roleSchema,
          name: z.string().nullable(),
          email: z.string().nullable(),
          status: requestStatusSchema,
          opened_at: z.string().nullable(),
          signed_at: z.string().nullable(),
          link_key: z.string().nullable(),
        }),
      ),
      deliveries: z.array(
        z.object({ id: z.string(), email: z.string(), status: z.enum(["queued", "sent", "failed"]), attempts: z.number().int(), updated_at: z.string() }),
      ),
    })
    .nullable(),
});

/**
 * The job panel's Contract card, or null for a job made by hand (contracts are for jobs won from a lead) or one that
 * doesn't exist: the panel asks for it alongside the job, whose own read decides "not found".
 */
export async function contractCardForJob(ctx: ServerCtx, jobId: string): Promise<ContractCard | null> {
  const { data, error } = await ctx.supabase.rpc("contract_card", { p_job: mustId(jobId, "That job no longer exists. Reload the page.") });
  if (error?.code === "P0002") return null;
  if (error !== null) fail(error);
  if (!z.object({ eligible: z.boolean() }).parse(data).eligible) return null;
  const c = cardSchema.parse(data);
  const k = c.contract;
  return {
    customer: c.customer,
    proposal:
      c.proposal === null
        ? null
        : {
            id: c.proposal.id,
            versionId: c.proposal.version_id,
            versionNumber: c.proposal.version_number,
            title: c.proposal.title,
            totalCents: c.proposal.total_cents,
            priceView: c.proposal.price_view,
            picks: c.proposal.picks,
            acceptanceKind: c.proposal.acceptance_kind,
            paymentSchedule: c.proposal.payment_schedule,
            timing: c.proposal.timing,
          },
    versions: c.versions.map((v) => ({ id: v.id, number: v.number, title: v.title, totalCents: v.total_cents })),
    tradePartners: c.trade_partners,
    insuranceSet: c.insurance_set,
    depositRules: c.deposit_rules,
    templateSaved: c.template_saved,
    messagesOn: c.messages_on,
    contract:
      k === null
        ? null
        : {
            id: k.id,
            status: k.status,
            draft: {
              source: k.draft.source,
              schedule: k.draft.schedule.map((r) => ({ name: r.name, amountCents: r.amount_cents, dueKind: r.due_kind, dueOn: r.due_on, stage: r.stage })),
              startOn: k.draft.start_on,
              finishOn: k.draft.finish_on,
              signers: k.draft.signers,
              includeInsurance: k.draft.include_insurance,
              tradePartnerIds: k.draft.trade_partner_ids,
            },
            draftSavedAt: k.draft_saved_at,
            emailHeld: k.email_held_at !== null,
            emailQueuedAt: k.email_queued_at,
            withdrawn: k.withdrawn_at === null ? null : { reason: k.withdrawn_reason ?? "", at: k.withdrawn_at },
            executedAt: k.executed_at,
            cancelled:
              k.cancelled_at === null
                ? null
                : { agreedBy: k.cancel_agreed_by ?? "", reason: k.cancel_reason ?? "", settlement: k.cancel_settlement, at: k.cancelled_at },
            revision:
              k.revision === null
                ? null
                : {
                    id: k.revision.id,
                    number: k.revision.number,
                    sentAt: k.revision.sent_at,
                    totalCents: k.revision.total_cents,
                    sentPdfFileId: k.revision.sent_pdf_file_id,
                    sentSha256: k.revision.sent_sha256,
                    executedPdfFileId: k.revision.executed_pdf_file_id,
                    executedSha256: k.revision.executed_sha256,
                  },
            signers: k.signers.map((s) => ({
              requestId: s.request_id,
              role: s.role,
              name: s.name,
              email: s.email,
              status: s.status,
              openedAt: s.opened_at,
              signedAt: s.signed_at,
              linkKey: s.link_key,
            })),
            deliveries: k.deliveries.map((d) => ({ id: d.id, email: d.email, status: d.status, attempts: d.attempts, updatedAt: d.updated_at })),
          },
  };
}

// ───────────────────────── The signers ─────────────────────────

const KEY = /^[0-9a-f]{64}$/;

/**
 * What a signing link's page shows before anyone is signed in: its address, who signs and the contract's title. Read
 * with the secret key on the server only, as findProposalByKey does; null for an unknown key.
 */
export async function findSigningRequestByKey(key: string): Promise<{ email: string; signerName: string; title: string; address: string | null } | null> {
  if (!KEY.test(key)) return null;
  const admin = createSupabaseAdminClient();
  const request = await admin.from("signing_requests").select("document_id, signer_email, signer_name").eq("link_key", key).eq("document_kind", "contract").maybeSingle();
  if (request.error !== null) throw request.error;
  if (request.data?.signer_email == null) return null;
  const revision = await admin.from("contract_revisions").select("document").eq("id", request.data.document_id).maybeSingle();
  if (revision.error !== null) throw revision.error;
  if (revision.data === null) return null;
  const { title, address } = z.object({ title: z.string(), address: z.string().nullish() }).parse(revision.data.document);
  return { email: request.data.signer_email, signerName: request.data.signer_name ?? "", title, address: address ?? null };
}

/**
 * Opens a signing link as whoever is signed in (a brand-new homeowner has no profile yet, so this takes the request's
 * client rather than a session). A replaced or withdrawn one still answers, with its status.
 */
export async function redeemSigningLink(supabase: AppSupabaseClient, key: string): Promise<{ requestId: string; voided: boolean }> {
  if (!KEY.test(key)) throw new ContractError("This link is no longer valid.");
  const { data, error } = await supabase.rpc("redeem_signing_link", { p_key: key });
  if (error !== null) fail(error);
  const r = z.object({ kind: z.literal("contract"), request: z.string(), status: requestStatusSchema }).parse(data);
  return { requestId: r.request, voided: r.status === "voided" };
}

const signerSchema = z.object({
  contract_id: z.string(),
  contract_status: statusSchema,
  current: z.boolean(),
  sent_pdf_file_id: z.string().nullable(),
  executed_pdf_file_id: z.string().nullable(),
  newer_request: z.string().nullable(),
  request: z.object({
    id: z.string(),
    role: roleSchema,
    name: z.string().nullable(),
    status: requestStatusSchema,
    void_reason: z.string().nullable(),
    initials_required: z.array(z.string()),
    signed_at: z.string().nullable(),
  }),
  signers: z.array(z.object({ name: z.string(), role: roleSchema, status: requestStatusSchema, signed_at: z.string().nullable() })),
});

/** The contract a request is for, as its signer reads it: the homeowner whose link it was, or an owner countersigning. */
export async function loadContractForSigner(ctx: Pick<ServerCtx, "supabase">, requestId: string): Promise<SignerContract> {
  const { data, error } = await ctx.supabase.rpc("contract_for_signer", { p_request: mustId(requestId) });
  if (error !== null) fail(error);
  const s = signerSchema.parse(data);
  return {
    view: shapeContractView(data),
    contractId: s.contract_id,
    contractStatus: s.contract_status,
    current: s.current,
    newerRequestId: s.newer_request,
    sentPdfFileId: s.sent_pdf_file_id,
    executedPdfFileId: s.executed_pdf_file_id,
    request: {
      id: s.request.id,
      role: s.request.role,
      name: s.request.name,
      status: s.request.status,
      voidReason: s.request.void_reason,
      initialsRequired: s.request.initials_required,
      signedAt: s.request.signed_at,
    },
    signers: s.signers.map((x) => ({ name: x.name, role: x.role, status: x.status, signedAt: x.signed_at })),
  };
}

/**
 * The contract a homeowner's page is about: the request in the address when it is one of this contract's (a link to a
 * replaced or withdrawn revision), else their request on the current revision. Null when they sign neither.
 */
export async function contractForPage(ctx: ServerCtx, contractId: string, requestId: string | null): Promise<SignerContract | null> {
  const contract = normalizeId(contractId);
  if (contract === null) return null;
  const asked = requestId === null ? null : normalizeId(requestId);
  const request = asked ?? (await myContracts(ctx)).find((c) => c.contractId === contract)?.requestId;
  if (request === undefined) return null;
  const found = await loadContractForSigner(ctx, request);
  return found.contractId === contract ? found : null;
}

export async function recordContractOpen(ctx: ServerCtx, requestId: string): Promise<void> {
  const { error } = await ctx.supabase.rpc("record_signing_open", { p_request: mustId(requestId) });
  if (error !== null) fail(error);
}

const myContractRow = z.object({
  request_id: z.string(),
  contract_id: z.string(),
  title: z.string(),
  status: statusSchema,
  revision: z.number().int(),
  sent_at: z.string(),
  request_status: requestStatusSchema,
  signed_at: z.string().nullable(),
});

/** The portal's Your contracts, newest first (a withdrawn one isn't listed). */
export async function myContracts(ctx: ServerCtx): Promise<MyContract[]> {
  const { data, error } = await ctx.supabase.rpc("my_contracts");
  if (error !== null) fail(error);
  return z
    .array(myContractRow)
    .parse(data)
    .map((r) => ({
      requestId: r.request_id,
      contractId: r.contract_id,
      title: r.title,
      status: r.status,
      revision: r.revision,
      sentAt: r.sent_at,
      requestStatus: r.request_status,
      signedAt: r.signed_at,
    }));
}

export type SignResult = { ok: true; last: boolean } | { ok: false; reason: SignRefusal; message: string };

const signResult = z.object({ ok: z.boolean(), reason: z.enum(["voided", "not_your_turn", "changed"]).nullable(), last: z.boolean() });

/**
 * Signs a request as the signed-in person. After the last signature the executed contract is made at once; if that
 * fails the signature stands, the contract stays signed, and the cron finishes it.
 */
export async function signContract(ctx: ServerCtx, requestId: string, input: unknown, request: Request): Promise<SignResult> {
  const s = check(signSchema.safeParse(input));
  const signing = mustId(requestId);
  const { data, error } = await ctx.supabase.rpc("sign_document", {
    p_request: signing,
    p_sha256: s.sha256,
    p_typed_name: s.typedName,
    p_method: s.method,
    p_drawing: s.drawing ?? undefined,
    p_initials: s.initials,
    p_ip: requestIp(request) ?? undefined,
    p_user_agent: request.headers.get("user-agent")?.slice(0, 500) ?? undefined,
  });
  if (error !== null) fail(error);
  const r = signResult.parse(data);
  if (!r.ok) {
    const reason = r.reason ?? "voided";
    return { ok: false, reason, message: SIGN_REFUSALS[reason] };
  }
  if (r.last) {
    try {
      const admin = createSupabaseAdminClient();
      const signed = await admin.from("signing_requests").select("document_id").eq("id", signing).single();
      if (signed.error !== null) throw signed.error;
      await executeContract(admin, signed.data.document_id);
    } catch (failure) {
      console.error("The signed contract couldn't be finished now; the cron tries again.", failure);
    }
  }
  return { ok: true, last: r.last };
}

// ───────────────────────── Execution ─────────────────────────

type SignedContract = FrozenContract & { signers: ContractPdfSigner[] };

/** The steps of execution, apart so its failures can be tested without Supabase. */
export type ExecutePorts = {
  /** Null when this revision already has its executed PDF. */
  load(revisionId: string): Promise<SignedContract | null>;
  pdf(contract: SignedContract): Promise<Uint8Array>;
  store(bytes: Uint8Array, contract: SignedContract): Promise<StoredPdf>;
  /** False when someone else finished it first. */
  finish(revisionId: string, pdf: StoredPdf): Promise<boolean>;
  removePdf(pdf: StoredPdf): Promise<void>;
};

/**
 * Makes a fully signed contract's executed PDF and records it, which marks the contract executed and sends the copies.
 * True when this call did it. Any failure leaves the contract signed, to be tried again.
 */
export async function executeContractWith(ports: ExecutePorts, revisionId: string): Promise<boolean> {
  const contract = await ports.load(revisionId);
  if (contract === null) return false;
  const pdf = await ports.store(await ports.pdf(contract), contract);
  let first: boolean;
  try {
    first = await ports.finish(revisionId, pdf);
  } catch (error) {
    return cleanUpAfter(error, "The executed contract wasn't recorded, and its PDF couldn't be removed.", () => ports.removePdf(pdf));
  }
  if (!first) await ports.removePdf(pdf);
  return first;
}

const initialsSchema = z.record(z.string(), z.object({ initials: z.string() }));

/** A revision's frozen contract with its signatures, for the executed PDF. */
async function loadSignedContract(admin: AppSupabaseClient, revisionId: string): Promise<SignedContract | null> {
  const revision = await admin
    .from("contract_revisions")
    .select("number, document, sent_at, sent_sha256, executed_pdf_file_id, contract_template_versions(number)")
    .eq("id", revisionId)
    .single();
  if (revision.error !== null) throw new Error(`read the signed contract: ${revision.error.message}`);
  const r = revision.data;
  if (r.executed_pdf_file_id !== null) return null;
  if (r.sent_at === null || r.sent_sha256 === null) throw new Error("This contract revision was never sent.");
  const requests = await admin
    .from("signing_requests")
    .select("signer_role, signer_name, signer_email, signatures(user_id, typed_name, method, drawing, initials, signed_at, ip, user_agent)")
    .eq("document_kind", "contract")
    .eq("document_id", revisionId)
    .eq("status", "signed");
  if (requests.error !== null) throw new Error(`read the signatures: ${requests.error.message}`);
  const ownerId = requests.data.find((q) => q.signer_role === "owner")?.signatures?.user_id ?? null;
  const owner = ownerId === null ? null : await admin.from("profiles").select("display_name").eq("id", ownerId).maybeSingle();
  if (owner !== null && owner.error !== null) throw new Error(`read the owner's name: ${owner.error.message}`);
  const signers = requests.data.flatMap((q): ContractPdfSigner[] => {
    const s = q.signatures;
    if (s === null) return [];
    return [
      {
        name: q.signer_name ?? owner?.data?.display_name ?? s.typed_name,
        email: q.signer_email,
        role: roleSchema.parse(q.signer_role),
        method: z.enum(["typed", "drawn"]).parse(s.method),
        typedName: s.typed_name,
        drawing: s.drawing,
        initials: Object.fromEntries(Object.entries(initialsSchema.parse(s.initials)).map(([key, v]) => [key, v.initials])),
        signedAt: s.signed_at,
        ip: s.ip,
        userAgent: s.user_agent,
      },
    ];
  });
  return { view: frozenView(r.document, r.number, r.sent_at, r.sent_sha256), templateNumber: r.contract_template_versions.number, signers };
}

/** Finishes a contract whose signatures are all in (secret key: right after the last one, or from the cron). */
export function executeContract(admin: AppSupabaseClient, revisionId: string): Promise<boolean> {
  return executeContractWith(
    {
      load: (revision) => loadSignedContract(admin, revision),
      async pdf(contract) {
        return renderContractPdf(contract.view, await loadPdfBrand({ supabase: admin }, createSupabaseAnonClient()), { templateNumber: contract.templateNumber, signing: { signers: contract.signers } });
      },
      store: (bytes, contract) => storeExecutedPdf(admin, bytes, pdfName("Signed contract", contract.view.title)),
      async finish(revision, pdf) {
        const { data, error } = await admin.rpc("finish_contract_execution", { p_revision: revision, p_pdf_file: pdf.fileId, p_sha256: pdf.sha256 });
        if (error !== null) throw new Error(`record the executed contract: ${error.message}`);
        return data;
      },
      removePdf: (pdf) => removeContractPdf(admin, pdf),
    },
    revisionId,
  );
}

// ───────────────────────── The cron ─────────────────────────

/** Tries each waiting contract on its own: one that fails is reported and never holds up the next. */
export async function executeWaitingContractsWith(
  list: () => Promise<string[]>,
  execute: (revisionId: string) => Promise<boolean>,
  report: (revisionId: string, error: unknown) => void,
): Promise<{ executed: number; failed: number }> {
  const result = { executed: 0, failed: 0 };
  for (const revisionId of await list()) {
    try {
      if (await execute(revisionId)) result.executed += 1;
    } catch (error) {
      result.failed += 1;
      report(revisionId, error);
    }
  }
  return result;
}

/** Finishes contracts whose last signature is in but whose executed PDF isn't made yet. */
export function executeWaitingContracts(admin: AppSupabaseClient): Promise<{ executed: number; failed: number }> {
  return executeWaitingContractsWith(
    async () => {
      const { data, error } = await admin.rpc("contracts_awaiting_execution");
      if (error !== null) throw new Error(`list signed contracts: ${error.message}`);
      return data;
    },
    (revisionId) => executeContract(admin, revisionId),
    (revisionId, error) => {
      console.error(`Contract revision ${revisionId} couldn't be finished; it stays signed and is tried again.`, error);
    },
  );
}

/**
 * Removes contract PDFs over an hour old that a Send or an execution cut off part-way left behind: held by no revision,
 * on no job or lead and shared with nobody. A contract someone filed on a job, or shared, is never one of these.
 */
export async function sweepUnsentContractPdfs(admin: AppSupabaseClient, now: Date): Promise<number> {
  const { data, error } = await admin
    .from("files")
    .select("id, path, sent:contract_revisions!contract_revisions_sent_pdf_file_id_fkey(id), executed:contract_revisions!contract_revisions_executed_pdf_file_id_fkey(id), grants:file_grants(id)")
    .eq("document_kind", "contract")
    .eq("mime_type", "application/pdf")
    .lt("created_at", new Date(now.getTime() - 3_600_000).toISOString())
    .is("job_id", null)
    .is("lead_id", null)
    .is("sent", null)
    .is("executed", null)
    .is("grants", null)
    .limit(200);
  if (error !== null) throw new Error(`list unsent contract PDFs: ${error.message}`);
  for (const file of data) await removeContractPdf(admin, { fileId: file.id, path: file.path });
  return data.length;
}
