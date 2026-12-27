import { z } from "zod";
import type { ServerCtx } from "~/lib/auth/session.server";
import { cleanText } from "~/lib/cost-library";
import type { Json } from "~/lib/database.types";
import { ITEM_KINDS, LIMITS, LINE_KINDS, UNITS, linePriceCents, optionPriceIsValid } from "~/lib/estimate-math";
import {
  canonicalDraft,
  draftDiffersFromVersion,
  stampsEqual,
  versionToDraft,
  type Draft,
  type DraftLine,
  type DraftSection,
  type EstimateHeader,
  type LoadedEstimate,
  type VersionDetail,
  type VersionLine,
  type VersionOption,
  type VersionSection,
  type VersionSummary,
  type EstimateSummary,
  type JobEstimateSummary,
} from "~/lib/estimates";
import { normalizeId } from "~/lib/ids";
import { charCount } from "~/lib/jobs";

// ───────────────────────── Forms (Zod; server only) ─────────────────────────

function requiredText(max: number, missing: string) {
  return z
    .string({ error: missing })
    .transform((v) => cleanText(v) ?? "")
    .refine((v) => v !== "", { error: missing })
    .refine((v) => charCount(v) <= max, { error: `Use ${String(max)} characters or fewer.` });
}

function optionalText(max: number) {
  return z
    .string()
    .nullish()
    .transform((v) => cleanText(v ?? ""))
    .refine((v) => v === null || charCount(v) <= max, { error: `Use ${String(max)} characters or fewer.` });
}

function optionalId(message: string) {
  return z
    .string()
    .nullish()
    .transform((v) => cleanText(v ?? ""))
    .refine((v) => v === null || normalizeId(v) !== null, { error: message })
    .transform((v) => (v === null ? null : (normalizeId(v) ?? null)));
}

function requiredId(message: string) {
  return z
    .string({ error: message })
    .refine((v) => normalizeId(v) !== null, { error: message })
    .transform((v) => normalizeId(v) ?? "");
}

const GONE_ESTIMATE = "That estimate no longer exists. Reload the page.";

/** The id as Postgres writes it, or null when it isn't one: nothing malformed reaches the database. */
function idOf(id: string): string | null {
  return normalizeId(id);
}

/** An id the caller must have: refused with `message` when it isn't one. */
function mustId(id: string, message: string): string {
  const r = idOf(id);
  if (r === null) throw new EstimateError(message);
  return r;
}

function whole(max: number, message: string) {
  return z.number({ error: message }).int({ error: message }).min(0, { error: message }).max(max, { error: message });
}

const lineSchema = z
  .object({
    kind: z.enum(LINE_KINDS, { error: "Choose item, allowance or credit." }),
    itemKind: z.enum(ITEM_KINDS, { error: "Choose a kind." }).nullish(),
    description: requiredText(LIMITS.descriptionMax, "Describe the line."),
    unit: z.enum(UNITS, { error: "Choose a unit." }),
    qtyMilli: whole(LIMITS.qtyMilliMax, "Use a quantity from 0 to 1,000,000."),
    unitCostCents: whole(LIMITS.unitCostCentsMax, "Use a cost from $0.00 to $1,000,000.00."),
    markupBps: whole(LIMITS.markupBpsMax, "Use a markup from 0% to 500%."),
    costCodeId: optionalId("Pick a cost code from the list."),
    specialOrder: z.boolean().default(false),
    specialOrderNote: optionalText(500),
    sourceItemId: optionalId("That library item isn't valid."),
    sourceAssemblyId: optionalId("That assembly isn't valid."),
    assemblyGroup: optionalText(120),
    archivedSource: z.boolean().default(false),
  })
  .transform((v): DraftLine => {
    // An allowance is one lump sum; a credit is one lump sum with no markup (the database's line checks).
    const lumpSum = v.kind === "allowance" || v.kind === "credit";
    return {
      kind: v.kind,
      itemKind: v.kind === "item" ? (v.itemKind ?? null) : null,
      description: v.description,
      unit: lumpSum ? "lump_sum" : v.unit,
      qtyMilli: lumpSum ? 1000 : v.qtyMilli,
      unitCostCents: v.unitCostCents,
      markupBps: v.kind === "credit" ? 0 : v.markupBps,
      costCodeId: v.costCodeId,
      specialOrder: v.specialOrder,
      specialOrderNote: v.specialOrder ? v.specialOrderNote : null,
      sourceItemId: v.sourceItemId,
      sourceAssemblyId: v.sourceAssemblyId,
      assemblyGroup: v.assemblyGroup,
      archivedSource: v.archivedSource,
    };
  });

const sectionSchema = z
  .object({
    name: requiredText(LIMITS.nameMax, "Give the section a name."),
    recommendedOptionIndex: whole(LIMITS.optionsPerSectionMax - 1, "The recommended option must be one of the section's own options."),
    options: z
      .array(
        z.object({
          name: requiredText(LIMITS.nameMax, "Give the option a name."),
          lines: z.array(lineSchema),
        }),
        { error: "A section needs at least one option." },
      )
      .min(1, { error: "A section needs at least one option." })
      .max(LIMITS.optionsPerSectionMax, { error: "Up to three options per section." }),
  })
  .refine((s) => s.recommendedOptionIndex < s.options.length, {
    error: "The recommended option must be one of the section's own options.",
    path: ["recommendedOptionIndex"],
  });

/** Checks across the whole body: the line total, each line's price cap and that no option is priced below zero. */
function checkBody(sections: readonly DraftSection[], ctx: z.RefinementCtx): void {
  let lines = 0;
  for (const s of sections) for (const o of s.options) lines += o.lines.length;
  if (lines > LIMITS.linesPerDraftMax) {
    ctx.addIssue({ code: "custom", path: ["sections"], message: "Up to 2,000 lines in an estimate, counting every option." });
    return;
  }
  sections.forEach((section, si) => {
    section.options.forEach((option, oi) => {
      let pricesOk = true;
      for (const [li, line] of option.lines.entries()) {
        try {
          linePriceCents(line);
        } catch {
          pricesOk = false;
          ctx.addIssue({
            code: "custom",
            path: ["sections", si, "options", oi, "lines", li],
            message: "A line can't be priced over $100,000,000.00. Use a smaller quantity, cost or markup.",
          });
        }
      }
      if (pricesOk && !optionPriceIsValid(option.lines)) {
        ctx.addIssue({
          code: "custom",
          path: ["sections", si, "options", oi],
          message: "A credit can't be more than the option's price.",
        });
      }
    });
  });
}

/** The draft as the builder posts it (JSON), checked to the database's bounds; output is a `Draft`. */
export const draftSchema = z
  .object({
    title: requiredText(LIMITS.nameMax, "Give the estimate a title."),
    exclusions: optionalText(LIMITS.notesMax),
    notes: optionalText(LIMITS.notesMax),
    sections: z.array(sectionSchema).max(LIMITS.sectionsMax, { error: "Up to 100 sections in an estimate." }),
  })
  .superRefine((d, ctx) => {
    checkBody(d.sections, ctx);
  })
  .transform(
    (d): Draft => ({
      title: d.title,
      exclusions: d.exclusions,
      notes: d.notes,
      sections: d.sections.map((s) => ({
        name: s.name,
        recommendedOptionIndex: s.recommendedOptionIndex,
        options: s.options.map((o) => ({ name: o.name, lines: o.lines })),
      })),
    }),
  );

/** Sections alone (a template body): at least one section and one line. */
const bodySchema = z
  .array(sectionSchema, { error: "Add a section first." })
  .min(1, { error: "Add a line before saving a template." })
  .max(LIMITS.sectionsMax, { error: "Up to 100 sections in an estimate." })
  .superRefine((sections, ctx) => {
    const plain: DraftSection[] = sections.map((s) => ({ name: s.name, recommendedOptionIndex: s.recommendedOptionIndex, options: s.options }));
    checkBody(plain, ctx);
    if (!sections.some((s) => s.options.some((o) => o.lines.length > 0))) {
      ctx.addIssue({ code: "custom", message: "Add a line before saving a template." });
    }
  });

const stampSchema = z
  .string({ error: "Reload the estimate and try again." })
  .refine((v) => v.trim() !== "" && !Number.isNaN(Date.parse(v)), { error: "Reload the estimate and try again." });

const labelSchema = optionalText(LIMITS.nameMax);

const libraryRequestSchema = z
  .object({
    itemId: optionalId("Pick an item."),
    assemblyId: optionalId("Pick an assembly."),
    qtyMilli: whole(LIMITS.qtyMilliMax, "Use a quantity from 0 to 1,000,000."),
  })
  .refine((v) => (v.itemId === null) !== (v.assemblyId === null), { error: "Pick one item or one assembly." });

export const templateSchema = z.object({
  id: optionalId("That template isn't valid."),
  name: requiredText(LIMITS.nameMax, "Give the template a name."),
  trade: optionalText(120),
  source: z.discriminatedUnion("from", [
    // `expected` is the draft stamp the screen shows, exactly as the database gave it.
    z.object({ from: z.literal("estimate"), estimateId: requiredId("Pick an estimate."), expected: stampSchema }),
    z.object({ from: z.literal("version"), versionId: requiredId("Pick a version.") }),
    z.object({ from: z.literal("body"), sections: bodySchema }),
  ]),
});
export type TemplateInput = z.input<typeof templateSchema>;

// ───────────────────────── Errors ─────────────────────────

/** A change the database refused or that saved nothing, with what people see. */
export class EstimateError extends Error {
  /** The database changed before this was refused (a draft saved, then a read-back or a version refused): reload. */
  readonly committed: boolean;
  constructor(message: string, options: { committed?: boolean } = {}) {
    super(message);
    this.name = "EstimateError";
    this.committed = options.committed ?? false;
  }
}

const NOT_SAVED = "Nothing was saved. Try again.";
const RELOAD = "Someone else changed this estimate. Reload to see it.";

/** 22023 messages from 0035 that are written for people, by what they start with, and what to show. */
const USER_FACING: readonly (readonly [string, string])[] = [
  ["This estimate can't be changed now", "This estimate can't be changed now: the lead is won or lost."],
  ["This lead is closed", "This lead is closed."],
  ["Up to three options per section", "Up to three options per section."],
  ["A section needs at least one option", "A section needs at least one option."],
  ["The recommended option must be", "The recommended option must be one of the section's own options."],
  ["Up to 2,000 lines", "Up to 2,000 lines in an estimate, counting every option."],
  ["Up to 100 sections", "Up to 100 sections in an estimate."],
  ["A credit can't be more", "A credit can't be more than the option's price."],
  ["Add a line before saving a version", "Add a line before saving a version."],
  ["Add a line before saving a template", "Add a line before saving a template."],
  ["Set a labor rate for that role first", "Set a labor rate for that role first."],
  ["That labor rate is over", "That labor rate is over the line cost limit."],
  ["That item is archived", "That item is archived."],
  ["That assembly is archived", "That assembly is archived."],
  ["That quantity is too large", "That quantity is too large for this assembly."],
  ["Quantity must be from", "Quantity must be from 0 to 1,000,000."],
  ["Pick one item or one assembly", "Pick one item or one assembly."],
  ["That trade is not", "Choose one of the company's trades."],
  ["Reload the estimate and try again", "Reload the estimate and try again."],
  ["A draft stamp goes only with", "Reload the estimate and try again."],
  ["That cost code is gone", "That cost code is gone. Reload the page."],
  ["That library item is gone", "That library item is gone. Reload the page."],
  ["That assembly is gone", "That assembly is gone. Reload the page."],
  ["Each line needs a description", "Each line needs a description of up to 500 characters."],
  ["Each section needs a name", "Each section needs a name of up to 120 characters."],
  ["Each option needs a name", "Each option needs a name of up to 120 characters."],
];

/** What people see for a refusal from the estimate functions (0035), or null for an error that isn't one of the known ones. */
export function estimateErrorFor(error: { code?: string; message?: string }): EstimateError | null {
  const message = error.message ?? "";
  switch (error.code) {
    case "42501":
      return new EstimateError("Only owner or office can work with estimates.");
    case "40001":
    case "40P01":
    case "55P03":
      return new EstimateError(RELOAD);
    case "P0002":
      if (message.startsWith("Template")) return new EstimateError("That template no longer exists. Reload the page.");
      if (message.startsWith("Version")) return new EstimateError("That version no longer exists. Reload the page.");
      if (message.startsWith("Cost item") || message.startsWith("Assembly")) return new EstimateError("That library item no longer exists. Reload the page.");
      if (message.startsWith("Lead")) return new EstimateError("That lead no longer exists. Reload the page.");
      return new EstimateError("That estimate no longer exists. Reload the page.");
    case "23505":
      return new EstimateError("This lead already has an estimate.");
    case "23503":
      return new EstimateError("Something this estimate uses (a cost code, item or assembly) is gone. Reload the page.");
    case "22003":
      if (message.startsWith("A line's price")) {
        return new EstimateError("A line can't be priced over $100,000,000.00. Use a smaller quantity, cost or markup.");
      }
      return new EstimateError("Check the estimate: a number in it is out of range.");
    case "23514":
    case "22P05":
      return new EstimateError("Check the estimate: something in it can't be saved.");
    case "22023": {
      // Written for people with a number or a line's place in them (0035, branch review M-7 and M-10): shown as written.
      if (/^Nothing has changed since version \d+\.$/.test(message) || message.startsWith("This template can't be used: ")) {
        return new EstimateError(message);
      }
      const known = USER_FACING.find(([prefix]) => message.startsWith(prefix));
      return new EstimateError(known?.[1] ?? "Check the estimate: something in it can't be saved.");
    }
    default:
      return null;
  }
}

function fail(error: { code?: string; message: string }): never {
  const known = estimateErrorFor(error);
  if (known !== null) throw known;
  throw new Error(error.message);
}

/** The first message of a failed parse, as an EstimateError. */
function refuse(error: z.ZodError): never {
  throw new EstimateError(error.issues[0]?.message ?? "Check the form.");
}

// ───────────────────────── Reading ─────────────────────────

/** A line as the database holds it (snake case); also what library_lines returns. */
const rawLineSchema = z.object({
  kind: z.enum(LINE_KINDS),
  item_kind: z.enum(ITEM_KINDS).nullable(),
  description: z.string(),
  unit: z.enum(UNITS),
  qty_milli: z.number().int(),
  unit_cost_cents: z.number().int(),
  markup_bps: z.number().int(),
  cost_code_id: z.string().nullable(),
  special_order: z.boolean(),
  special_order_note: z.string().nullable(),
  source_item_id: z.string().nullable(),
  source_assembly_id: z.string().nullable(),
  assembly_group: z.string().nullable(),
  archived_source: z.boolean(),
});

function lineOf(row: unknown): DraftLine {
  return lineFromRaw(rawLineSchema.parse(row));
}

function lineFromRaw(r: z.output<typeof rawLineSchema>): DraftLine {
  return {
    kind: r.kind,
    itemKind: r.item_kind,
    description: r.description,
    unit: r.unit,
    qtyMilli: r.qty_milli,
    unitCostCents: r.unit_cost_cents,
    markupBps: r.markup_bps,
    costCodeId: r.cost_code_id,
    specialOrder: r.special_order,
    specialOrderNote: r.special_order_note,
    sourceItemId: r.source_item_id,
    sourceAssemblyId: r.source_assembly_id,
    assemblyGroup: r.assembly_group,
    archivedSource: r.archived_source,
  };
}

function lineJson(l: DraftLine): Json {
  return {
    kind: l.kind,
    item_kind: l.itemKind,
    description: l.description,
    unit: l.unit,
    qty_milli: l.qtyMilli,
    unit_cost_cents: l.unitCostCents,
    markup_bps: l.markupBps,
    cost_code_id: l.costCodeId,
    special_order: l.specialOrder,
    special_order_note: l.specialOrderNote,
    source_item_id: l.sourceItemId,
    source_assembly_id: l.sourceAssemblyId,
    assembly_group: l.assemblyGroup,
    archived_source: l.archivedSource,
  };
}

function sectionsJson(sections: readonly DraftSection[]): Json {
  return sections.map(
    (s): Json => ({
      name: s.name,
      recommended_option_index: s.recommendedOptionIndex,
      options: s.options.map((o): Json => ({ name: o.name, lines: o.lines.map(lineJson) })),
    }),
  );
}

/** PostgREST returns at most 1,000 rows a request; read pages of that size. */
const ROWS_PER_REQUEST = 1000;
/** Option ids per request for lines (they go in the request's URL). */
const OPTIONS_PER_REQUEST = 100;

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null; count: number | null }>;

/** Every row a query matches, in pages, checked against the exact count PostgREST gave. */
async function readAll<T>(what: string, read: (from: number, to: number) => Page<T>): Promise<T[]> {
  const rows: T[] = [];
  let expected: number | null = null;
  for (;;) {
    const { data, error, count } = await read(rows.length, rows.length + ROWS_PER_REQUEST - 1);
    if (error !== null) throw new Error(error.message);
    if (data === null) throw new Error(`${what}: no rows came back`);
    expected ??= count;
    rows.push(...data);
    // Stop when everything the count promised is read: a range past the end can be answered with 416.
    if (data.length < ROWS_PER_REQUEST || (expected !== null && rows.length >= expected)) break;
  }
  if (expected !== null && rows.length !== expected) throw new Error(`${what} read ${String(rows.length)} of ${String(expected)}`);
  return rows;
}

async function readChunked<T>(what: string, ids: string[], read: (ids: string[], from: number, to: number) => Page<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < ids.length; i += OPTIONS_PER_REQUEST) {
    const chunk = ids.slice(i, i + OPTIONS_PER_REQUEST);
    rows.push(...(await readAll(what, (from, to) => read(chunk, from, to))));
  }
  return rows;
}

const LINE_COLUMNS =
  "option_id, sort, kind, item_kind, description, unit, qty_milli, unit_cost_cents, markup_bps, cost_code_id, special_order, special_order_note, source_item_id, source_assembly_id, assembly_group, archived_source";

/** Rows grouped by a key, each group in the order the rows came. */
function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const list = groups.get(key(row)) ?? [];
    list.push(row);
    groups.set(key(row), list);
  }
  return groups;
}

function recommendedIndex(optionIds: readonly string[], recommendedId: string): number {
  const index = optionIds.indexOf(recommendedId);
  if (index < 0) throw new Error("A section's recommended option is not one of its options");
  return index;
}

type EstimateRow = { id: string; lead_id: string; job_id: string | null; title: string; exclusions: string | null; notes: string | null; draft_saved_at: string };
const ESTIMATE_COLUMNS = "id, lead_id, job_id, title, exclusions, notes, draft_saved_at";

/**
 * The estimate's draft in one consistent read: the stamp is read before and after the sections, options and lines, and
 * the read is repeated (twice at most) if someone saved in between.
 */
async function readDraft(ctx: ServerCtx, estimateId: string): Promise<{ row: EstimateRow; draft: Draft }> {
  const { supabase } = ctx;
  for (let attempt = 0; attempt < 3; attempt++) {
    const first = await supabase.from("estimates").select(ESTIMATE_COLUMNS).eq("id", estimateId).maybeSingle();
    if (first.error !== null) throw first.error;
    if (first.data === null) throw new EstimateError("That estimate no longer exists. Reload the page.");

    const sections = await readAll("Estimate sections", (from, to) =>
      supabase.from("estimate_sections").select("id, name, sort, recommended_option_id", { count: "exact" }).eq("estimate_id", estimateId).order("sort").range(from, to),
    );
    const sectionIds = sections.map((s) => s.id);
    const options = await readChunked("Estimate options", sectionIds, (ids, from, to) =>
      supabase.from("estimate_options").select("id, section_id, name, sort", { count: "exact" }).in("section_id", ids).order("section_id").order("sort").range(from, to),
    );
    const lines = await readChunked("Estimate lines", options.map((o) => o.id), (ids, from, to) =>
      supabase.from("estimate_lines").select(LINE_COLUMNS, { count: "exact" }).in("option_id", ids).order("option_id").order("sort").range(from, to),
    );

    const again = await supabase.from("estimates").select("draft_saved_at").eq("id", estimateId).maybeSingle();
    if (again.error !== null) throw again.error;
    if (again.data === null) throw new EstimateError("That estimate no longer exists. Reload the page.");
    if (again.data.draft_saved_at !== first.data.draft_saved_at) continue;

    const optionsBySection = groupBy(options, (o) => o.section_id);
    const linesByOption = groupBy(lines, (l) => l.option_id);
    const built: DraftSection[] = sections.map((s) => {
      const opts = optionsBySection.get(s.id) ?? [];
      return {
        name: s.name,
        recommendedOptionIndex: recommendedIndex(
          opts.map((o) => o.id),
          s.recommended_option_id,
        ),
        options: opts.map((o) => ({ name: o.name, lines: (linesByOption.get(o.id) ?? []).map(lineOf) })),
      };
    });
    return {
      row: first.data,
      draft: { title: first.data.title, exclusions: first.data.exclusions, notes: first.data.notes, sections: built },
    };
  }
  throw new EstimateError(RELOAD);
}

const VERSION_COLUMNS =
  "id, number, label, saved_at, saved_by, title, default_markup_bps, overhead_bps, cost_cents, price_cents, low_price_cents, high_price_cents";

type VersionRow = {
  id: string;
  number: number;
  label: string | null;
  saved_at: string;
  saved_by: string | null;
  title: string;
  default_markup_bps: number | null;
  overhead_bps: number | null;
  cost_cents: number;
  price_cents: number;
  low_price_cents: number;
  high_price_cents: number;
};

function summaryOf(v: VersionRow): VersionSummary {
  return {
    id: v.id,
    number: v.number,
    label: v.label,
    savedAt: v.saved_at,
    savedBy: v.saved_by,
    title: v.title,
    defaultMarkupBps: v.default_markup_bps,
    overheadBps: v.overhead_bps,
    costCents: v.cost_cents,
    priceCents: v.price_cents,
    lowPriceCents: v.low_price_cents,
    highPriceCents: v.high_price_cents,
  };
}

/**
 * The lead's estimate with its draft, versions (newest first) and the company's markup and overhead, or null when the
 * lead has none yet. `readOnly` is true when the lead is won or lost or the estimate is linked to a job.
 */
export async function loadEstimate(ctx: ServerCtx, leadId: string): Promise<LoadedEstimate | null> {
  const { supabase } = ctx;
  const lead_ = idOf(leadId);
  if (lead_ === null) return null;
  leadId = lead_;
  const found = await supabase.from("estimates").select("id").eq("lead_id", leadId).maybeSingle();
  if (found.error !== null) throw found.error;
  if (found.data === null) return null;
  const estimateId = found.data.id;

  const [{ row, draft }, lead, settings, versions] = await Promise.all([
    readDraft(ctx, estimateId),
    supabase.from("leads").select("stage").eq("id", leadId).maybeSingle(),
    supabase.from("company_financial_settings").select("default_markup_bps, overhead_bps").eq("id", true).maybeSingle(),
    readAll("Estimate versions", (from, to) =>
      supabase.from("estimate_versions").select(VERSION_COLUMNS, { count: "exact" }).eq("estimate_id", estimateId).order("number", { ascending: false }).range(from, to),
    ),
  ]);
  if (lead.error !== null) throw lead.error;
  if (lead.data === null) throw new EstimateError("That lead no longer exists. Reload the page.");
  if (settings.error !== null) throw settings.error;

  const estimate: EstimateHeader = { id: row.id, leadId: row.lead_id, jobId: row.job_id, draftSavedAt: row.draft_saved_at };
  return {
    estimate,
    draft,
    versions: versions.map(summaryOf),
    settings: { defaultMarkupBps: settings.data?.default_markup_bps ?? null, overheadBps: settings.data?.overhead_bps ?? null },
    readOnly: lead.data.stage === "won" || lead.data.stage === "lost" || row.job_id !== null,
  };
}

/** A frozen version with its sections, options and lines and the figures saved with them, or null when it isn't there. */
export async function loadVersion(ctx: ServerCtx, versionId: string): Promise<VersionDetail | null> {
  const { supabase } = ctx;
  const checkedId = idOf(versionId);
  if (checkedId === null) return null;
  versionId = checkedId;
  const found = await supabase.from("estimate_versions").select(`${VERSION_COLUMNS}, estimate_id, exclusions, notes`).eq("id", versionId).maybeSingle();
  if (found.error !== null) throw found.error;
  if (found.data === null) return null;
  const v = found.data;

  const sections = await readAll("Version sections", (from, to) =>
    supabase.from("estimate_version_sections").select("id, name, sort, recommended_option_id", { count: "exact" }).eq("version_id", versionId).order("sort").range(from, to),
  );
  const options = await readChunked("Version options", sections.map((s) => s.id), (ids, from, to) =>
    supabase
      .from("estimate_version_options")
      .select("id, section_id, name, sort, cost_cents, price_cents", { count: "exact" })
      .in("section_id", ids)
      .order("section_id")
      .order("sort")
      .range(from, to),
  );
  const lines = await readChunked("Version lines", options.map((o) => o.id), (ids, from, to) =>
    supabase
      .from("estimate_version_lines")
      .select(`${LINE_COLUMNS}, cost_code_code, cost_code_name, line_cost_cents, line_price_cents`, { count: "exact" })
      .in("option_id", ids)
      .order("option_id")
      .order("sort")
      .range(from, to),
  );

  const optionsBySection = groupBy(options, (o) => o.section_id);
  const linesByOption = groupBy(lines, (l) => l.option_id);
  const built: VersionSection[] = sections.map((s) => {
    const opts = optionsBySection.get(s.id) ?? [];
    return {
      name: s.name,
      recommendedOptionIndex: recommendedIndex(
        opts.map((o) => o.id),
        s.recommended_option_id,
      ),
      options: opts.map(
        (o): VersionOption => ({
          name: o.name,
          costCents: o.cost_cents,
          priceCents: o.price_cents,
          lines: (linesByOption.get(o.id) ?? []).map(
            (l): VersionLine => ({
              ...lineOf(l),
              costCodeCode: l.cost_code_code,
              costCodeName: l.cost_code_name,
              lineCostCents: l.line_cost_cents,
              linePriceCents: l.line_price_cents,
            }),
          ),
        }),
      ),
    };
  });
  return { ...summaryOf(v), estimateId: v.estimate_id, exclusions: v.exclusions, notes: v.notes, sections: built };
}

// ───────────────────────── Writing ─────────────────────────

/**
 * Starts the lead's estimate (from a template when given) and reads it back. A lead in New, Contacted or Site visit
 * moves to Estimating in the database. Returns the estimate's id.
 */
export async function startEstimate(ctx: ServerCtx, leadId: string, templateId?: string): Promise<string> {
  leadId = mustId(leadId, "That lead no longer exists. Reload the page.");
  const template = templateId === undefined ? undefined : mustId(templateId, "That template no longer exists. Reload the page.");
  const { data, error } = await ctx.supabase.rpc("start_estimate", { p_lead: leadId, p_template: template });
  if (error !== null) fail(error);
  if (typeof data !== "string") throw new EstimateError(NOT_SAVED);
  const row = await ctx.supabase.from("estimates").select("id, lead_id").eq("id", data).maybeSingle();
  if (row.error !== null) throw row.error;
  if (row.data === null || row.data.lead_id !== leadId) throw new EstimateError(NOT_SAVED);
  return data;
}

/**
 * Saves the whole draft. `expectedIso` is the stamp the screen loaded, exactly as the database gave it; if anyone
 * saved since, nothing is written and the person is told to reload. The draft is checked again here and read back;
 * returns the new stamp as the database gave it.
 */
/** Saves the whole draft. `draft` is whatever the screen posted; draftSchema checks it before anything is written. */
export async function saveDraft(ctx: ServerCtx, estimateId: string, expectedIso: string, draft: unknown): Promise<string> {
  estimateId = mustId(estimateId, GONE_ESTIMATE);
  const stamp = stampSchema.safeParse(expectedIso);
  if (!stamp.success) refuse(stamp.error);
  const parsed = draftSchema.safeParse(draft);
  if (!parsed.success) refuse(parsed.error);
  const checked = parsed.data;

  const { data, error } = await ctx.supabase.rpc("save_estimate_draft", {
    p_estimate: estimateId,
    p_expected: expectedIso,
    p_title: checked.title,
    p_sections: sectionsJson(checked.sections),
    p_exclusions: checked.exclusions ?? undefined,
    p_notes: checked.notes ?? undefined,
  });
  if (error !== null) fail(error);
  if (typeof data !== "string") throw new EstimateError(NOT_SAVED);

  // The save committed: any refusal from here on says so, so the screen reloads onto what is stored now.
  const stored = await readDraft(ctx, estimateId).catch((e: unknown) => {
    if (e instanceof EstimateError) throw new EstimateError(e.message, { committed: true });
    throw e;
  });
  // A stamp that has moved on means someone saved after this save: what is stored is theirs, so it can't be compared.
  if (!stampsEqual(stored.row.draft_saved_at, data)) throw new EstimateError(RELOAD, { committed: true });
  if (JSON.stringify(canonicalDraft(stored.draft)) !== JSON.stringify(canonicalDraft(checked)))
    throw new EstimateError(NOT_SAVED, { committed: true });
  return data;
}

/**
 * The lines to add for a library item or an assembly at a quantity, with today's prices copied (nothing is written).
 * An assembly must come back with every item it holds.
 */
export async function libraryLines(ctx: ServerCtx, request: { itemId?: string; assemblyId?: string; qtyMilli: number }): Promise<DraftLine[]> {
  const parsed = libraryRequestSchema.safeParse(request);
  if (!parsed.success) refuse(parsed.error);
  const { itemId, assemblyId, qtyMilli } = parsed.data;

  const { data, error } = await ctx.supabase.rpc("library_lines", {
    p_item: itemId ?? undefined,
    p_assembly: assemblyId ?? undefined,
    p_qty_milli: qtyMilli,
  });
  if (error !== null) fail(error);
  if (!Array.isArray(data) || data.length === 0) throw new EstimateError("Couldn't add those lines. Try again.");
  const lines = data.map(lineOf);
  if (assemblyId !== null) {
    const held = await ctx.supabase.from("assembly_items").select("assembly_id", { count: "exact", head: true }).eq("assembly_id", assemblyId);
    if (held.error !== null) throw held.error;
    if (held.count !== lines.length) throw new EstimateError("Couldn't add those lines. Try again.");
  } else if (lines.length !== 1) {
    throw new EstimateError("Couldn't add those lines. Try again.");
  }
  return lines;
}

/**
 * Freezes the draft as the next version. `expectedIso` is the draft stamp the screen shows, so a draft someone else
 * saved since is never frozen unseen. Reads the version back; returns its id and number.
 */
export async function saveVersion(ctx: ServerCtx, estimateId: string, expectedIso: string, label?: string): Promise<{ id: string; number: number }> {
  estimateId = mustId(estimateId, GONE_ESTIMATE);
  const stamp = stampSchema.safeParse(expectedIso);
  if (!stamp.success) refuse(stamp.error);
  const cleanLabel = labelSchema.safeParse(label ?? "");
  if (!cleanLabel.success) refuse(cleanLabel.error);

  const { data, error } = await ctx.supabase.rpc("save_estimate_version", {
    p_estimate: estimateId,
    p_expected: expectedIso,
    p_label: cleanLabel.data ?? undefined,
  });
  if (error !== null) fail(error);
  if (typeof data !== "string") throw new EstimateError(NOT_SAVED);
  const row = await ctx.supabase.from("estimate_versions").select("id, estimate_id, number, label").eq("id", data).maybeSingle();
  if (row.error !== null) throw row.error;
  if (row.data === null || row.data.estimate_id !== estimateId || row.data.label !== cleanLabel.data) throw new EstimateError(NOT_SAVED);
  return { id: data, number: row.data.number };
}

/**
 * Replaces the draft with a copy of a version (title, exclusions and notes included). `expectedIso` is the draft stamp
 * the screen shows. Reads the draft back and checks it is the version; returns the new stamp.
 */
export async function copyVersionToDraft(ctx: ServerCtx, versionId: string, expectedIso: string): Promise<string> {
  versionId = mustId(versionId, "That version no longer exists. Reload the page.");
  const stamp = stampSchema.safeParse(expectedIso);
  if (!stamp.success) refuse(stamp.error);

  const { data, error } = await ctx.supabase.rpc("copy_version_to_draft", { p_version: versionId, p_expected: expectedIso });
  if (error !== null) fail(error);
  if (typeof data !== "string") throw new EstimateError(NOT_SAVED);

  const version = await loadVersion(ctx, versionId);
  if (version === null) throw new EstimateError(NOT_SAVED);
  const stored = await readDraft(ctx, version.estimateId);
  if (!stampsEqual(stored.row.draft_saved_at, data)) throw new EstimateError(RELOAD);
  if (JSON.stringify(canonicalDraft(stored.draft)) !== JSON.stringify(canonicalDraft(versionToDraft(version)))) throw new EstimateError(NOT_SAVED);
  return data;
}

/** A template's stored body (the draft's form, snake case) as sections, or null when it isn't one. */
const storedBodySchema = z.array(
  z.object({
    name: z.string(),
    recommended_option_index: z.number().int(),
    options: z.array(z.object({ name: z.string(), lines: z.array(rawLineSchema) })),
  }),
);

function sectionsOfBody(body: unknown): DraftSection[] | null {
  const parsed = storedBodySchema.safeParse(body);
  if (!parsed.success) return null;
  return parsed.data.map((s) => ({
    name: s.name,
    recommendedOptionIndex: s.recommended_option_index,
    options: s.options.map((o) => ({ name: o.name, lines: o.lines.map(lineFromRaw) })),
  }));
}

/** Whether two lists of sections say the same thing. */
function sameSections(a: readonly DraftSection[], b: readonly DraftSection[]): boolean {
  const asDraft = (sections: readonly DraftSection[]): Draft => ({ title: "", exclusions: null, notes: null, sections: [...sections] });
  return JSON.stringify(canonicalDraft(asDraft(a))) === JSON.stringify(canonicalDraft(asDraft(b)));
}

/**
 * Adds (id null) or replaces a template from an estimate's draft, one of its versions or a typed list of sections,
 * then reads the row back and checks its body is the source's (branch review M-6): the sections sent, the version
 * (which never changes), or the draft. From a draft the stamp the screen shows goes with the save: the database holds
 * the draft still and refuses one someone saved since before saving anything (40001, "Reload"), so the template is
 * the draft at that stamp. When the draft has moved on again by the time it is read back, the database's check stands
 * and the comparison is skipped.
 */
export async function saveTemplate(ctx: ServerCtx, input: TemplateInput): Promise<string> {
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) refuse(parsed.error);
  const t = parsed.data;
  const source = t.source;

  const { data, error } = await ctx.supabase.rpc("save_estimate_template", {
    p_id: t.id ?? undefined,
    p_name: t.name,
    p_trade: t.trade ?? undefined,
    p_from_estimate: source.from === "estimate" ? source.estimateId : undefined,
    p_from_version: source.from === "version" ? source.versionId : undefined,
    p_body:
      source.from === "body"
        ? sectionsJson(source.sections.map((s) => ({ name: s.name, recommendedOptionIndex: s.recommendedOptionIndex, options: s.options })))
        : undefined,
    p_expected: source.from === "estimate" ? source.expected : undefined,
  });
  if (error !== null) fail(error);
  if (typeof data !== "string") throw new EstimateError(NOT_SAVED);
  const row = await ctx.supabase.from("estimate_templates").select("id, name, trade, body").eq("id", data).maybeSingle();
  if (row.error !== null) throw row.error;
  const r = row.data;
  if (r === null || r.name !== t.name || r.trade !== t.trade) throw new EstimateError(NOT_SAVED);
  const stored = sectionsOfBody(r.body);
  if (stored === null || stored.length === 0) throw new EstimateError(NOT_SAVED);

  let expected: DraftSection[] | null;
  if (source.from === "body") {
    expected = source.sections.map((s) => ({ name: s.name, recommendedOptionIndex: s.recommendedOptionIndex, options: s.options }));
  } else if (source.from === "version") {
    const version = await loadVersion(ctx, source.versionId);
    if (version === null) throw new EstimateError(NOT_SAVED);
    expected = versionToDraft(version).sections;
  } else {
    // Gone or still changing by now (readDraft's EstimateError) is after the save too: the database's check stands.
    const draft = await readDraft(ctx, source.estimateId).catch((e: unknown) => {
      if (e instanceof EstimateError) return null;
      throw e;
    });
    expected = draft !== null && stampsEqual(draft.row.draft_saved_at, source.expected) ? draft.draft.sections : null;
  }
  if (expected !== null && !sameSections(stored, expected)) throw new EstimateError(NOT_SAVED);
  return data;
}

/**
 * Renames a template or changes its trade (the library's Edit; spec §5.7), keeping its sections exactly: the stored
 * body is read and sent back whole, and saveTemplate reads the row back.
 */
export async function renameTemplate(ctx: ServerCtx, templateId: string, name: string, trade: string): Promise<string> {
  const id = mustId(templateId, "That template no longer exists. Reload the page.");
  const row = await ctx.supabase.from("estimate_templates").select("body").eq("id", id).maybeSingle();
  if (row.error !== null) throw row.error;
  if (row.data === null) throw new EstimateError("That template no longer exists. Reload the page.");
  const sections = sectionsOfBody(row.data.body);
  if (sections === null) throw new EstimateError(NOT_SAVED);
  return saveTemplate(ctx, { id, name, trade, source: { from: "body", sections } });
}

// ───────────────────────── Lead and job panels (Task 10) ─────────────────────────

async function latestVersionOf(ctx: ServerCtx, estimateId: string): Promise<VersionSummary | null> {
  const latest = await ctx.supabase
    .from("estimate_versions")
    .select(VERSION_COLUMNS)
    .eq("estimate_id", estimateId)
    .order("number", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latest.error !== null) throw latest.error;
  return latest.data === null ? null : summaryOf(latest.data);
}

async function summaryOfEstimate(ctx: ServerCtx, row: { id: string; lead_id: string }): Promise<EstimateSummary> {
  const version = await latestVersionOf(ctx, row.id);
  // Compared by content, as Win and Save version compare (estimate_has_unsaved_changes), never by stamps.
  const [draft, detail] = await Promise.all([readDraft(ctx, row.id), version === null ? null : loadVersion(ctx, version.id)]);
  return {
    estimateId: row.id,
    leadId: row.lead_id,
    latest: version,
    draftChanged: draftDiffersFromVersion(draft.draft, detail === null ? null : versionToDraft(detail)),
  };
}

/** The lead's estimate for its panel, or null when it has none (or the id isn't one). */
export async function estimateSummaryForLead(ctx: ServerCtx, leadId: string): Promise<EstimateSummary | null> {
  const id = idOf(leadId);
  if (id === null) return null;
  const row = await ctx.supabase.from("estimates").select("id, lead_id").eq("lead_id", id).maybeSingle();
  if (row.error !== null) throw row.error;
  return row.data === null ? null : summaryOfEstimate(ctx, row.data);
}

/**
 * The estimate a job was won with, for the job panel, or null when the job has none. The panel never says whether the
 * draft changed, so the draft and the version's lines aren't read (26 Dec 2026: that was half the panel's wait).
 */
export async function estimateSummaryForJob(ctx: ServerCtx, jobId: string): Promise<JobEstimateSummary | null> {
  const id = idOf(jobId);
  if (id === null) return null;
  const row = await ctx.supabase.from("estimates").select("id, lead_id").eq("job_id", id).maybeSingle();
  if (row.error !== null) throw row.error;
  if (row.data === null) return null;
  return { estimateId: row.data.id, leadId: row.data.lead_id, latest: await latestVersionOf(ctx, row.data.id) };
}
