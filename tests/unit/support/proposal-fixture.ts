import type { PriceView } from "~/lib/proposals";

/** The locked mockup's proposal (docs/design/2026-12-15-phase-3b-mockups), as proposal_for_homeowner returns it. */
export function raw(priceView: PriceView): Record<string, unknown> {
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
    pdf_file_id: "f0000000-0000-4000-8000-000000000001",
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
