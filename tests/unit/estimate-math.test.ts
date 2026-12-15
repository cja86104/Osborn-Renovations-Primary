import { describe, expect, it } from "vitest";
import {
  ITEM_KINDS,
  LIMITS,
  LINE_KINDS,
  UNIT_LABELS,
  UNITS,
  estimateTotals,
  lineCostCents,
  linePriceCents,
  optionPriceIsValid,
  optionTotals,
  type EstimateLine,
} from "~/lib/estimate-math";

const credit = (amountCents: number): EstimateLine => ({
  kind: "credit",
  qtyMilli: 1000,
  unitCostCents: amountCents,
  markupBps: 0,
});

const single = (lines: EstimateLine[]) => [
  { recommendedOptionIndex: 0, options: [{ lines }] },
];

const item = (
  qtyMilli: number,
  unitCostCents: number,
  markupBps = 0,
): EstimateLine => ({
  kind: "item",
  qtyMilli,
  unitCostCents,
  markupBps,
});

describe("lineCostCents", () => {
  it("rounds half up", () => {
    expect(lineCostCents(12500, 389)).toBe(4863);
  });
  it("is zero at zero cost", () => {
    expect(lineCostCents(1000, 0)).toBe(0);
  });
  it("handles the maximum bounds without precision loss", () => {
    expect(lineCostCents(LIMITS.qtyMilliMax, LIMITS.unitCostCentsMax)).toBe(
      100_000_000_000_000,
    );
  });
});

describe("linePriceCents", () => {
  it("applies markup to the rounded cost", () => {
    expect(linePriceCents(item(30000, 21500, 2500))).toBe(806250);
  });
  it("rounds half up after markup", () => {
    // cost 1 cent, 50% markup = 1.5 -> 2
    expect(linePriceCents(item(1000, 1, 5000))).toBe(2);
  });
  it("prices a credit as the negative amount", () => {
    expect(
      linePriceCents({
        kind: "credit",
        qtyMilli: 1000,
        unitCostCents: 50000,
        markupBps: 0,
      }),
    ).toBe(-50000);
  });
  it("prices an allowance like an item", () => {
    expect(
      linePriceCents({
        kind: "allowance",
        qtyMilli: 1000,
        unitCostCents: 100000,
        markupBps: 1000,
      }),
    ).toBe(110000);
  });
  it("prices a line exactly at the price limit", () => {
    expect(linePriceCents(item(100_000, LIMITS.unitCostCentsMax))).toBe(
      LIMITS.linePriceCentsMax,
    );
    expect(linePriceCents(item(100_000, 50_000_000, 10000))).toBe(
      LIMITS.linePriceCentsMax,
    );
  });
  it("refuses a line price above the limit", () => {
    expect(() =>
      linePriceCents(item(100_001, LIMITS.unitCostCentsMax)),
    ).toThrow(RangeError);
    expect(() =>
      linePriceCents(
        item(LIMITS.qtyMilliMax, LIMITS.unitCostCentsMax, LIMITS.markupBpsMax),
      ),
    ).toThrow(RangeError);
  });
});

describe("input guards", () => {
  it.each([
    ["fractional qty", () => lineCostCents(1.5, 100)],
    ["negative qty", () => lineCostCents(-1, 100)],
    ["qty over limit", () => lineCostCents(LIMITS.qtyMilliMax + 1, 100)],
    ["fractional cost", () => lineCostCents(1000, 0.5)],
    ["negative cost", () => lineCostCents(1000, -1)],
    ["cost over limit", () => lineCostCents(1000, LIMITS.unitCostCentsMax + 1)],
    ["NaN qty", () => lineCostCents(Number.NaN, 100)],
    ["fractional markup", () => linePriceCents(item(1000, 100, 0.5))],
    ["negative markup", () => linePriceCents(item(1000, 100, -1))],
    [
      "markup over limit",
      () => linePriceCents(item(1000, 100, LIMITS.markupBpsMax + 1)),
    ],
    ["credit with negative amount", () => linePriceCents(credit(-5))],
    [
      "credit with amount over limit",
      () => linePriceCents(credit(LIMITS.unitCostCentsMax + 1)),
    ],
    [
      "credit with invalid qty",
      () => linePriceCents({ ...credit(5), qtyMilli: -1 }),
    ],
    [
      "credit with fractional qty",
      () => linePriceCents({ ...credit(5), qtyMilli: 0.5 }),
    ],
    ["NaN cost", () => lineCostCents(1000, Number.NaN)],
    ["Infinity cost", () => lineCostCents(1000, Number.POSITIVE_INFINITY)],
    ["NaN markup", () => linePriceCents(item(1000, 100, Number.NaN))],
    [
      "Infinity markup",
      () => linePriceCents(item(1000, 100, Number.POSITIVE_INFINITY)),
    ],
    [
      "option with a line over the price limit",
      () => optionTotals([item(100_001, LIMITS.unitCostCentsMax)]),
    ],
    [
      "optionPriceIsValid with a bad line",
      () => optionPriceIsValid([item(-1, 100)]),
    ],
    [
      "estimate with a line over the price limit",
      () =>
        estimateTotals(single([item(100_001, LIMITS.unitCostCentsMax)]), null),
    ],
    [
      "estimate with 101 sections",
      () =>
        estimateTotals(
          Array.from({ length: 101 }, () => ({
            recommendedOptionIndex: 0,
            options: [{ lines: [] }],
          })),
          null,
        ),
    ],
    [
      "section with 4 options",
      () =>
        estimateTotals(
          [
            {
              recommendedOptionIndex: 0,
              options: [
                { lines: [] },
                { lines: [] },
                { lines: [] },
                { lines: [] },
              ],
            },
          ],
          null,
        ),
    ],
    [
      "estimate with 2,001 lines",
      () =>
        estimateTotals(
          single(Array.from({ length: 2001 }, () => item(1000, 1))),
          null,
        ),
    ],
    ["option with a bad line", () => optionTotals([item(-1, 100)])],
  ])("throws RangeError for %s", (_name, run) => {
    expect(run).toThrow(RangeError);
  });
});

describe("estimate count limits", () => {
  it("accepts exactly the limits", () => {
    const sections = Array.from({ length: 100 }, () => ({
      recommendedOptionIndex: 0,
      options: [{ lines: [] }, { lines: [] }, { lines: [] }],
    }));
    expect(estimateTotals(sections, null).priceCents).toBe(0);
    expect(
      estimateTotals(
        single(Array.from({ length: 2000 }, () => item(1000, 1))),
        null,
      ).priceCents,
    ).toBe(2000);
  });
});

describe("optionPriceIsValid", () => {
  it("is true at zero and above", () => {
    expect(optionPriceIsValid([])).toBe(true);
    expect(optionPriceIsValid([item(1000, 100), credit(100)])).toBe(true);
  });
  it("is false when a credit exceeds the option's price", () => {
    expect(optionPriceIsValid([item(1000, 100), credit(101)])).toBe(false);
  });
});

describe("optionTotals", () => {
  it("reports a negative price instead of throwing", () => {
    expect(optionTotals([item(1000, 100), credit(300)])).toEqual({
      costCents: 100,
      priceCents: -200,
    });
  });
  it("sums cost and price; a credit costs nothing", () => {
    const totals = optionTotals([
      item(1000, 10000, 2000),
      { kind: "credit", qtyMilli: 1000, unitCostCents: 3000, markupBps: 0 },
    ]);
    expect(totals).toEqual({ costCents: 10000, priceCents: 9000 });
  });
  it("is zero for no lines", () => {
    expect(optionTotals([])).toEqual({ costCents: 0, priceCents: 0 });
  });
});

describe("estimateTotals", () => {
  const sections = [
    {
      recommendedOptionIndex: 1,
      options: [
        { lines: [item(1000, 1000)] },
        { lines: [item(1000, 2000)] },
        { lines: [item(1000, 3000)] },
      ],
    },
    { recommendedOptionIndex: 0, options: [{ lines: [item(1000, 500)] }] },
  ];
  it("uses recommended options for price and low/high from cheapest/dearest", () => {
    const t = estimateTotals(sections, null);
    expect(t.priceCents).toBe(2500);
    expect(t.costCents).toBe(2500);
    expect(t.lowPriceCents).toBe(1500);
    expect(t.highPriceCents).toBe(3500);
    expect(t.marginBps).toBe(0);
    expect(t.marginAfterOverheadBps).toBeNull();
  });
  it("margin is null when price is 0", () => {
    const t = estimateTotals(
      [{ recommendedOptionIndex: 0, options: [{ lines: [] }] }],
      1000,
    );
    expect(t.marginBps).toBeNull();
    expect(t.marginAfterOverheadBps).toBeNull();
  });
  it("computes margin and margin after overhead", () => {
    const t = estimateTotals(
      [
        {
          recommendedOptionIndex: 0,
          options: [{ lines: [item(1000, 7500, 3333)] }],
        },
      ],
      1000,
    );
    // cost 7500, price 7500*13333/10000 = 9999.75 -> 10000; margin 2500/10000
    expect(t.priceCents).toBe(10000);
    expect(t.marginBps).toBe(2500);
    expect(t.marginAfterOverheadBps).toBe(1500);
  });
  it("rounds margin half up", () => {
    // cost 7, price 32: 25 * 10000 / 32 = 7812.5
    const t = estimateTotals(
      single([item(1000, 5, 50000), item(1000, 2)]),
      null,
    );
    expect(t.costCents).toBe(7);
    expect(t.priceCents).toBe(32);
    expect(t.marginBps).toBe(7813);
  });
  it("rounds a margin that is not a half normally", () => {
    // cost 1, price 3: 2 * 10000 / 3 = 6666.67
    const t = estimateTotals(single([item(1000, 1, 20000)]), null);
    expect(t.priceCents).toBe(3);
    expect(t.marginBps).toBe(6667);
  });
  it("gives a negative margin when cost is above price", () => {
    const t = estimateTotals(single([item(1000, 3), credit(2)]), null);
    expect(t.priceCents).toBe(1);
    expect(t.marginBps).toBe(-20000);
  });
  it("rounds a negative margin below the half toward the nearer whole", () => {
    // cost 4, price 3: -10000 / 3 = -3333.33
    expect(
      estimateTotals(single([item(1000, 4), credit(1)]), null).marginBps,
    ).toBe(-3333);
  });
  it("rounds a negative half margin away from zero", () => {
    // cost 33, price 32: -10000 / 32 = -312.5
    const t = estimateTotals(single([item(1000, 33), credit(1)]), null);
    expect(t.priceCents).toBe(32);
    expect(t.marginBps).toBe(-313);
  });
  it("is all zeros with no sections", () => {
    expect(estimateTotals([], 500)).toEqual({
      costCents: 0,
      priceCents: 0,
      lowPriceCents: 0,
      highPriceCents: 0,
      marginBps: null,
      marginAfterOverheadBps: null,
    });
  });
  it("keeps a negative section price in the totals", () => {
    const t = estimateTotals(single([credit(100)]), null);
    expect(t.priceCents).toBe(-100);
    expect(t.marginBps).toBeNull();
  });
  it.each([2, -1, 0.5, Number.NaN])("rejects recommended index %s", (index) => {
    expect(() =>
      estimateTotals(
        [{ recommendedOptionIndex: index, options: [{ lines: [] }] }],
        null,
      ),
    ).toThrow(RangeError);
  });
});

describe("constants", () => {
  it("lists units with labels", () => {
    expect(UNITS).toHaveLength(12);
    for (const u of UNITS) expect(UNIT_LABELS[u]).toBeTruthy();
    expect(UNIT_LABELS.sq_ft).toBe("sq ft");
    expect(UNIT_LABELS.lump_sum).toBe("lump sum");
  });
  it("lists kinds", () => {
    expect(ITEM_KINDS).toEqual([
      "material",
      "labor",
      "subcontract",
      "equipment",
      "permit_fee",
    ]);
    expect(LINE_KINDS).toEqual(["item", "allowance", "credit"]);
  });
  it("holds the global bounds", () => {
    expect(LIMITS).toMatchObject({
      qtyMilliMax: 1_000_000_000,
      unitCostCentsMax: 100_000_000,
      markupBpsMax: 50_000,
      linePriceCentsMax: 10_000_000_000,
      linesPerDraftMax: 2000,
      optionsPerSectionMax: 3,
      sectionsMax: 100,
      nameMax: 120,
      descriptionMax: 500,
      notesMax: 4000,
    });
  });
});
