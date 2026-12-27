/**
 * Cost library forms, browser-safe (Phase 3A, Task 5): the typed-number parsers, labels, constants and plain types.
 * The Zod schemas that use them live in cost-library.server.ts, as trade-partners.server.ts holds its schema. Money
 * is integer cents, markup basis points and quantities thousandths; typed values are read from their digits with
 * BigInt arithmetic, never floating point.
 */
import { LIMITS } from "~/lib/estimate-math";
import type { ItemKind, Unit } from "~/lib/estimate-math";

/** Staff roles that carry a labor rate (cost_items.labor_role). */
export const LABOR_ROLES = ["owner", "office", "crew_lead", "crew"] as const;
export type LaborRole = (typeof LABOR_ROLES)[number];

export type DecimalProblem = "empty" | "negative" | "format" | "decimals" | "max";

// Thousands groups must not start with 0 ("0,001" is not a number); ASCII digits only (no `u` flag).
const NUMBER_PATTERN = /^([1-9]\d{0,2}(?:,\d{3})+|\d+)?(?:\.(\d+))?$/;

/**
 * A typed number with up to `decimals` decimal places, as the whole count of 1/10^decimals units. Commas between
 * thousands, a leading `$` and a trailing `%` are allowed; spaces only at the ends (or after `$` / before `%`).
 * A minus sign (including "-0") is refused as negative.
 */
export function readDecimal(text: string, decimals: number, max: number): { value: number } | { problem: DecimalProblem } {
  const cleaned = text.trim().replace(/^\$\s*/, "").replace(/\s*%$/, "");
  if (cleaned === "") return { problem: "empty" };
  if (cleaned.startsWith("-")) return { problem: "negative" };
  const match = NUMBER_PATTERN.exec(cleaned);
  if (match === null || (match[1] === undefined && match[2] === undefined)) return { problem: "format" };
  const whole = (match[1] ?? "").replaceAll(",", "");
  const fraction = match[2] ?? "";
  if (fraction.length > decimals) return { problem: "decimals" };
  if (whole.length > 30) return { problem: "max" };
  const units = BigInt(whole === "" ? "0" : whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0") || "0");
  if (units > BigInt(max)) return { problem: "max" };
  return { value: Number(units) };
}

/** "1,234.50" or "$1,234.50" → 123450; null when it isn't dollars and cents within the limit. */
export function parseDollarsToCents(text: string, max: number = LIMITS.unitCostCentsMax): number | null {
  const r = readDecimal(text, 2, max);
  return "value" in r ? r.value : null;
}

/** "12.5" → 12500 (thousandths); null when it has over 3 decimals or is past the limit. */
export function parseQuantityToMilli(text: string): number | null {
  const r = readDecimal(text, 3, LIMITS.qtyMilliMax);
  return "value" in r ? r.value : null;
}

/** "25%" or "25" → 2500 (basis points); "12.25" → 1225; null when it has over 2 decimals or is past the limit. */
export function parseMarkupToBps(text: string): number | null {
  const r = readDecimal(text, 2, LIMITS.markupBpsMax);
  return "value" in r ? r.value : null;
}

/** Text with CRLF made LF and trimmed; blank is null. */
export function cleanText(value: string): string | null {
  const trimmed = value.replace(/\r\n?/g, "\n").trim();
  return trimmed === "" ? null : trimmed;
}

/** A cost code: its code, its name and what goes in it (0036; null when not written). */
export type CostCode = { id: string; code: string; name: string; description: string | null; archivedAt: string | null };
export type LibraryItem = {
  id: string;
  kind: ItemKind;
  name: string;
  description: string | null;
  unit: Unit;
  unitCostCents: number;
  markupBps: number | null;
  costCodeId: string;
  trade: string | null;
  laborRole: LaborRole | null;
  archivedAt: string | null;
};
export type LibraryAssembly = {
  id: string;
  name: string;
  description: string | null;
  unit: Unit;
  trade: string | null;
  archivedAt: string | null;
  items: { costItemId: string; qtyPerUnitMilli: number }[];
};
/** One list from the library: at most LIBRARY_LIST_LIMIT rows, with how many match in all so a screen can say so. */
export type LibraryPage<T> = { rows: T[]; total: number; truncated: boolean };
export type Library = { costCodes: LibraryPage<CostCode>; items: LibraryPage<LibraryItem>; assemblies: LibraryPage<LibraryAssembly> };
export const LIBRARY_LIST_LIMIT = 500;
export type LibraryFilters = { search?: string; trade?: string; kind?: ItemKind; archived?: boolean };
export type TemplateSummary = { id: string; name: string; trade: string | null; updatedAt: string };
