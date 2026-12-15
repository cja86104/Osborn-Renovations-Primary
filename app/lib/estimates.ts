/**
 * Estimates, browser-safe (Phase 3A, Task 6): the draft's plain types, the version and load shapes, and the helpers the
 * builder needs. The Zod schemas that check a draft live in estimates.server.ts, as cost-library.server.ts holds the
 * library's. Money is integer cents, markup basis points and quantities thousandths (estimate-math.ts).
 */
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
};

export type DraftOption = { name: string; lines: DraftLine[] };
export type DraftSection = { name: string; recommendedOptionIndex: number; options: DraftOption[] };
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
