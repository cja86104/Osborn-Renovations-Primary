/**
 * Proposals, browser-safe (Phase 3B, spec docs/superpowers/specs/2026-12-15-phase-3b-proposals-design.md): the price
 * views, the shape of a proposal as the homeowner sees it, and the totals for their picks. The proposal page and the
 * PDF both read a ProposalView, so they show the same content.
 *
 * `shapeProposalView` checks the JSON `proposal_for_homeowner` returns by hand (no Zod here, so the page bundle stays
 * small) and refuses any cost, markup, margin or overhead field at any depth: a homeowner never receives them.
 */
import { UNITS, type Unit } from "~/lib/estimate-math";
import type { VersionDetail } from "~/lib/estimates";

export const PRICE_VIEWS = ["option_totals", "line_items"] as const;
export type PriceView = (typeof PRICE_VIEWS)[number];
export const PRICE_VIEW_LABELS: Record<PriceView, string> = {
  option_totals: "One price per option",
  line_items: "Every line with its price",
};

export const PROPOSAL_STATUSES = ["open", "accepted", "declined", "replaced", "withdrawn"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export type ProposalInclude = { description: string; allowanceCents: number | null };
export type ProposalLine = {
  description: string;
  qtyMilli: number;
  unit: Unit;
  kind: "item" | "allowance" | "credit";
  priceCents: number;
  specialOrder: boolean;
};
export type ProposalOption = {
  id: string;
  name: string;
  priceCents: number;
  includes: ProposalInclude[];
  /** Only in the every-line view. */
  lines?: ProposalLine[];
};
export type ProposalSection = {
  id: string;
  name: string;
  /** One option: fixed scope, nothing to choose. */
  fixed: boolean;
  recommendedOptionId: string;
  options: ProposalOption[];
};
export type ProposalAcceptance = {
  kind: "homeowner" | "in_person";
  picks: Record<string, string>;
  totalCents: number;
  typedName: string | null;
  acceptedAt: string;
};
export type ProposalView = {
  id: string;
  status: ProposalStatus;
  expired: boolean;
  title: string;
  customerName: string;
  address: string | null;
  versionNumber: number;
  priceView: PriceView;
  sections: ProposalSection[];
  exclusions: string | null;
  paymentSchedule: string | null;
  timing: string | null;
  warrantyTerms: string | null;
  paymentTerms: string | null;
  identifiers: { label: string; value: string }[];
  sentAt: string;
  expiresOn: string;
  recommendedTotalCents: number;
  lowTotalCents: number;
  highTotalCents: number;
  newerProposalId: string | null;
  /** The stored PDF (null while a proposal is being prepared). */
  pdfFileId: string | null;
  acceptance: ProposalAcceptance | null;
};

export class ProposalShapeError extends Error {
  constructor(message: string) {
    super(`Proposal data is not in the expected shape: ${message}`);
    this.name = "ProposalShapeError";
  }
}

/** Keys that must never reach a homeowner, at any depth. */
const FORBIDDEN_KEYS = /cost|markup|margin|overhead/i;

export function refuseCostKeys(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((v, i) => {
      refuseCostKeys(v, `${path}[${String(i)}]`);
    });
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, v] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.test(key)) throw new ProposalShapeError(`${path}.${key} is not allowed`);
      refuseCostKeys(v, `${path}.${key}`);
    }
  }
}

type Obj = Record<string, unknown>;

function obj(v: unknown, path: string): Obj {
  if (v === null || typeof v !== "object" || Array.isArray(v)) throw new ProposalShapeError(`${path} must be an object`);
  return v as Obj;
}
function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) throw new ProposalShapeError(`${path} must be a list`);
  return v;
}
function str(o: Obj, key: string, path: string): string {
  const v = o[key];
  if (typeof v !== "string") throw new ProposalShapeError(`${path}.${key} must be text`);
  return v;
}
function strOrNull(o: Obj, key: string, path: string): string | null {
  const v = o[key];
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") throw new ProposalShapeError(`${path}.${key} must be text or null`);
  return v;
}
function int(o: Obj, key: string, path: string): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isSafeInteger(v)) throw new ProposalShapeError(`${path}.${key} must be a whole number`);
  return v;
}
function intOrNull(o: Obj, key: string, path: string): number | null {
  const v = o[key];
  if (v === null || v === undefined) return null;
  return int(o, key, path);
}
function oneOf<T extends string>(o: Obj, key: string, allowed: readonly T[], path: string): T {
  const v = o[key];
  if (typeof v !== "string" || !(allowed as readonly string[]).includes(v)) {
    throw new ProposalShapeError(`${path}.${key} must be one of ${allowed.join(", ")}`);
  }
  return v as T;
}
function bool(o: Obj, key: string, path: string): boolean {
  const v = o[key];
  if (typeof v !== "boolean") throw new ProposalShapeError(`${path}.${key} must be true or false`);
  return v;
}
function picksOf(v: unknown, path: string): Record<string, string> {
  const o = obj(v, path);
  const picks: Record<string, string> = {};
  for (const [section, option] of Object.entries(o)) {
    if (typeof option !== "string") throw new ProposalShapeError(`${path}.${section} must be text`);
    picks[section] = option;
  }
  return picks;
}

const LINE_KINDS = ["item", "allowance", "credit"] as const;

function shapeLine(v: unknown, path: string): ProposalLine {
  const o = obj(v, path);
  return {
    description: str(o, "description", path),
    qtyMilli: int(o, "qty_milli", path),
    unit: oneOf(o, "unit", UNITS, path),
    kind: oneOf(o, "kind", LINE_KINDS, path),
    priceCents: int(o, "price_cents", path),
    specialOrder: bool(o, "special_order", path),
  };
}

function shapeOption(v: unknown, priceView: PriceView, path: string): ProposalOption {
  const o = obj(v, path);
  const includes = arr(o.includes, `${path}.includes`).map((inc, i) => {
    const io = obj(inc, `${path}.includes[${String(i)}]`);
    return { description: str(io, "description", path), allowanceCents: intOrNull(io, "allowance_cents", path) };
  });
  const option: ProposalOption = { id: str(o, "id", path), name: str(o, "name", path), priceCents: int(o, "price_cents", path), includes };
  if (priceView === "line_items") {
    option.lines = arr(o.lines, `${path}.lines`).map((l, i) => shapeLine(l, `${path}.lines[${String(i)}]`));
  }
  return option;
}

export function shapeSection(v: unknown, priceView: PriceView, path: string): ProposalSection {
  const o = obj(v, path);
  const options = arr(o.options, `${path}.options`).map((opt, i) => shapeOption(opt, priceView, `${path}.options[${String(i)}]`));
  if (options.length === 0) throw new ProposalShapeError(`${path}.options must not be empty`);
  const recommendedOptionId = str(o, "recommended_option_id", path);
  if (!options.some((opt) => opt.id === recommendedOptionId)) {
    throw new ProposalShapeError(`${path}.recommended_option_id must be one of its options`);
  }
  return { id: str(o, "id", path), name: str(o, "name", path), fixed: options.length === 1, recommendedOptionId, options };
}

function shapeAcceptance(v: unknown): ProposalAcceptance | null {
  if (v === null || v === undefined) return null;
  const o = obj(v, "acceptance");
  return {
    kind: oneOf(o, "kind", ["homeowner", "in_person"] as const, "acceptance"),
    picks: picksOf(o.picks, "acceptance.picks"),
    totalCents: int(o, "total_cents", "acceptance"),
    typedName: strOrNull(o, "typed_name", "acceptance"),
    acceptedAt: str(o, "accepted_at", "acceptance"),
  };
}

/** The field checks, shared with contract shaping (app/lib/contracts.ts) so both documents refuse the same things. */
export const shapeParts = { obj, arr, str, strOrNull, int, oneOf, bool };

/** Checks and converts what `proposal_for_homeowner` returns; throws ProposalShapeError on anything else. */
export function shapeProposalView(raw: unknown): ProposalView {
  refuseCostKeys(raw, "proposal");
  const o = obj(raw, "proposal");
  const p = "proposal";
  const priceView = oneOf(o, "price_view", PRICE_VIEWS, p);
  return {
    id: str(o, "id", p),
    status: oneOf(o, "status", PROPOSAL_STATUSES, p),
    expired: bool(o, "expired", p),
    title: str(o, "title", p),
    customerName: str(o, "customer_name", p),
    address: strOrNull(o, "address", p),
    versionNumber: int(o, "version_number", p),
    priceView,
    sections: arr(o.sections, "proposal.sections").map((s, i) => shapeSection(s, priceView, `proposal.sections[${String(i)}]`)),
    exclusions: strOrNull(o, "exclusions", p),
    paymentSchedule: strOrNull(o, "payment_schedule", p),
    timing: strOrNull(o, "timing", p),
    warrantyTerms: strOrNull(o, "warranty_terms", p),
    paymentTerms: strOrNull(o, "payment_terms", p),
    identifiers: arr(o.identifiers, "proposal.identifiers").map((v, i) => {
      const io = obj(v, `proposal.identifiers[${String(i)}]`);
      return { label: str(io, "label", p), value: str(io, "value", p) };
    }),
    sentAt: str(o, "sent_at", p),
    expiresOn: str(o, "expires_on", p),
    recommendedTotalCents: int(o, "recommended_total_cents", p),
    lowTotalCents: int(o, "low_total_cents", p),
    highTotalCents: int(o, "high_total_cents", p),
    newerProposalId: strOrNull(o, "newer_proposal_id", p),
    pdfFileId: strOrNull(o, "pdf_file_id", p),
    acceptance: shapeAcceptance(o.acceptance),
  };
}

/** Each choice section's recommended option; fixed sections need no pick. */
export function defaultPicks(view: ProposalView): Record<string, string> {
  const picks: Record<string, string> = {};
  for (const s of view.sections) if (!s.fixed) picks[s.id] = s.recommendedOptionId;
  return picks;
}

/** The total for these picks, or null while a choice section has no valid pick. */
export function pickedTotalCents(view: ProposalView, picks: Record<string, string>): number | null {
  let total = 0;
  for (const s of view.sections) {
    const optionId = s.fixed ? s.options[0]?.id : picks[s.id];
    const option = s.options.find((o) => o.id === optionId);
    if (option === undefined) return null;
    total += option.priceCents;
  }
  return total;
}

/** The lead panel's Proposal card (proposal_card, 0038): owner and office only. */
export type ProposalCard = {
  id: string;
  status: ProposalStatus;
  expired: boolean;
  versionNumber: number;
  priceView: PriceView;
  recipientEmail: string;
  sentAt: string;
  firstOpenedAt: string | null;
  expiresOn: string;
  revivedAt: string | null;
  emailHeld: boolean;
  emailQueuedAt: string | null;
  linkKey: string;
  pdfFileId: string | null;
  acceptance: (Omit<ProposalAcceptance, "picks"> & { picks: Record<string, string>; acceptedByName: string | null }) | null;
  events: { kind: "opened" | "declined" | "question" | "stale_attempt"; body: string | null; createdAt: string }[];
};

/** A homeowner's own proposal in their list (my_proposals, 0038). */
export type MyProposal = { id: string; title: string; versionNumber: number; status: ProposalStatus; expired: boolean; expiresOn: string; sentAt: string };

/** Why a homeowner action was refused, and what the page says. */
export const REFUSAL_MESSAGES = {
  replaced: "A newer proposal was sent. This one can't be changed now.",
  withdrawn: "This proposal was withdrawn.",
  declined: "You declined this proposal.",
  accepted: "You already accepted this proposal.",
  expired: "This proposal has expired. Ask us to renew it.",
} as const;
export type RefusalReason = keyof typeof REFUSAL_MESSAGES;

/** The proposal's address on this installation. */
export function proposalPath(linkKey: string): string {
  return `/proposal/${linkKey}`;
}

// ───────────────────────── Office (Task 8) ─────────────────────────

/** The Proposal card's status pill: an open proposal reads Sent, Opened or Expired. */
export function proposalStatusLabel(p: { status: ProposalStatus; expired: boolean; firstOpenedAt: string | null }): string {
  switch (p.status) {
    case "open":
      return p.expired ? "Expired" : p.firstOpenedAt === null ? "Sent" : "Opened";
    case "accepted":
      return "Accepted";
    case "declined":
      return "Declined";
    case "replaced":
      return "Replaced";
    case "withdrawn":
      return "Withdrawn";
  }
}

/** "Cabinets · Better · Countertops · Best": each choice section with its pick; fixed sections and stray picks are left out. */
export function picksText(sections: ProposalSection[], picks: Record<string, string>): string {
  const parts: string[] = [];
  for (const s of sections) {
    if (s.fixed) continue;
    const option = s.options.find((o) => o.id === picks[s.id]);
    if (option !== undefined) parts.push(`${s.name} · ${option.name}`);
  }
  return parts.join(" · ");
}

/**
 * What the homeowner would see for a saved version, for Preview on Send (before any proposal exists): the same
 * sections, options, includes and lines proposal_view_json builds, with ids made from positions. Prices only: the
 * version's cost and markup are not carried. Terms and license numbers are added at send time and are not shown here.
 */
export function previewFromVersion(version: VersionDetail, who: { customerName: string; address: string | null }): ProposalView {
  const sections: ProposalSection[] = version.sections.map((section, si) => {
    const options: ProposalOption[] = section.options.map((option, oi) => ({
      id: `s${String(si)}-o${String(oi)}`,
      name: option.name,
      priceCents: option.priceCents,
      includes: option.lines.map((l) => ({ description: l.description, allowanceCents: l.kind === "allowance" ? l.linePriceCents : null })),
      lines: option.lines.map((l) => ({
        description: l.description,
        qtyMilli: l.qtyMilli,
        unit: l.unit,
        kind: l.kind,
        priceCents: l.linePriceCents,
        specialOrder: l.specialOrder,
      })),
    }));
    const recommended = options[section.recommendedOptionIndex] ?? options[0];
    return { id: `s${String(si)}`, name: section.name, fixed: options.length === 1, recommendedOptionId: recommended?.id ?? "", options };
  });
  return {
    id: "preview",
    status: "open",
    expired: false,
    title: version.title,
    customerName: who.customerName,
    address: who.address,
    versionNumber: version.number,
    priceView: "option_totals",
    sections,
    exclusions: version.exclusions,
    paymentSchedule: null,
    timing: null,
    warrantyTerms: null,
    paymentTerms: null,
    identifiers: [],
    sentAt: version.savedAt,
    expiresOn: version.savedAt.slice(0, 10),
    recommendedTotalCents: version.priceCents,
    lowTotalCents: version.lowPriceCents,
    highTotalCents: version.highPriceCents,
    newerProposalId: null,
    pdfFileId: null,
    acceptance: null,
  };
}

/** The Send form's expiry date: the company's today plus the setting's days (YYYY-MM-DD, calendar arithmetic). */
export function defaultExpiryOn(today: string, days: number): string {
  const [y, m, d] = today.split("-").map(Number);
  const at = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days));
  return at.toISOString().slice(0, 10);
}
