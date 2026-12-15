import { z } from "zod";
import type { ServerCtx } from "~/lib/auth/session.server";
import {
  LABOR_ROLES,
  LIBRARY_LIST_LIMIT,
  cleanText,
  readDecimal,
  type CostCode,
  type Library,
  type LibraryAssembly,
  type LibraryFilters,
  type LibraryItem,
  type LibraryPage,
  type LaborRole,
  type TemplateSummary,
} from "~/lib/cost-library";
import { ITEM_KINDS, LIMITS, UNITS } from "~/lib/estimate-math";
import { normalizeId } from "~/lib/ids";
import { charCount } from "~/lib/jobs";
import { postgrestValue } from "~/lib/leads.server";

// ───────────────────────── Forms (Zod; server only) ─────────────────────────

function requiredName(max: number) {
  return z
    .string()
    .transform((v) => cleanText(v) ?? "")
    .refine((v) => v !== "", { error: "Give it a name." })
    .refine((v) => charCount(v) <= max, { error: `Use ${String(max)} characters or fewer.` });
}

function optionalText(max: number, tooLong: string) {
  return z
    .string()
    .optional()
    .transform((v) => cleanText(v ?? ""))
    .refine((v) => v === null || charCount(v) <= max, { error: tooLong });
}

/** A required row id: blank or not an id reads as "Pick …". */
function requiredId(message: string) {
  return z
    .string()
    .optional()
    .transform((v) => (cleanText(v ?? "") ?? "").toLowerCase())
    .refine((v) => normalizeId(v) !== null, { error: message });
}

const unitField = z.enum(UNITS, { error: "Choose a unit." });

export const costCodeSchema = z.object({
  code: z
    .string()
    .transform((v) => cleanText(v) ?? "")
    .refine((v) => v !== "", { error: "Give it a code." })
    .refine((v) => charCount(v) <= 20, { error: "Use 20 characters or fewer." }),
  name: requiredName(LIMITS.nameMax),
  // "What goes in it" (0036): optional, the same limit as an item's description.
  description: optionalText(LIMITS.descriptionMax, `Use ${String(LIMITS.descriptionMax)} characters or fewer.`),
});
export type CostCodeInput = z.output<typeof costCodeSchema>;

const dollars = z.string().transform((value, ctx) => {
  const r = readDecimal(value, 2, LIMITS.unitCostCentsMax);
  if ("value" in r) return r.value;
  const message = {
    empty: "Enter the cost per unit.",
    negative: "A cost can't be negative.",
    format: "Use dollars and cents, like 12.50.",
    decimals: "Use dollars and cents, like 12.50.",
    max: "Use $1,000,000.00 or less.",
  }[r.problem];
  ctx.addIssue({ code: "custom", message });
  return z.NEVER;
});

/** Blank is null: the company's default markup applies when the item is added to an estimate. */
const markup = z
  .string()
  .optional()
  .transform((value, ctx) => {
    if ((value ?? "").trim() === "") return null;
    const r = readDecimal(value ?? "", 2, LIMITS.markupBpsMax);
    if ("value" in r) return r.value;
    const message = {
      empty: "Use a percent with up to 2 decimals, like 12.25.",
      negative: "A markup can't be negative.",
      format: "Use a percent with up to 2 decimals, like 12.25.",
      decimals: "Use a percent with up to 2 decimals, like 12.25.",
      max: "Use 500% or less.",
    }[r.problem];
    ctx.addIssue({ code: "custom", message });
    return z.NEVER;
  });

const quantity = z.string().transform((value, ctx) => {
  const r = readDecimal(value, 3, LIMITS.qtyMilliMax);
  if ("value" in r && r.value >= 1) return r.value;
  const message =
    "value" in r
      ? "Use a quantity above zero."
      : {
          empty: "Enter a quantity, like 12.5.",
          negative: "Use a quantity above zero.",
          format: "Enter a quantity, like 12.5.",
          decimals: "Use up to 3 decimals, like 12.5.",
          max: "Use 1,000,000 or less.",
        }[r.problem];
  ctx.addIssue({ code: "custom", message });
  return z.NEVER;
});

export const costItemSchema = z
  .object({
    kind: z.enum(ITEM_KINDS, { error: "Choose a kind." }),
    name: requiredName(LIMITS.nameMax),
    description: optionalText(LIMITS.descriptionMax, `Use ${String(LIMITS.descriptionMax)} characters or fewer.`),
    unit: unitField,
    unitCost: dollars,
    markup,
    costCodeId: requiredId("Pick a cost code."),
    trade: optionalText(120, "Use 120 characters or fewer for the trade."),
    laborRole: z
      .string()
      .optional()
      .transform((v, ctx): LaborRole | null => {
        const text = cleanText(v ?? "");
        if (text === null) return null;
        const role = LABOR_ROLES.find((r) => r === text);
        if (role !== undefined) return role;
        ctx.addIssue({ code: "custom", message: "Choose a role." });
        return z.NEVER;
      }),
  })
  .transform((v, ctx) => {
    const role = v.laborRole;
    if (role !== null && v.kind !== "labor") {
      ctx.addIssue({ code: "custom", path: ["laborRole"], message: "Only labor can be priced from a rate." });
      return z.NEVER;
    }
    if (role !== null && v.unit !== "hour") {
      ctx.addIssue({ code: "custom", path: ["laborRole"], message: "Labor priced from a rate is per hour." });
      return z.NEVER;
    }
    return {
      kind: v.kind,
      name: v.name,
      description: v.description,
      unit: v.unit,
      unitCostCents: v.unitCost,
      markupBps: v.markup,
      costCodeId: v.costCodeId,
      trade: v.trade,
      laborRole: role,
    };
  });
export type CostItemInput = z.output<typeof costItemSchema>;

export const assemblySchema = z.object({
  name: requiredName(LIMITS.nameMax),
  description: optionalText(LIMITS.descriptionMax, `Use ${String(LIMITS.descriptionMax)} characters or fewer.`),
  unit: unitField,
  trade: optionalText(120, "Use 120 characters or fewer for the trade."),
  items: z
    .array(
      z
        .object({
          costItemId: z
            .string()
            .refine((v) => normalizeId(v) !== null, { error: "Choose an item." })
            .transform((v) => normalizeId(v) ?? ""),
          quantity,
        })
        .transform((v) => ({ costItemId: v.costItemId, qtyPerUnitMilli: v.quantity })),
      { error: "Add at least one item." },
    )
    .min(1, { error: "Add at least one item." })
    .max(LIMITS.linesPerDraftMax, { error: "An assembly holds up to 2,000 items." }),
});
export type AssemblyInput = z.output<typeof assemblySchema>;


/** A change the database refused or that saved nothing, with what people see. */
export class LibraryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LibraryError";
  }
}

const NOT_SAVED = "Nothing was saved. Try again.";
const GONE = "That one is gone. Reload the page.";

/**
 * What people see for a refusal from the library functions (0035), or null for an error that isn't one of the known
 * ones (the caller rethrows it).
 */
export function libraryErrorFor(error: { code?: string; message?: string }): LibraryError | null {
  switch (error.code) {
    case "42501":
      return new LibraryError("Only owner or office can work with the cost library.");
    case "23505":
      return new LibraryError("That code is already used.");
    case "P0002":
      return new LibraryError(GONE);
    case "23514":
      return new LibraryError("Check the form: something in it can't be saved.");
    case "22P05":
      return new LibraryError("Check the form: something in it can't be saved.");
    // A lock wait or deadlock between two people saving (the functions lock rows with `for update` / `for share`).
    case "40001":
    case "40P01":
    case "55P03":
      return new LibraryError("Someone else changed this. Reload and try again.");
    // The library functions never delete, and they lock an item's code before using it, so a missing parent is
    // already a 22023 ("archived or gone"); mapped only so a race never shows as an error page.
    case "23503":
      return new LibraryError("That code, item or assembly is gone. Reload the page.");
    case "22023": {
      const message = error.message ?? "";
      if (message.startsWith("Pick a cost code")) return new LibraryError("Pick a cost code.");
      if (message.startsWith("That item is archived")) return new LibraryError("That item is archived. Restore it or pick another.");
      if (message.startsWith("That cost code is archived")) return new LibraryError("That cost code is archived. Restore it or pick another.");
      if (message.startsWith("That trade is not")) return new LibraryError("Choose one of the company's trades.");
      // A value the form must send (branch review M-4).
      if (message === "Kind is required") return new LibraryError("Choose a kind.");
      if (message === "Unit is required") return new LibraryError("Choose a unit.");
      if (message === "Unit cost is required") return new LibraryError("Enter a unit cost.");
      if (message === "Quantity is required") return new LibraryError("Enter a quantity for each item.");
      return new LibraryError("Check the form: something in it can't be saved.");
    }
    default:
      return null;
  }
}

function fail(error: { code?: string; message: string }): never {
  const known = libraryErrorFor(error);
  if (known !== null) throw known;
  throw new Error(error.message);
}

/**
 * The id as Postgres writes it, refused as gone when it isn't one, so nothing malformed reaches the database
 * (branch review M-5). A null id (adding) stays null.
 */
function checkedId(id: string): string;
function checkedId(id: string | null): string | null;
function checkedId(id: string | null): string | null {
  if (id === null) return null;
  const r = normalizeId(id);
  if (r === null) throw new LibraryError(GONE);
  return r;
}

/**
 * A LIKE pattern matching `text` anywhere: `%`, `_` and `\` in it are matched literally. PostgREST also reads `*` in a
 * like value as `%`, and there is no way to escape it, so `*` is turned into a space first (`searchText`).
 */
export function likePattern(text: string): string {
  return `%${searchText(text).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** What someone typed to search for: `*` (a PostgREST wildcard) becomes a space, ends trimmed. */
export function searchText(text: string): string {
  return text.replaceAll("*", " ").trim();
}

/** The ilike clauses of a PostgREST `or=(…)` filter for one search text, each value quoted and escaped. */
export function ilikeAny(columns: readonly string[], text: string): string[] {
  const value = postgrestValue(likePattern(text));
  return columns.map((c) => `${c}.ilike.${value}`);
}

function itemKind(value: string): LibraryItem["kind"] {
  const found = ITEM_KINDS.find((k) => k === value);
  if (found === undefined) throw new Error(`Unknown item kind ${value}`);
  return found;
}

function unitOf(value: string): LibraryItem["unit"] {
  const found = UNITS.find((u) => u === value);
  if (found === undefined) throw new Error(`Unknown unit ${value}`);
  return found;
}

function laborRole(value: string | null): LibraryItem["laborRole"] {
  if (value === null) return null;
  const found = LABOR_ROLES.find((r) => r === value);
  if (found === undefined) throw new Error(`Unknown labor role ${value}`);
  return found;
}

const ITEM_COLUMNS = "id, kind, name, description, unit, unit_cost_cents, markup_bps, cost_code_id, trade, labor_role, archived_at";

/** Matching cost codes an item search follows (the codes go in the request's URL, so they are capped). */
const CODE_MATCH_LIMIT = 100;
/** Assemblies per request for their items, and rows per request for one page of items (PostgREST returns at most 1,000). */
const ASSEMBLIES_PER_REQUEST = 100;
const ITEM_ROWS_PER_REQUEST = 1000;

function page<T>(rows: T[], count: number | null, forceTruncated = false): LibraryPage<T> {
  const total = count ?? rows.length;
  return { rows, total, truncated: forceTruncated || total > rows.length };
}

/** Every item row of the listed assemblies, read in pages of up to 1,000 and checked against the count PostgREST gave. */
async function assemblyItemsOf(ctx: ServerCtx, assemblyIds: string[]): Promise<Map<string, { sort: number; costItemId: string; qtyPerUnitMilli: number }[]>> {
  const byAssembly = new Map<string, { sort: number; costItemId: string; qtyPerUnitMilli: number }[]>();
  for (let i = 0; i < assemblyIds.length; i += ASSEMBLIES_PER_REQUEST) {
    const ids = assemblyIds.slice(i, i + ASSEMBLIES_PER_REQUEST);
    let read = 0;
    let expected: number | null = null;
    for (;;) {
      const { data, error, count } = await ctx.supabase
        .from("assembly_items")
        .select("assembly_id, cost_item_id, qty_per_unit_milli, sort", { count: "exact" })
        .in("assembly_id", ids)
        .order("assembly_id")
        .order("sort")
        .range(read, read + ITEM_ROWS_PER_REQUEST - 1);
      if (error !== null) throw error;
      expected ??= count;
      for (const row of data) {
        const list = byAssembly.get(row.assembly_id) ?? [];
        list.push({ sort: row.sort, costItemId: row.cost_item_id, qtyPerUnitMilli: row.qty_per_unit_milli });
        byAssembly.set(row.assembly_id, list);
      }
      read += data.length;
      // Stop when everything the count promised is read: a further .range() past the end can be answered with 416.
      if (data.length < ITEM_ROWS_PER_REQUEST || (expected !== null && read >= expected)) break;
    }
    if (expected !== null && read !== expected) throw new Error(`Assembly items read ${String(read)} of ${String(expected)}`);
  }
  return byAssembly;
}

/**
 * The library for the pick lists and the library screen: cost codes, items and assemblies (with their items in order),
 * each list at most LIBRARY_LIST_LIMIT rows with its `total` and `truncated` ("Showing 500 of N — narrow your search").
 * `archived: true` lists only archived rows; otherwise only current ones. `search` matches names, descriptions and
 * codes without regard to case (an item also matches by its cost code; over 100 matching codes marks the items list
 * truncated); `trade` and `kind` narrow items, and `trade` narrows assemblies.
 */
export async function listLibrary(ctx: ServerCtx, filters: LibraryFilters = {}): Promise<Library> {
  const { supabase } = ctx;
  const search = searchText(filters.search ?? "");
  const archivedOnly = filters.archived === true;

  let codeIdsMatching: string[] = [];
  let codeMatchesCapped = false;
  if (search !== "") {
    const matching = await supabase
      .from("cost_codes")
      .select("id")
      .or(ilikeAny(["code", "name"], search).join(","))
      .order("code")
      .limit(CODE_MATCH_LIMIT + 1);
    if (matching.error !== null) throw matching.error;
    codeMatchesCapped = matching.data.length > CODE_MATCH_LIMIT;
    codeIdsMatching = matching.data.slice(0, CODE_MATCH_LIMIT).map((c) => c.id);
  }

  let codes = supabase.from("cost_codes").select("id, code, name, description, archived_at", { count: "exact" });
  let items = supabase.from("cost_items").select(ITEM_COLUMNS, { count: "exact" });
  let assemblies = supabase.from("assemblies").select("id, name, description, unit, trade, archived_at", { count: "exact" });
  if (archivedOnly) {
    codes = codes.not("archived_at", "is", null);
    items = items.not("archived_at", "is", null);
    assemblies = assemblies.not("archived_at", "is", null);
  } else {
    codes = codes.is("archived_at", null);
    items = items.is("archived_at", null);
    assemblies = assemblies.is("archived_at", null);
  }
  if (search !== "") {
    codes = codes.or(ilikeAny(["code", "name", "description"], search).join(","));
    items = items.or(
      [...ilikeAny(["name", "description"], search), ...(codeIdsMatching.length === 0 ? [] : [`cost_code_id.in.(${codeIdsMatching.join(",")})`])].join(","),
    );
    assemblies = assemblies.or(ilikeAny(["name", "description"], search).join(","));
  }
  if (filters.trade !== undefined && filters.trade !== "") {
    items = items.eq("trade", filters.trade);
    assemblies = assemblies.eq("trade", filters.trade);
  }
  if (filters.kind !== undefined) items = items.eq("kind", filters.kind);

  const [codeRows, itemRows, assemblyRows] = await Promise.all([
    codes.order("code").limit(LIBRARY_LIST_LIMIT),
    items.order("name").limit(LIBRARY_LIST_LIMIT),
    assemblies.order("name").limit(LIBRARY_LIST_LIMIT),
  ]);
  if (codeRows.error !== null) throw codeRows.error;
  if (itemRows.error !== null) throw itemRows.error;
  if (assemblyRows.error !== null) throw assemblyRows.error;
  const itemsOf = await assemblyItemsOf(
    ctx,
    assemblyRows.data.map((a) => a.id),
  );

  return {
    costCodes: page(
      codeRows.data.map((c): CostCode => ({ id: c.id, code: c.code, name: c.name, description: c.description, archivedAt: c.archived_at })),
      codeRows.count,
    ),
    items: page(
      itemRows.data.map(
        (i): LibraryItem => ({
          id: i.id,
          kind: itemKind(i.kind),
          name: i.name,
          description: i.description,
          unit: unitOf(i.unit),
          unitCostCents: i.unit_cost_cents,
          markupBps: i.markup_bps,
          costCodeId: i.cost_code_id,
          trade: i.trade,
          laborRole: laborRole(i.labor_role),
          archivedAt: i.archived_at,
        }),
      ),
      itemRows.count,
      codeMatchesCapped,
    ),
    assemblies: page(
      assemblyRows.data.map(
        (a): LibraryAssembly => ({
          id: a.id,
          name: a.name,
          description: a.description,
          unit: unitOf(a.unit),
          trade: a.trade,
          archivedAt: a.archived_at,
          items: [...(itemsOf.get(a.id) ?? [])].sort((x, y) => x.sort - y.sort).map(({ costItemId, qtyPerUnitMilli }) => ({ costItemId, qtyPerUnitMilli })),
        }),
      ),
      assemblyRows.count,
    ),
  };
}

/** Adds (id null) or edits a cost code, then reads it back. */
export async function saveCostCode(ctx: ServerCtx, id: string | null, input: CostCodeInput): Promise<string> {
  id = checkedId(id);
  const { data, error } = await ctx.supabase.rpc("save_cost_code", {
    p_id: id ?? undefined,
    p_code: input.code,
    p_name: input.name,
    // Always sent: the form is the whole code, so an empty box clears it (0036).
    p_description: input.description ?? "",
  });
  if (error !== null) fail(error);
  if (typeof data !== "string") throw new LibraryError(NOT_SAVED);
  const row = await ctx.supabase.from("cost_codes").select("code, name, description").eq("id", data).maybeSingle();
  if (row.error !== null) throw row.error;
  if (row.data === null || row.data.code !== input.code || row.data.name !== input.name || row.data.description !== input.description)
    throw new LibraryError(NOT_SAVED);
  return data;
}

/** Reads `archived_at` back and checks it says what was asked. */
async function checkArchived(ctx: ServerCtx, table: "cost_codes" | "cost_items" | "assemblies", id: string, archived: boolean): Promise<void> {
  const row = await ctx.supabase.from(table).select("archived_at").eq("id", id).maybeSingle();
  if (row.error !== null) throw row.error;
  if (row.data === null || (row.data.archived_at !== null) !== archived) throw new LibraryError(NOT_SAVED);
}

export async function setCostCodeArchived(ctx: ServerCtx, id: string, archived: boolean): Promise<void> {
  id = checkedId(id);
  const { error } = await ctx.supabase.rpc("set_cost_code_archived", { p_id: id, p_archived: archived });
  if (error !== null) fail(error);
  await checkArchived(ctx, "cost_codes", id, archived);
}

/** Adds (id null) or edits a cost item (the whole form), then reads every field back. */
export async function saveCostItem(ctx: ServerCtx, id: string | null, input: CostItemInput): Promise<string> {
  id = checkedId(id);
  const { data, error } = await ctx.supabase.rpc("save_cost_item", {
    p_id: id ?? undefined,
    p_item: {
      kind: input.kind,
      name: input.name,
      description: input.description,
      unit: input.unit,
      unit_cost_cents: input.unitCostCents,
      markup_bps: input.markupBps,
      cost_code_id: input.costCodeId,
      trade: input.trade,
      labor_role: input.laborRole,
    },
  });
  if (error !== null) fail(error);
  if (typeof data !== "string") throw new LibraryError(NOT_SAVED);
  const row = await ctx.supabase.from("cost_items").select(ITEM_COLUMNS).eq("id", data).maybeSingle();
  if (row.error !== null) throw row.error;
  const s = row.data;
  if (
    s === null ||
    s.kind !== input.kind ||
    s.name !== input.name ||
    s.description !== input.description ||
    s.unit !== input.unit ||
    s.unit_cost_cents !== input.unitCostCents ||
    s.markup_bps !== input.markupBps ||
    s.cost_code_id !== input.costCodeId ||
    s.trade !== input.trade ||
    s.labor_role !== input.laborRole
  )
    throw new LibraryError(NOT_SAVED);
  return data;
}

export async function setCostItemArchived(ctx: ServerCtx, id: string, archived: boolean): Promise<void> {
  id = checkedId(id);
  const { error } = await ctx.supabase.rpc("set_cost_item_archived", { p_id: id, p_archived: archived });
  if (error !== null) fail(error);
  await checkArchived(ctx, "cost_items", id, archived);
}

/** Adds (id null) or edits an assembly with its whole item list, then reads the assembly and its items back. */
export async function saveAssembly(ctx: ServerCtx, id: string | null, input: AssemblyInput): Promise<string> {
  id = checkedId(id);
  const { data, error } = await ctx.supabase.rpc("save_assembly", {
    p_id: id ?? undefined,
    p_assembly: { name: input.name, description: input.description, unit: input.unit, trade: input.trade },
    p_items: input.items.map((i) => ({ cost_item_id: i.costItemId, qty_per_unit_milli: i.qtyPerUnitMilli })),
  });
  if (error !== null) fail(error);
  if (typeof data !== "string") throw new LibraryError(NOT_SAVED);
  const [row, rows] = await Promise.all([
    ctx.supabase.from("assemblies").select("name, description, unit, trade").eq("id", data).maybeSingle(),
    ctx.supabase.from("assembly_items").select("cost_item_id, qty_per_unit_milli, sort").eq("assembly_id", data).order("sort"),
  ]);
  if (row.error !== null) throw row.error;
  if (rows.error !== null) throw rows.error;
  const s = row.data;
  if (
    s === null ||
    s.name !== input.name ||
    s.description !== input.description ||
    s.unit !== input.unit ||
    s.trade !== input.trade ||
    rows.data.length !== input.items.length ||
    !input.items.every((want, i) => {
      const got = rows.data[i];
      return got !== undefined && got.cost_item_id === want.costItemId && got.qty_per_unit_milli === want.qtyPerUnitMilli;
    })
  )
    throw new LibraryError(NOT_SAVED);
  return data;
}

export async function setAssemblyArchived(ctx: ServerCtx, id: string, archived: boolean): Promise<void> {
  id = checkedId(id);
  const { error } = await ctx.supabase.rpc("set_assembly_archived", { p_id: id, p_archived: archived });
  if (error !== null) fail(error);
  await checkArchived(ctx, "assemblies", id, archived);
}

/** Templates for the list: no body. Newest change first. */
export async function listTemplates(ctx: ServerCtx): Promise<TemplateSummary[]> {
  const { data, error } = await ctx.supabase.from("estimate_templates").select("id, name, trade, updated_at").order("updated_at", { ascending: false });
  if (error !== null) throw error;
  return data.map((t) => ({ id: t.id, name: t.name, trade: t.trade, updatedAt: t.updated_at }));
}

/** Removes a template (estimates started from it keep their own copy), then checks it is gone. */
export async function deleteTemplate(ctx: ServerCtx, id: string): Promise<void> {
  id = checkedId(id);
  const { error } = await ctx.supabase.rpc("delete_estimate_template", { p_id: id });
  if (error !== null) fail(error);
  const row = await ctx.supabase.from("estimate_templates").select("id").eq("id", id).maybeSingle();
  if (row.error !== null) throw row.error;
  if (row.data !== null) throw new LibraryError(NOT_SAVED);
}

// ───────────────────────── Library screen (Task 8) ─────────────────────────

const CODE_ROWS_PER_REQUEST = 1000;
const NAMES_PER_REQUEST = 100;

/**
 * Every cost code, current and archived, for the screen's pick list and for naming the code on each row (an item
 * keeps an archived code). Read in pages of up to 1,000 and checked against the count PostgREST gave.
 */
export async function listAllCostCodes(ctx: ServerCtx): Promise<CostCode[]> {
  const codes: CostCode[] = [];
  let expected: number | null = null;
  for (;;) {
    const { data, error, count } = await ctx.supabase
      .from("cost_codes")
      .select("id, code, name, description, archived_at", { count: "exact" })
      .order("code")
      .order("id")
      .range(codes.length, codes.length + CODE_ROWS_PER_REQUEST - 1);
    if (error !== null) throw error;
    expected ??= count;
    for (const c of data) codes.push({ id: c.id, code: c.code, name: c.name, description: c.description, archivedAt: c.archived_at });
    if (data.length < CODE_ROWS_PER_REQUEST || (expected !== null && codes.length >= expected)) break;
  }
  if (expected !== null && codes.length !== expected) throw new Error(`Cost codes read ${String(codes.length)} of ${String(expected)}`);
  return codes;
}

/** The names of the given items (an assembly may hold items not in the listed page, archived ones included). */
export async function itemNamesById(ctx: ServerCtx, ids: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  const names = new Map<string, string>();
  for (let i = 0; i < unique.length; i += NAMES_PER_REQUEST) {
    const { data, error } = await ctx.supabase.from("cost_items").select("id, name").in("id", unique.slice(i, i + NAMES_PER_REQUEST));
    if (error !== null) throw error;
    for (const row of data) names.set(row.id, row.name);
  }
  return names;
}

/** Each staff role's labor rate in force on the company's today, as Postgres copies it into estimates (null: none set). */
export async function currentLaborRates(ctx: ServerCtx): Promise<Record<LaborRole, number | null>> {
  const rateOf = async (role: LaborRole): Promise<number | null> => {
    const { data, error } = await ctx.supabase.rpc("current_labor_rate_cents", { p_role: role });
    if (error !== null) throw error;
    return typeof data === "number" ? data : null;
  };
  const [owner, office, crewLead, crew] = await Promise.all([rateOf("owner"), rateOf("office"), rateOf("crew_lead"), rateOf("crew")]);
  return { owner, office, crew_lead: crewLead, crew };
}
