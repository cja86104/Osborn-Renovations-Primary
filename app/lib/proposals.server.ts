/**
 * Proposals on the server (Phase 3B; spec docs/superpowers/specs/2026-12-15-phase-3b-proposals-design.md): Send
 * (prepare → draw the PDF from what was prepared → store it → finish), the owner/office actions and card, and the
 * homeowner's link, page and answers. Postgres decides who may do what (0038, 0039); this module validates input,
 * calls the functions and words their refusals.
 */
import sharp from "sharp";
import { z } from "zod";
import type { ServerCtx } from "~/lib/auth/session.server";
import { getCompanyPublic, getCompanySettings } from "~/lib/company.server";
import { cleanText } from "~/lib/cost-library";
import type { Json } from "~/lib/database.types";
import { UploadError, uploadFile } from "~/lib/files/upload.server";
import { normalizeId } from "~/lib/ids";
import { charCount } from "~/lib/jobs";
import { renderProposalPdf, type PdfBrand } from "~/lib/proposal-pdf.server";
import { createSupabaseAdminClient, type AppSupabaseClient } from "~/lib/supabase/server.server";
import {
  picksText,
  PRICE_VIEWS,
  PROPOSAL_STATUSES,
  REFUSAL_MESSAGES,
  shapeProposalView,
  type ProposalSection,
  type MyProposal,
  type ProposalCard,
  type ProposalView,
  type RefusalReason,
} from "~/lib/proposals";

// ───────────────────────── Errors ─────────────────────────

export class ProposalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProposalError";
  }
}

const GONE = "That proposal no longer exists. Reload the page.";
const NOT_SAVED = "Nothing was saved. Try again.";

/** Words a refusal from the proposal functions. 0038's 22023 and 42501 messages are written for people. */
export function proposalErrorFor(error: { code?: string; message?: string }): ProposalError {
  const message = error.message ?? "";
  switch (error.code) {
    case "22023":
      return new ProposalError(message);
    case "42501":
      return new ProposalError(message === "" ? "You can't do that with this proposal." : message);
    case "P0002":
      return new ProposalError(message.startsWith("Version") ? "That version no longer exists. Reload the page." : GONE);
    case "40001":
    case "40P01":
    case "55P03":
      return new ProposalError("Someone else changed this proposal. Reload to see it.");
    default:
      return new ProposalError(NOT_SAVED);
  }
}

function fail(error: { code?: string; message?: string }): never {
  throw proposalErrorFor(error);
}

function mustId(value: string, message = GONE): string {
  const id = normalizeId(value);
  if (id === null) throw new ProposalError(message);
  return id;
}

// ───────────────────────── Forms ─────────────────────────

function optionalText(max: number) {
  return z
    .string()
    .nullish()
    .transform((v) => cleanText(v ?? ""))
    .refine((v) => v === null || charCount(v) <= max, { error: `Use ${max.toLocaleString("en-US")} characters or fewer.` });
}

export const sendProposalSchema = z.object({
  versionId: z.string().refine((v) => normalizeId(v) !== null, { error: "That version no longer exists. Reload the page." }).transform((v) => normalizeId(v) ?? ""),
  email: z
    .string({ error: "Enter the homeowner's email address." })
    .transform((v) => v.trim().toLowerCase())
    .pipe(z.email({ error: "Enter the homeowner's email address." }).max(254)),
  priceView: z.enum(PRICE_VIEWS, { error: "Choose how prices are shown." }),
  paymentSchedule: optionalText(1000),
  timing: optionalText(300),
  expiresOn: z.iso.date({ error: "Choose an expiry date." }).nullish().transform((v) => v ?? null),
});
export type SendProposalInput = z.output<typeof sendProposalSchema>;

export const acceptSchema = z.object({
  picks: z
    .string()
    .transform((v, c) => {
      try {
        return JSON.parse(v) as unknown;
      } catch {
        c.addIssue({ code: "custom", message: "Pick an option in every section." });
        return z.NEVER;
      }
    })
    .pipe(z.record(z.string(), z.string(), { error: "Pick an option in every section." })),
  totalCents: z.coerce.number().int().min(0),
  typedName: z
    .string({ error: "Type your full name to accept." })
    .transform((v) => cleanText(v) ?? "")
    .refine((v) => v !== "" && charCount(v) <= 120, { error: "Type your full name to accept." }),
});

export const declineSchema = z.object({ reason: optionalText(1000) });

export const questionSchema = z.object({
  question: z
    .string({ error: "Write your question." })
    .transform((v) => cleanText(v) ?? "")
    .refine((v) => v !== "" && charCount(v) <= 2000, { error: "Write your question (up to 2,000 characters)." }),
});

/** The client's address as the platform forwarded it (first entry), or null. */
export function requestIp(request: Request): string | null {
  const first = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  return first === "" ? null : first.slice(0, 100);
}

// ───────────────────────── Sending ─────────────────────────

/** The steps of Send, apart so the clean-up can be tested without Supabase. */
export type SendPorts = {
  prepare(input: SendProposalInput): Promise<string>;
  view(proposalId: string): Promise<ProposalView>;
  pdf(view: ProposalView): Promise<Uint8Array>;
  upload(bytes: Uint8Array, view: ProposalView): Promise<string>;
  finish(proposalId: string, fileId: string): Promise<string>;
  discard(proposalId: string): Promise<void>;
};

/**
 * Prepares the proposal (a hidden frozen snapshot), draws the PDF from it, stores the PDF and makes the proposal live.
 * Any failure after prepare discards the proposal; a stored PDF that never went live is removed by the cron sweep.
 * Storage refusing the PDF is worded for the form, which keeps what was typed; the log says why.
 */
export async function sendProposalWith(ports: SendPorts, input: SendProposalInput): Promise<{ proposalId: string; linkKey: string }> {
  const proposalId = await ports.prepare(input);
  try {
    const view = await ports.view(proposalId);
    const bytes = await ports.pdf(view);
    const fileId = await ports.upload(bytes, view);
    const linkKey = await ports.finish(proposalId, fileId);
    return { proposalId, linkKey };
  } catch (error) {
    try {
      await ports.discard(proposalId);
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], "The proposal wasn't sent, and its draft couldn't be removed.", { cause: cleanup });
    }
    if (error instanceof UploadError) {
      console.error(`Proposal ${proposalId} couldn't be sent.`, error);
      throw new ProposalError("The proposal couldn't be sent. Nothing went out: try again.");
    }
    throw error;
  }
}

/**
 * The company's letterhead for the proposal and contract PDFs; the logo is the light logo's derivative, as PNG (null
 * when unset or unreadable). `visitor` reads the public company details: with the secret key as `ctx`, pass the
 * anonymous client, since 0017 lets visitors and signed-in people read them, not the secret key.
 */
export async function loadPdfBrand(ctx: Pick<ServerCtx, "supabase">, visitor: AppSupabaseClient = ctx.supabase): Promise<PdfBrand> {
  const [c, pub] = await Promise.all([getCompanySettings(ctx), getCompanyPublic(visitor)]);
  const logoPath = pub?.logo_path ?? null;
  let logo: PdfBrand["logo"] = null;
  if (logoPath !== null) {
    const download = await ctx.supabase.storage.from("public-site").download(logoPath);
    if (download.error === null) {
      try {
        logo = { data: new Uint8Array(await sharp(Buffer.from(await download.data.arrayBuffer())).png().toBuffer()), format: "png" };
      } catch (error) {
        console.error("PDF letterhead: the logo couldn't be read; the company name is used instead.", error);
      }
    } else {
      console.error("PDF letterhead: the logo couldn't be downloaded; the company name is used instead.", download.error.message);
    }
  }
  const cityLine = [c.city, [c.region, c.postal_code].filter((v) => v !== null && v.trim() !== "").join(" ")]
    .filter((v): v is string => v !== null && v.trim() !== "")
    .join(", ");
  return {
    companyName: (c.dba ?? "").trim() !== "" ? (c.dba ?? "").trim() : c.legal_name,
    logo,
    primary: c.brand_primary,
    secondary: c.brand_secondary,
    phone: cleanText(c.phone ?? ""),
    email: cleanText(c.email ?? ""),
    addressLines: [c.address_line1, c.address_line2, cityLine].map((v) => cleanText(v ?? "")).filter((v): v is string => v !== null),
    timezone: c.timezone,
  };
}

function officeView(raw: Json): ProposalView {
  // A preparing proposal has no sent time and a status the page never shows: the PDF is drawn as sent now.
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new ProposalError(GONE);
  const status = raw.status === "preparing" ? "open" : raw.status;
  const sentAt = raw.sent_at ?? new Date().toISOString();
  return shapeProposalView({ ...raw, status, sent_at: sentAt });
}

export async function sendProposal(ctx: ServerCtx, input: unknown): Promise<{ proposalId: string; linkKey: string }> {
  const parsed = sendProposalSchema.safeParse(input);
  if (!parsed.success) throw new ProposalError(parsed.error.issues[0]?.message ?? "Check the form.");
  const brandPromise = loadPdfBrand(ctx);
  return sendProposalWith(
    {
      async prepare(i) {
        const { data, error } = await ctx.supabase.rpc("prepare_proposal", {
          p_version: i.versionId,
          p_email: i.email,
          p_price_view: i.priceView,
          p_payment_schedule: i.paymentSchedule ?? undefined,
          p_timing: i.timing ?? undefined,
          p_expires_on: i.expiresOn ?? undefined,
        });
        if (error !== null) fail(error);
        if (typeof data !== "string") throw new ProposalError(NOT_SAVED);
        return data;
      },
      async view(id) {
        const { data, error } = await ctx.supabase.rpc("proposal_for_office", { p_proposal: id });
        if (error !== null) fail(error);
        return officeView(data);
      },
      async pdf(view) {
        return renderProposalPdf(view, await brandPromise);
      },
      async upload(bytes, view) {
        const { fileId } = await uploadFile(ctx, {
          bytes: Buffer.from(bytes),
          originalName: `Proposal - ${view.title}.pdf`.slice(0, 255),
          jobId: null,
          audience: "named_users",
          documentKind: "estimate",
        });
        return fileId;
      },
      async finish(id, fileId) {
        const { data, error } = await ctx.supabase.rpc("finish_proposal", { p_proposal: id, p_pdf_file: fileId });
        if (error !== null) fail(error);
        if (typeof data !== "string") throw new ProposalError(NOT_SAVED);
        return data;
      },
      async discard(id) {
        const { error } = await ctx.supabase.rpc("discard_proposal", { p_proposal: id });
        if (error !== null) fail(error);
      },
    },
    parsed.data,
  );
}

// ───────────────────────── Owner and office ─────────────────────────

export async function withdrawProposal(ctx: ServerCtx, proposalId: string): Promise<void> {
  const { error } = await ctx.supabase.rpc("withdraw_proposal", { p_proposal: mustId(proposalId) });
  if (error !== null) fail(error);
}

export async function reviveProposal(ctx: ServerCtx, proposalId: string, expiresOn: string): Promise<void> {
  const date = z.iso.date().safeParse(expiresOn);
  if (!date.success) throw new ProposalError("Choose a new expiry date.");
  const { error } = await ctx.supabase.rpc("revive_proposal", { p_proposal: mustId(proposalId), p_expires_on: date.data });
  if (error !== null) fail(error);
}

export async function sendProposalEmail(ctx: ServerCtx, proposalId: string): Promise<void> {
  const { error } = await ctx.supabase.rpc("send_proposal_email", { p_proposal: mustId(proposalId) });
  if (error !== null) fail(error);
}

const cardSchema = z.object({
  id: z.string(),
  status: z.enum(PROPOSAL_STATUSES),
  expired: z.boolean(),
  version_number: z.number().int(),
  price_view: z.enum(PRICE_VIEWS),
  recipient_email: z.string(),
  sent_at: z.string(),
  first_opened_at: z.string().nullable(),
  expires_on: z.string(),
  revived_at: z.string().nullable(),
  email_held: z.boolean(),
  email_queued_at: z.string().nullable(),
  link_key: z.string(),
  pdf_file_id: z.string().nullable(),
  acceptance: z
    .object({
      kind: z.enum(["homeowner", "in_person"]),
      picks: z.record(z.string(), z.string()),
      total_cents: z.number().int(),
      typed_name: z.string().nullable(),
      accepted_at: z.string(),
      accepted_by_name: z.string().nullable(),
    })
    .nullable(),
  events: z.array(z.object({ kind: z.enum(["opened", "declined", "question", "stale_attempt"]), body: z.string().nullable(), created_at: z.string() })),
});

/** The latest sent proposal on a lead, for its Proposal card (and the job panel, through the job's lead); null when none. */
export async function proposalCardForLead(ctx: ServerCtx, leadId: string): Promise<ProposalCard | null> {
  const { data, error } = await ctx.supabase.rpc("proposal_card", { p_lead: mustId(leadId, "That lead no longer exists. Reload the page.") });
  if (error !== null) fail(error);
  if (data === null) return null;
  const c = cardSchema.parse(data);
  return {
    id: c.id,
    status: c.status,
    expired: c.expired,
    versionNumber: c.version_number,
    priceView: c.price_view,
    recipientEmail: c.recipient_email,
    sentAt: c.sent_at,
    firstOpenedAt: c.first_opened_at,
    expiresOn: c.expires_on,
    revivedAt: c.revived_at,
    emailHeld: c.email_held,
    emailQueuedAt: c.email_queued_at,
    linkKey: c.link_key,
    pdfFileId: c.pdf_file_id,
    acceptance:
      c.acceptance === null
        ? null
        : {
            kind: c.acceptance.kind,
            picks: c.acceptance.picks,
            totalCents: c.acceptance.total_cents,
            typedName: c.acceptance.typed_name,
            acceptedAt: c.acceptance.accepted_at,
            acceptedByName: c.acceptance.accepted_by_name,
          },
    events: c.events.map((e) => ({ kind: e.kind, body: e.body, createdAt: e.created_at })),
  };
}

/** The office's view of a sent proposal (to show its sections in the Win dialog). */
export async function loadProposalForOffice(ctx: ServerCtx, proposalId: string): Promise<ProposalView> {
  const { data, error } = await ctx.supabase.rpc("proposal_for_office", { p_proposal: mustId(proposalId) });
  if (error !== null) fail(error);
  return officeView(data);
}

/** The accepted proposal on a lead, for the lead's Proposal card and the job panel's Estimate card (spec §6.6). */
export type AcceptedProposal = {
  proposalId: string;
  versionId: string;
  versionNumber: number;
  picksText: string;
  totalCents: number;
  acceptedAt: string;
  kind: "homeowner" | "in_person";
};

/** The lead's accepted proposal with its picks named, or null when none is accepted. Owner and office only (RLS). */
export async function acceptedProposalForLead(ctx: ServerCtx, leadId: string): Promise<AcceptedProposal | null> {
  const { data, error } = await ctx.supabase
    .from("proposals")
    .select("id, version_id")
    .eq("lead_id", mustId(leadId, "That lead no longer exists. Reload the page."))
    .eq("status", "accepted")
    .maybeSingle();
  if (error !== null) throw error;
  if (data === null) return null;
  const view = await loadProposalForOffice(ctx, data.id);
  if (view.acceptance === null) return null;
  return {
    proposalId: data.id,
    versionId: data.version_id,
    versionNumber: view.versionNumber,
    picksText: picksText(view.sections, view.acceptance.picks),
    totalCents: view.acceptance.totalCents,
    acceptedAt: view.acceptance.acceptedAt,
    kind: view.acceptance.kind,
  };
}

/** A sent proposal Win can record as agreed in person: open (expired too), declined or replaced (win_lead, 0038). */
export type WinCandidate = {
  id: string;
  versionNumber: number;
  sentAt: string;
  status: "open" | "declined" | "replaced";
  expired: boolean;
  sections: ProposalSection[];
};

/** The sent proposals on a lead that Win may record as agreed in person, newest first. */
export async function winCandidates(ctx: ServerCtx, leadId: string): Promise<WinCandidate[]> {
  const { data, error } = await ctx.supabase
    .from("proposals")
    .select("id, status, sent_at")
    .eq("lead_id", mustId(leadId, "That lead no longer exists. Reload the page."))
    .in("status", ["open", "declined", "replaced"])
    .order("sent_at", { ascending: false });
  if (error !== null) throw error;
  const views = await Promise.all(data.map((p) => loadProposalForOffice(ctx, p.id)));
  return views.flatMap((v): WinCandidate[] =>
    v.status === "open" || v.status === "declined" || v.status === "replaced"
      ? [{ id: v.id, versionNumber: v.versionNumber, sentAt: v.sentAt, status: v.status, expired: v.expired, sections: v.sections }]
      : [],
  );
}

/** A sent proposal's stored PDF for owner and office, or null when it has none. */
export async function proposalPdfFileId(ctx: ServerCtx, proposalId: string): Promise<string | null> {
  const { data, error } = await ctx.supabase.from("proposals").select("pdf_file_id").eq("id", mustId(proposalId)).maybeSingle();
  if (error !== null) throw error;
  return data?.pdf_file_id ?? null;
}

/** Win's "agreed in person" choice from the form: the proposal and one `pick:<sectionId>` field per choice section. */
export function inPersonFromForm(form: Record<string, FormDataEntryValue>): { proposal: string; picks: Record<string, string> } | null {
  const proposal = form.inPersonProposal;
  if (typeof proposal !== "string" || normalizeId(proposal) === null) return null;
  const picks: Record<string, string> = {};
  for (const [key, value] of Object.entries(form)) {
    if (!key.startsWith("pick:") || typeof value !== "string") continue;
    const section = normalizeId(key.slice(5));
    const option = normalizeId(value);
    if (section !== null && option !== null) picks[section] = option;
  }
  return { proposal: normalizeId(proposal) ?? proposal, picks };
}

// ───────────────────────── The homeowner ─────────────────────────

/**
 * Opens a proposal's link as whoever is signed in (a brand-new homeowner has no profile yet, so this takes the
 * request's client rather than a session); returns the proposal id.
 */
export async function redeemProposalLink(supabase: AppSupabaseClient, key: string): Promise<string> {
  if (!/^[0-9a-f]{64}$/.test(key)) throw new ProposalError("This proposal link is no longer valid.");
  const { data, error } = await supabase.rpc("redeem_proposal_link", { p_key: key });
  if (error !== null) fail(error);
  if (typeof data !== "string") throw new ProposalError(GONE);
  return data;
}

/**
 * What a proposal's link page shows before anyone is signed in: its address, title and customer. Read with the secret
 * key on the server only, as findOpenInvitation does; null for an unknown key or a proposal still being prepared.
 */
export async function findProposalByKey(key: string): Promise<{ email: string; title: string; customerName: string } | null> {
  if (!/^[0-9a-f]{64}$/.test(key)) return null;
  const { data, error } = await createSupabaseAdminClient()
    .from("proposals")
    .select("recipient_email, status, estimate_versions(title), customers(display_name)")
    .eq("link_key", key)
    .maybeSingle();
  if (error !== null) throw error;
  if (data === null || data.status === "preparing") return null;
  return { email: data.recipient_email, title: data.estimate_versions.title, customerName: data.customers.display_name };
}

export async function loadProposalForHomeowner(ctx: ServerCtx, proposalId: string): Promise<ProposalView> {
  const { data, error } = await ctx.supabase.rpc("proposal_for_homeowner", { p_proposal: mustId(proposalId) });
  if (error !== null) fail(error);
  return shapeProposalView(data);
}

export async function recordProposalOpen(ctx: ServerCtx, proposalId: string): Promise<void> {
  const { error } = await ctx.supabase.rpc("record_proposal_open", { p_proposal: mustId(proposalId) });
  if (error !== null) fail(error);
}

const myProposalRow = z.object({
  id: z.string(),
  title: z.string(),
  version_number: z.number().int(),
  status: z.enum(PROPOSAL_STATUSES),
  expired: z.boolean(),
  expires_on: z.string(),
  sent_at: z.string(),
});

export async function myProposals(ctx: ServerCtx): Promise<MyProposal[]> {
  const { data, error } = await ctx.supabase.rpc("my_proposals");
  if (error !== null) fail(error);
  return z
    .array(myProposalRow)
    .parse(data)
    .map((r) => ({ id: r.id, title: r.title, versionNumber: r.version_number, status: r.status, expired: r.expired, expiresOn: r.expires_on, sentAt: r.sent_at }));
}

export type HomeownerResult = { ok: true } | { ok: false; reason: RefusalReason; message: string };

const resultSchema = z.object({ ok: z.boolean(), reason: z.enum(["replaced", "withdrawn", "declined", "accepted", "expired"]).optional() });

function homeownerResult(data: Json): HomeownerResult {
  const r = resultSchema.parse(data);
  if (r.ok) return { ok: true };
  const reason = r.reason ?? "withdrawn";
  return { ok: false, reason, message: REFUSAL_MESSAGES[reason] };
}

export async function acceptProposal(ctx: ServerCtx, proposalId: string, input: unknown, request: Request): Promise<HomeownerResult> {
  const parsed = acceptSchema.safeParse(input);
  if (!parsed.success) throw new ProposalError(parsed.error.issues[0]?.message ?? "Check the form.");
  const { data, error } = await ctx.supabase.rpc("accept_proposal", {
    p_proposal: mustId(proposalId),
    p_picks: parsed.data.picks,
    p_total_cents: parsed.data.totalCents,
    p_typed_name: parsed.data.typedName,
    p_ip: requestIp(request) ?? undefined,
    p_user_agent: request.headers.get("user-agent")?.slice(0, 500) ?? undefined,
  });
  if (error !== null) fail(error);
  return homeownerResult(data);
}

export async function declineProposal(ctx: ServerCtx, proposalId: string, input: unknown): Promise<HomeownerResult> {
  const parsed = declineSchema.safeParse(input);
  if (!parsed.success) throw new ProposalError(parsed.error.issues[0]?.message ?? "Check the form.");
  const { data, error } = await ctx.supabase.rpc("decline_proposal", { p_proposal: mustId(proposalId), p_reason: parsed.data.reason ?? undefined });
  if (error !== null) fail(error);
  return homeownerResult(data);
}

export async function askProposalQuestion(ctx: ServerCtx, proposalId: string, input: unknown): Promise<HomeownerResult> {
  const parsed = questionSchema.safeParse(input);
  if (!parsed.success) throw new ProposalError(parsed.error.issues[0]?.message ?? "Check the form.");
  const { data, error } = await ctx.supabase.rpc("ask_proposal_question", { p_proposal: mustId(proposalId), p_text: parsed.data.question });
  if (error !== null) fail(error);
  return homeownerResult(data);
}

// ───────────────────────── The cron's sweep ─────────────────────────

export type SweepPorts = {
  list(): Promise<string[]>;
  removeObjects(paths: string[]): Promise<void>;
  forget(paths: string[]): Promise<number>;
};

/** Removes proposal PDFs that never went live: stored objects first, then their records (0039). Returns records removed. */
export async function sweepUnsentProposalsWith(ports: SweepPorts): Promise<number> {
  const paths = await ports.list();
  if (paths.length === 0) return 0;
  await ports.removeObjects(paths);
  return ports.forget(paths);
}

export function sweepUnsentProposals(admin: ServerCtx["supabase"]): Promise<number> {
  return sweepUnsentProposalsWith({
    async list() {
      const { data, error } = await admin.rpc("sweep_preparing_proposals");
      if (error !== null) throw new Error(`sweep unsent proposals: ${error.message}`);
      return data;
    },
    async removeObjects(paths) {
      const removed = await admin.storage.from("private-files").remove(paths);
      if (removed.error !== null) throw new Error(`remove unsent proposal PDFs: ${removed.error.message}`);
    },
    async forget(paths) {
      const { data, error } = await admin.rpc("forget_swept_proposal_pdfs", { p_paths: paths });
      if (error !== null) throw new Error(`forget unsent proposal PDFs: ${error.message}`);
      return data;
    },
  });
}
