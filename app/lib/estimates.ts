/**
 * Estimates, browser-safe (Phase 3A, Task 6): the draft's plain types, the version and load shapes, and the helpers the
 * builder needs. The Zod schemas that check a draft live in estimates.server.ts, as cost-library.server.ts holds the
 * library's. Money is integer cents, markup basis points and quantities thousandths (estimate-math.ts).
 */
import { formatCents } from "~/lib/money";
import { estimateTotals, type EstimateTotals, type ItemKind, type LineKind, type Unit } from "~/lib/estimate-math";

export type DraftLine = {
  kind: LineKind;
  /** The library kind of an item line; null for allowances and credits. */
  itemKind: ItemKind | null;
  description: string;
  unit: Unit;
  qtyMilli: number;
  unitCostCents: number;
  markupBps: number;
  costCodeId: string | null;
  specialOrder: boolean;
  specialOrderNote: string | null;
  sourceItemId: string | null;
  sourceAssemblyId: string | null;
  assemblyGroup: string | null;
  archivedSource: boolean;
  /** Screen-only: a stable key for the builder's list (never saved; canonicalDraft drops it). */
  clientKey?: string;
};

export type DraftOption = { name: string; lines: DraftLine[] };
export type DraftSection = {
  name: string;
  recommendedOptionIndex: number;
  options: DraftOption[];
  /** Screen-only: a stable key for the builder's list (never saved; canonicalDraft drops it). */
  clientKey?: string;
};
export type Draft = { title: string; exclusions: string | null; notes: string | null; sections: DraftSection[] };

/** The estimate row a screen keeps: `draftSavedAt` is the stamp to send back exactly as the database gave it. */
export type EstimateHeader = { id: string; leadId: string; jobId: string | null; draftSavedAt: string };
export type EstimateSettings = { defaultMarkupBps: number | null; overheadBps: number | null };

export type VersionSummary = {
  id: string;
  number: number;
  label: string | null;
  savedAt: string;
  savedBy: string | null;
  title: string;
  /** What the company settings said when it was saved; null where "Not set yet". */
  defaultMarkupBps: number | null;
  overheadBps: number | null;
  costCents: number;
  priceCents: number;
  lowPriceCents: number;
  highPriceCents: number;
};

export type VersionLine = DraftLine & {
  /** The cost code's code and name when the version was saved (null when the line has none); renaming it later changes neither. */
  costCodeCode: string | null;
  costCodeName: string | null;
  lineCostCents: number;
  linePriceCents: number;
};
export type VersionOption = { name: string; costCents: number; priceCents: number; lines: VersionLine[] };
export type VersionSection = { name: string; recommendedOptionIndex: number; options: VersionOption[] };
export type VersionDetail = VersionSummary & {
  estimateId: string;
  exclusions: string | null;
  notes: string | null;
  sections: VersionSection[];
};

/** A frozen version as a draft (what copying it to the draft produces). */
export function versionToDraft(v: VersionDetail): Draft {
  return {
    title: v.title,
    exclusions: v.exclusions,
    notes: v.notes,
    sections: v.sections.map((s) => ({
      name: s.name,
      recommendedOptionIndex: s.recommendedOptionIndex,
      options: s.options.map((o) => ({
        name: o.name,
        lines: o.lines.map((l) => canonicalLine(l)),
      })),
    })),
  };
}

export type LoadedEstimate = {
  estimate: EstimateHeader;
  draft: Draft;
  versions: VersionSummary[];
  settings: EstimateSettings;
  /** The lead is won or lost, or the estimate is linked to a job: the draft can't change. */
  readOnly: boolean;
};

/** A line with its fields in a fixed order, so two drafts can be compared as text. */
function canonicalLine(l: DraftLine): DraftLine {
  return {
    kind: l.kind,
    itemKind: l.itemKind,
    description: l.description,
    unit: l.unit,
    qtyMilli: l.qtyMilli,
    unitCostCents: l.unitCostCents,
    markupBps: l.markupBps,
    costCodeId: l.costCodeId,
    specialOrder: l.specialOrder,
    specialOrderNote: l.specialOrderNote,
    sourceItemId: l.sourceItemId,
    sourceAssemblyId: l.sourceAssemblyId,
    assemblyGroup: l.assemblyGroup,
    archivedSource: l.archivedSource,
  };
}

/** The draft with every field in a fixed order and nothing extra: equal drafts give equal JSON. */
export function canonicalDraft(d: Draft): Draft {
  return {
    title: d.title,
    exclusions: d.exclusions,
    notes: d.notes,
    sections: d.sections.map((s) => ({
      name: s.name,
      recommendedOptionIndex: s.recommendedOptionIndex,
      options: s.options.map((o) => ({ name: o.name, lines: o.lines.map(canonicalLine) })),
    })),
  };
}

/** Whether two drafts say the same thing (what a screen asks to know if there are unsaved changes). */
export function draftsEqual(a: Draft, b: Draft): boolean {
  return JSON.stringify(canonicalDraft(a)) === JSON.stringify(canonicalDraft(b));
}

/** Whether two database timestamps are the same instant (the text may differ, "Z" or "+00:00"). */
export function stampsEqual(a: string, b: string): boolean {
  const x = Date.parse(a);
  return !Number.isNaN(x) && x === Date.parse(b);
}

/**
 * Cost, price, low and high and the margins of a draft, as the builder's totals bar shows them. Returns null while the
 * draft is past a limit (a value out of range, too many lines, sections or options, a recommended option outside its
 * section): the builder calls this on drafts that aren't checked yet and shows the form's messages instead.
 */
export function draftTotals(draft: Draft, overheadBps: number | null): EstimateTotals | null {
  try {
    return estimateTotals(draft.sections, overheadBps);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

// ───────────────────────── Builder helpers (Task 9) ─────────────────────────

/** Thousandths as a person types the quantity: 12500 → "12.5", 1000 → "1". */
export function quantityText(milli: number): string {
  const whole = Math.floor(milli / 1000);
  const rest = milli % 1000;
  return rest === 0 ? String(whole) : `${String(whole)}.${String(rest).padStart(3, "0").replace(/0+$/, "")}`;
}

/** Basis points as a percent: 2500 → "25%", 1225 → "12.25%", 1250 → "12.5%". */
export function percentText(bps: number): string {
  const whole = Math.floor(bps / 100);
  const rest = bps % 100;
  return rest === 0 ? `${String(whole)}%` : `${String(whole)}.${String(rest).padStart(2, "0").replace(/0+$/, "")}%`;
}

/**
 * A new line the builder adds by hand. Allowances and credits are one lump sum with no markup (spec §5.2, §5.5; the
 * database refuses anything else); an item starts at quantity 1 each with the company's default markup (0 if not set).
 */
export function blankLine(kind: DraftLine["kind"], defaultMarkupBps: number | null): DraftLine {
  const lump = kind !== "item";
  return {
    kind,
    itemKind: lump ? null : "material",
    description: "",
    unit: lump ? "lump_sum" : "each",
    qtyMilli: 1000,
    unitCostCents: 0,
    markupBps: lump ? 0 : (defaultMarkupBps ?? 0),
    costCodeId: null,
    specialOrder: false,
    specialOrderNote: null,
    sourceItemId: null,
    sourceAssemblyId: null,
    assemblyGroup: null,
    archivedSource: false,
  };
}

const OPTION_NAMES = ["Good", "Better", "Best"] as const;

/** The name a new option gets by its place: Good, Better, Best. */
export function newOptionName(index: number): string {
  return OPTION_NAMES[index] ?? `Option ${String(index + 1)}`;
}

/** What the job panel shows of an estimate (owner and office only, as every 3A read). */
export type JobEstimateSummary = {
  estimateId: string;
  leadId: string;
  /** The newest saved version, or null when none is saved yet. */
  latest: VersionSummary | null;
};

/** What the lead panel shows: the same, and whether the draft says something the latest version doesn't. */
export type EstimateSummary = JobEstimateSummary & {
  /** The draft was saved after the latest version (or there is no version yet). */
  draftChanged: boolean;
};

// ───────────────────────── Builder helpers (final review) ─────────────────────────

let keySeed = 0;
/** A key for a section or line the builder shows, unique on this page. */
export function newClientKey(): string {
  keySeed += 1;
  return `k${String(keySeed)}`;
}

/** The draft with a stable client key on every section and line, so lists keep their rows when one is removed. */
export function withClientKeys(draft: Draft): Draft {
  return {
    ...draft,
    sections: draft.sections.map((s) => ({
      ...s,
      clientKey: s.clientKey ?? newClientKey(),
      options: s.options.map((o) => ({ ...o, lines: o.lines.map((l) => ({ ...l, clientKey: l.clientKey ?? newClientKey() })) })),
    })),
  };
}

/**
 * Whether the draft says something the version doesn't (the database's estimate_has_unsaved_changes): a draft with no
 * line is never a change, and with no version any line is.
 */
export function draftDiffersFromVersion(draft: Draft, version: Draft | null): boolean {
  if (!draft.sections.some((s) => s.options.some((o) => o.lines.length > 0))) return false;
  return version === null || !draftsEqual(draft, version);
}

/** Dollars without cents when the cents are zero: "$13,700"; "$13,700.50" otherwise (mockups' option ranges). */
export function formatWholeCents(cents: number): string {
  const text = formatCents(cents);
  return text.endsWith(".00") ? text.slice(0, -3) : text;
}

/** "just now" or "4 min ago" for a save within the hour before `nowIso`; null otherwise (show the time instead). */
export function editedAgoText(savedIso: string, nowIso: string): string | null {
  const saved = Date.parse(savedIso);
  const now = Date.parse(nowIso);
  if (Number.isNaN(saved) || Number.isNaN(now)) return null;
  const minutes = Math.floor((now - saved) / 60_000);
  if (minutes < 0 || minutes >= 60) return null;
  return minutes === 0 ? "just now" : `${String(minutes)} min ago`;
}

/**
 * When the database has a newer draft than the builder took in: "keep" what the screen shows when it already says
 * what is stored, or when the stored draft is exactly what this screen posted (its own save) and the person has typed
 * since; otherwise "take" the stored draft (another person's save, Start again from a version).
 */
export function draftOnReload(screen: Draft, stored: Draft, posted: Draft | null): "keep" | "take" {
  if (draftsEqual(screen, stored)) return "keep";
  return posted !== null && draftsEqual(stored, posted) ? "keep" : "take";
}
