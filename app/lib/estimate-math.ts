/**
 * Estimate line math. Money is integer cents, rates are basis points and quantities are
 * integer thousandths (`qty_milli`). Everything is computed in BigInt and rounded half up,
 * so results match the Postgres functions to the cent.
 *
 * Inputs are checked against LIMITS and a RangeError is thrown for a non-integer, negative or
 * too large value, and for more than the allowed lines, sections or options. Results are exact:
 * a line price is at most 1e10 cents and a draft has at most 2,000 lines, so every total stays
 * below 2^53.
 */

export const UNITS = [
  "each",
  "hour",
  "day",
  "sq_ft",
  "linear_ft",
  "sq_yd",
  "square",
  "cu_yd",
  "sheet",
  "bundle",
  "gallon",
  "lump_sum",
] as const;
export type Unit = (typeof UNITS)[number];

export const UNIT_LABELS: Record<Unit, string> = {
  each: "each",
  hour: "hour",
  day: "day",
  sq_ft: "sq ft",
  linear_ft: "linear ft",
  sq_yd: "sq yd",
  square: "square",
  cu_yd: "cu yd",
  sheet: "sheet",
  bundle: "bundle",
  gallon: "gallon",
  lump_sum: "lump sum",
};

export const ITEM_KINDS = [
  "material",
  "labor",
  "subcontract",
  "equipment",
  "permit_fee",
] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const LINE_KINDS = ["item", "allowance", "credit"] as const;
export type LineKind = (typeof LINE_KINDS)[number];

/** Bounds shared by Postgres checks and Zod. */
export const LIMITS = {
  qtyMilliMax: 1_000_000_000,
  unitCostCentsMax: 100_000_000,
  markupBpsMax: 50_000,
  linePriceCentsMax: 10_000_000_000,
  linesPerDraftMax: 2_000,
  optionsPerSectionMax: 3,
  sectionsMax: 100,
  nameMin: 1,
  nameMax: 120,
  descriptionMax: 500,
  notesMax: 4_000,
} as const;

export type EstimateLine = {
  kind: LineKind;
  qtyMilli: number;
  unitCostCents: number;
  markupBps: number;
};

export type EstimateSection = {
  recommendedOptionIndex: number;
  options: { lines: readonly EstimateLine[] }[];
};

export type EstimateTotals = {
  costCents: number;
  priceCents: number;
  lowPriceCents: number;
  highPriceCents: number;
  marginBps: number | null;
  marginAfterOverheadBps: number | null;
};

/** Round half up for n >= 0 and d > 0. */
function roundHalfUp(n: bigint, d: bigint): bigint {
  return (2n * n + d) / (2n * d);
}

/** Round half away from zero for any n and d > 0. */
function roundHalfAwayFromZero(n: bigint, d: bigint): bigint {
  return n >= 0n ? roundHalfUp(n, d) : -roundHalfUp(-n, d);
}

function requireBounded(name: string, value: number, max: number): void {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new RangeError(
      `${name} must be a whole number from 0 to ${String(max)}`,
    );
  }
}

function costBig(qtyMilli: number, unitCostCents: number): bigint {
  requireBounded("qtyMilli", qtyMilli, LIMITS.qtyMilliMax);
  requireBounded("unitCostCents", unitCostCents, LIMITS.unitCostCentsMax);
  return roundHalfUp(BigInt(qtyMilli) * BigInt(unitCostCents), 1000n);
}

/** Cost and price of one line, each computed once. A credit costs nothing. */
function lineBig(line: EstimateLine): { cost: bigint; price: bigint } {
  requireBounded("markupBps", line.markupBps, LIMITS.markupBpsMax);
  if (line.kind === "credit") {
    requireBounded("qtyMilli", line.qtyMilli, LIMITS.qtyMilliMax);
    requireBounded(
      "unitCostCents",
      line.unitCostCents,
      LIMITS.unitCostCentsMax,
    );
    return { cost: 0n, price: -BigInt(line.unitCostCents) };
  }
  const cost = costBig(line.qtyMilli, line.unitCostCents);
  const price = roundHalfUp(cost * BigInt(10000 + line.markupBps), 10000n);
  if (price > BigInt(LIMITS.linePriceCentsMax)) {
    throw new RangeError(
      `line price must not exceed ${String(LIMITS.linePriceCentsMax)} cents`,
    );
  }
  return { cost, price };
}

function optionBig(lines: readonly EstimateLine[]): {
  cost: bigint;
  price: bigint;
} {
  let cost = 0n;
  let price = 0n;
  for (const line of lines) {
    const l = lineBig(line);
    cost += l.cost;
    price += l.price;
  }
  return { cost, price };
}

/** Cost of one line: quantity x unit cost, rounded half up to the cent. */
export function lineCostCents(qtyMilli: number, unitCostCents: number): number {
  return Number(costBig(qtyMilli, unitCostCents));
}

/** Price of one line. A credit is the negative of its amount. */
export function linePriceCents(line: EstimateLine): number {
  return Number(lineBig(line).price);
}

/** Cost and price of an option. A credit line adds no cost. */
export function optionTotals(lines: readonly EstimateLine[]): {
  costCents: number;
  priceCents: number;
} {
  const { cost, price } = optionBig(lines);
  return { costCents: Number(cost), priceCents: Number(price) };
}

/** False when an option's price is below zero (a credit larger than the option). */
export function optionPriceIsValid(lines: readonly EstimateLine[]): boolean {
  return optionBig(lines).price >= 0n;
}

/**
 * Totals across sections. Cost and price follow each section's recommended option; low and
 * high take each section's cheapest and dearest option. Margin is a percentage of price in
 * basis points (null at price 0) and may be negative; overhead is a percentage of price.
 */
export function estimateTotals(
  sections: readonly EstimateSection[],
  overheadBps: number | null,
): EstimateTotals {
  if (sections.length > LIMITS.sectionsMax) {
    throw new RangeError(
      `an estimate has at most ${String(LIMITS.sectionsMax)} sections`,
    );
  }
  let lineCount = 0;
  for (const section of sections) {
    if (section.options.length > LIMITS.optionsPerSectionMax) {
      throw new RangeError(
        `a section has at most ${String(LIMITS.optionsPerSectionMax)} options`,
      );
    }
    for (const option of section.options) lineCount += option.lines.length;
  }
  if (lineCount > LIMITS.linesPerDraftMax) {
    throw new RangeError(
      `an estimate has at most ${String(LIMITS.linesPerDraftMax)} lines`,
    );
  }
  let cost = 0n;
  let price = 0n;
  let low = 0n;
  let high = 0n;
  for (const section of sections) {
    if (
      !Number.isInteger(section.recommendedOptionIndex) ||
      section.recommendedOptionIndex < 0 ||
      section.recommendedOptionIndex >= section.options.length
    ) {
      throw new RangeError(
        "recommendedOptionIndex is outside the section's options",
      );
    }
    const totals = section.options.map((o) => optionBig(o.lines));
    const recommended = totals[section.recommendedOptionIndex];
    if (!recommended)
      throw new RangeError(
        "recommendedOptionIndex is outside the section's options",
      );
    cost += recommended.cost;
    price += recommended.price;
    const prices = totals.map((t) => t.price);
    low += prices.reduce((a, b) => (b < a ? b : a));
    high += prices.reduce((a, b) => (b > a ? b : a));
  }
  const marginBps =
    price > 0n
      ? Number(roundHalfAwayFromZero((price - cost) * 10000n, price))
      : null;
  const marginAfterOverheadBps =
    marginBps !== null && overheadBps !== null ? marginBps - overheadBps : null;
  return {
    costCents: Number(cost),
    priceCents: Number(price),
    lowPriceCents: Number(low),
    highPriceCents: Number(high),
    marginBps,
    marginAfterOverheadBps,
  };
}
