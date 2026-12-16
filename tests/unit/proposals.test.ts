import { describe, expect, it } from "vitest";
import {
  defaultPicks,
  PRICE_VIEW_LABELS,
  pickedTotalCents,
  ProposalShapeError,
  shapeProposalView,
  type PriceView,
} from "~/lib/proposals";

/** The locked mockup's proposal (docs/design/2026-12-15-phase-3b-mockups), as proposal_for_homeowner returns it. */
function raw(priceView: PriceView): Record<string, unknown> {
  const lines = (rows: [string, number, string, string, number][]) =>
    priceView === "line_items"
      ? rows.map(([description, qty_milli, unit, kind, price_cents]) => ({
          description,
          qty_milli,
          unit,
          kind,
          price_cents,
          special_order: false,
        }))
      : null;
  return {
    id: "p1",
    status: "open",
    expired: false,
    title: "Kitchen remodel",
    customer_name: "Dana Miller",
    address: "418 Walnut St, Carlisle",
    version_number: 2,
    price_view: priceView,
    exclusions: "Appliances, plumbing fixtures.",
    notes: null,
    payment_schedule: "1/3 deposit at signing, 1/3 when cabinets are installed, 1/3 at completion.",
    timing: "Start mid-February · about 4 weeks",
    warranty_terms: "One year on workmanship.",
    payment_terms: "Due on receipt.",
    identifiers: [{ label: "PA HIC", value: "PA000000" }],
    sent_at: "2026-12-16T15:00:00Z",
    expires_on: "2027-01-15",
    recommended_total_cents: 2048000,
    low_total_cents: 1545000,
    high_total_cents: 2755000,
    newer_proposal_id: null,
    acceptance: null,
    sections: [
      {
        id: "cab",
        name: "Cabinets",
        recommended_option_id: "cab-better",
        options: [
          { id: "cab-good", name: "Good", price_cents: 840000, includes: [{ description: "Painted shaker cabinets", allowance_cents: null }], lines: lines([["Painted shaker cabinets", 32000, "linear_ft", "item", 840000]]) },
          {
            id: "cab-better",
            name: "Better",
            price_cents: 1195000,
            includes: [
              { description: "Shaker cabinets, maple", allowance_cents: null },
              { description: "Hardware allowance", allowance_cents: 29000 },
            ],
            lines: lines([
              ["Shaker cabinets, maple", 32000, "linear_ft", "item", 980000],
              ["Cabinet install", 24000, "hour", "item", 186000],
              ["Hardware allowance", 1000, "lump_sum", "allowance", 29000],
            ]),
          },
          { id: "cab-best", name: "Best", price_cents: 1680000, includes: [{ description: "Custom inset cabinets", allowance_cents: null }], lines: lines([["Custom inset cabinets", 32000, "linear_ft", "item", 1680000]]) },
        ],
      },
      {
        id: "ctr",
        name: "Countertops",
        recommended_option_id: "ctr-better",
        options: [
          { id: "ctr-good", name: "Good", price_cents: 320000, includes: [{ description: "Laminate", allowance_cents: null }], lines: lines([["Laminate", 52000, "sq_ft", "item", 320000]]) },
          { id: "ctr-better", name: "Better", price_cents: 468000, includes: [{ description: "Quartz", allowance_cents: null }], lines: lines([["Quartz", 52000, "sq_ft", "item", 468000]]) },
          { id: "ctr-best", name: "Best", price_cents: 690000, includes: [{ description: "Granite", allowance_cents: null }], lines: lines([["Granite", 52000, "sq_ft", "item", 690000]]) },
        ],
      },
      {
        id: "demo",
        name: "Demolition & haul-away",
        recommended_option_id: "demo-std",
        options: [
          {
            id: "demo-std",
            name: "Standard",
            price_cents: 145000,
            includes: [{ description: "Demolition and haul-away", allowance_cents: null }],
            lines: lines([
              ["Demolition and haul-away", 1000, "lump_sum", "item", 165000],
              ["Keep existing range hood", 1000, "lump_sum", "credit", -20000],
            ]),
          },
        ],
      },
      {
        id: "tile",
        name: "Backsplash tile",
        recommended_option_id: "tile-std",
        options: [
          { id: "tile-std", name: "Standard", price_cents: 240000, includes: [{ description: "Backsplash tile allowance", allowance_cents: 240000 }], lines: lines([["Backsplash tile allowance", 1000, "lump_sum", "allowance", 240000]]) },
        ],
      },
    ],
  };
}

describe("proposal shaping", () => {
  it("labels both price views", () => {
    expect(PRICE_VIEW_LABELS).toEqual({ option_totals: "One price per option", line_items: "Every line with its price" });
  });

  it("totals the recommended picks", () => {
    const view = shapeProposalView(raw("option_totals"));
    expect(pickedTotalCents(view, defaultPicks(view))).toBe(2048000);
  });

  it("totals Best and Best", () => {
    const view = shapeProposalView(raw("option_totals"));
    expect(pickedTotalCents(view, { cab: "cab-best", ctr: "ctr-best" })).toBe(2755000);
  });

  it("has no total while a choice section has no pick", () => {
    const view = shapeProposalView(raw("option_totals"));
    expect(pickedTotalCents(view, { cab: "cab-best" })).toBeNull();
  });

  it("has no total for an option from another section", () => {
    const view = shapeProposalView(raw("option_totals"));
    expect(pickedTotalCents(view, { cab: "ctr-best", ctr: "ctr-best" })).toBeNull();
  });

  it("marks one-option sections fixed and needs no pick for them", () => {
    const view = shapeProposalView(raw("option_totals"));
    expect(view.sections.map((s) => s.fixed)).toEqual([false, false, true, true]);
    expect(Object.keys(defaultPicks(view))).toEqual(["cab", "ctr"]);
  });

  it("no cost keys at any depth", () => {
    for (const key of ["cost_cents", "unit_cost_cents", "markup_bps", "margin_bps", "overhead_bps"]) {
      const payload = raw("line_items");
      const sections = payload.sections as { options: { lines: Record<string, unknown>[] }[] }[];
      const line = sections[0]?.options[1]?.lines[0];
      if (line === undefined) throw new Error("fixture");
      line[key] = 1;
      expect(() => shapeProposalView(payload), key).toThrow(ProposalShapeError);
    }
    const top = raw("option_totals");
    top.cost_cents = 1;
    expect(() => shapeProposalView(top)).toThrow(ProposalShapeError);
  });

  it("gives option totals no lines", () => {
    const view = shapeProposalView(raw("option_totals"));
    expect(view.sections.every((s) => s.options.every((o) => o.lines === undefined))).toBe(true);
    expect(view.sections[0]?.options[1]?.includes).toEqual([
      { description: "Shaker cabinets, maple", allowanceCents: null },
      { description: "Hardware allowance", allowanceCents: 29000 },
    ]);
  });

  it("keeps credit lines negative in the every-line view", () => {
    const view = shapeProposalView(raw("line_items"));
    const credit = view.sections[2]?.options[0]?.lines?.[1];
    expect(credit).toEqual({ description: "Keep existing range hood", qtyMilli: 1000, unit: "lump_sum", kind: "credit", priceCents: -20000, specialOrder: false });
  });

  it("refuses an every-line payload without lines", () => {
    const payload = raw("option_totals");
    payload.price_view = "line_items";
    expect(() => shapeProposalView(payload)).toThrow(ProposalShapeError);
  });

  it("refuses an unknown price view or a malformed field", () => {
    const a = raw("option_totals");
    a.price_view = "everything";
    expect(() => shapeProposalView(a)).toThrow(ProposalShapeError);
    const b = raw("option_totals");
    b.recommended_total_cents = "2048000";
    expect(() => shapeProposalView(b)).toThrow(ProposalShapeError);
  });

  it("carries status, expiry and an acceptance", () => {
    const payload = raw("option_totals");
    payload.status = "accepted";
    payload.acceptance = { kind: "homeowner", picks: { cab: "cab-better", ctr: "ctr-better" }, total_cents: 2048000, typed_name: "Dana Miller", accepted_at: "2026-12-18T00:42:00Z" };
    const view = shapeProposalView(payload);
    expect(view.status).toBe("accepted");
    expect(view.expired).toBe(false);
    expect(view.acceptance).toEqual({ kind: "homeowner", picks: { cab: "cab-better", ctr: "ctr-better" }, totalCents: 2048000, typedName: "Dana Miller", acceptedAt: "2026-12-18T00:42:00Z" });
  });
});
