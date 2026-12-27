import { describe, expect, it } from "vitest";
import type { ServerCtx } from "~/lib/auth/session.server";
import {
  blankLine,
  canonicalDraft,
  draftDiffersFromVersion,
  draftsEqual,
  draftTotals,
  editedAgoText,
  draftOnReload,
  formatWholeCents,
  newOptionName,
  percentText,
  quantityText,
  withClientKeys,
  type Draft,
  type DraftLine,
} from "~/lib/estimates";
import {
  EstimateError,
  copyVersionToDraft,
  draftSchema,
  estimateErrorFor,
  estimateSummaryForJob,
  estimateSummaryForLead,
  libraryLines,
  loadEstimate,
  loadVersion,
  saveDraft,
  renameTemplate,
  saveTemplate,
  saveVersion,
  startEstimate,
} from "~/lib/estimates.server";

const ID = "8d7a3c1e-2f4b-4c6d-9e8f-0a1b2c3d4e5f";
const ID2 = "11111111-2222-4333-8444-555555555555";
const V1 = "99999999-0000-4000-8000-000000000001";
const CODE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const STAMP = "2026-12-14T12:34:56.789+00:00";
const STAMP2 = "2026-12-14T12:35:10.042+00:00";
const RELOAD = "Someone else changed this estimate. Reload to see it.";

function line(over: Partial<DraftLine> = {}): DraftLine {
  return {
    kind: "item",
    itemKind: "material",
    description: "Maple door",
    unit: "each",
    qtyMilli: 1000,
    unitCostCents: 10000,
    markupBps: 2000,
    costCodeId: null,
    specialOrder: false,
    specialOrderNote: null,
    sourceItemId: null,
    sourceAssemblyId: null,
    assemblyGroup: null,
    archivedSource: false,
    ...over,
  };
}

function draftOf(over: Partial<Draft> = {}): Draft {
  return {
    title: "Kitchen remodel",
    exclusions: null,
    notes: null,
    sections: [{ name: "Demo", recommendedOptionIndex: 0, options: [{ name: "Standard", lines: [line()] }] }],
    ...over,
  };
}

/** The three-option kitchen with the figures worked out by hand (see the totals test). */
function kitchen(): Draft {
  return draftOf({
    sections: [
      {
        name: "Demo",
        recommendedOptionIndex: 0,
        options: [
          {
            name: "Standard",
            lines: [
              line({ kind: "item", itemKind: "labor", description: "Demo labor", unit: "hour", qtyMilli: 8000, unitCostCents: 6000, markupBps: 2500 }),
              line({ kind: "allowance", itemKind: null, description: "Disposal", unit: "lump_sum", qtyMilli: 1000, unitCostCents: 50000, markupBps: 1000 }),
            ],
          },
        ],
      },
      {
        name: "Cabinets",
        recommendedOptionIndex: 1,
        options: [
          { name: "Good", lines: [line({ description: "Stock cabinets", unit: "linear_ft", qtyMilli: 25000, unitCostCents: 12000, markupBps: 2000 })] },
          { name: "Better", lines: [line({ description: "Semi-custom", unit: "linear_ft", qtyMilli: 25000, unitCostCents: 18000, markupBps: 2000 })] },
          {
            name: "Best",
            lines: [
              line({ description: "Custom", unit: "linear_ft", qtyMilli: 25000, unitCostCents: 26000, markupBps: 2000 }),
              line({ kind: "credit", itemKind: null, description: "Loyalty credit", unit: "lump_sum", qtyMilli: 1000, unitCostCents: 100000, markupBps: 0 }),
            ],
          },
        ],
      },
    ],
  });
}

const messages = (input: unknown) => {
  const r = draftSchema.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};

describe("draftSchema", () => {
  it("round-trips a three-option kitchen draft", () => {
    const parsed = draftSchema.parse(kitchen());
    expect(canonicalDraft(parsed)).toEqual(canonicalDraft(kitchen()));
    expect(parsed.sections[1]?.options).toHaveLength(3);
  });

  it("refuses a fourth option", () => {
    const d = kitchen();
    d.sections[1]?.options.push({ name: "Premium", lines: [line()] });
    expect(messages(d).join("\n")).toContain("Up to three options per section.");
  });

  it("refuses a recommended option outside its section", () => {
    const d = kitchen();
    const s = d.sections[0];
    if (s) s.recommendedOptionIndex = 1;
    expect(messages(d).join("\n")).toContain("The recommended option must be one of the section's own options.");
    const e = kitchen();
    const t = e.sections[1];
    if (t) t.recommendedOptionIndex = -1;
    expect(messages(e)).not.toEqual([]);
  });

  it("forces a credit to markup 0, quantity 1 and a lump sum", () => {
    const d = draftOf({
      sections: [
        {
          name: "Cabinets",
          recommendedOptionIndex: 0,
          options: [
            {
              name: "Only",
              lines: [
                line({ unitCostCents: 500000 }),
                line({ kind: "credit", itemKind: "material", description: "Credit", unit: "each", qtyMilli: 5000, unitCostCents: 10000, markupBps: 2500, specialOrder: false }),
              ],
            },
          ],
        },
      ],
    });
    const credit = draftSchema.parse(d).sections[0]?.options[0]?.lines[1];
    expect(credit).toMatchObject({ kind: "credit", markupBps: 0, qtyMilli: 1000, unit: "lump_sum", itemKind: null, unitCostCents: 10000 });
  });

  it("forces an allowance to quantity 1 and a lump sum, keeping its markup", () => {
    const d = draftOf({
      sections: [
        {
          name: "Allowances",
          recommendedOptionIndex: 0,
          options: [{ name: "Only", lines: [line({ kind: "allowance", itemKind: "material", description: "Tile", unit: "sq_ft", qtyMilli: 9000, unitCostCents: 20000, markupBps: 1500 })] }],
        },
      ],
    });
    const allowance = draftSchema.parse(d).sections[0]?.options[0]?.lines[0];
    expect(allowance).toMatchObject({ kind: "allowance", qtyMilli: 1000, unit: "lump_sum", markupBps: 1500, itemKind: null });
  });

  it("refuses a credit larger than its option's price", () => {
    const d = draftOf({
      sections: [
        {
          name: "Cabinets",
          recommendedOptionIndex: 0,
          options: [{ name: "Only", lines: [line({ unitCostCents: 10000, markupBps: 0 }), line({ kind: "credit", itemKind: null, unit: "lump_sum", description: "Big credit", qtyMilli: 1000, unitCostCents: 10001, markupBps: 0 })] }],
        },
      ],
    });
    expect(messages(d).join("\n")).toContain("A credit can't be more than the option's price.");
  });

  it("refuses values past the bounds", () => {
    const bad = (over: Partial<DraftLine>) => {
      const d = draftOf();
      const l = d.sections[0]?.options[0]?.lines[0];
      if (l) Object.assign(l, over);
      return messages(d);
    };
    expect(bad({ qtyMilli: 1_000_000_001 })).not.toEqual([]);
    expect(bad({ unitCostCents: 100_000_001 })).not.toEqual([]);
    expect(bad({ markupBps: 50_001 })).not.toEqual([]);
    expect(bad({ qtyMilli: -1 })).not.toEqual([]);
    expect(bad({ qtyMilli: 1.5 })).not.toEqual([]);
    expect(bad({ description: "   " })).not.toEqual([]);
    expect(bad({ description: "x".repeat(501) })).not.toEqual([]);
    expect(bad({ unit: "furlong" as DraftLine["unit"] })).not.toEqual([]);
    expect(bad({ costCodeId: "nope" })).not.toEqual([]);
  });

  it("refuses a line priced over the cap", () => {
    const d = draftOf();
    const l = d.sections[0]?.options[0]?.lines[0];
    if (l) Object.assign(l, { qtyMilli: 1_000_000_000, unitCostCents: 100_000_000, markupBps: 50_000 });
    expect(messages(d)).not.toEqual([]);
  });

  it("limits sections to 100 and lines to 2,000 counting every option", () => {
    const section = (i: number) => ({ name: `S${String(i)}`, recommendedOptionIndex: 0, options: [{ name: "A", lines: [line()] }] });
    expect(messages(draftOf({ sections: Array.from({ length: 101 }, (_, i) => section(i)) })).join("\n")).toContain("Up to 100 sections");
    const many = Array.from({ length: 1001 }, () => line());
    const d = draftOf({
      sections: [{ name: "Big", recommendedOptionIndex: 0, options: [{ name: "A", lines: many }, { name: "B", lines: many.slice(0, 1000) }] }],
    });
    expect(messages(d).join("\n")).toContain("Up to 2,000 lines");
    const ok = draftOf({
      sections: [{ name: "Big", recommendedOptionIndex: 0, options: [{ name: "A", lines: many.slice(0, 1000) }, { name: "B", lines: many.slice(0, 1000) }] }],
    });
    expect(messages(ok)).toEqual([]);
  });

  it("requires a title, trims text and clears blank exclusions and notes", () => {
    expect(messages(draftOf({ title: "   " })).join("\n")).toContain("title");
    expect(messages(draftOf({ title: "x".repeat(121) }))).not.toEqual([]);
    const parsed = draftSchema.parse(draftOf({ title: "  Kitchen \r\n", exclusions: "   ", notes: " a\r\nb " }));
    expect(parsed).toMatchObject({ title: "Kitchen", exclusions: null, notes: "a\nb" });
    expect(messages(draftOf({ notes: "x".repeat(4001) }))).not.toEqual([]);
  });

  it("drops a special order note unless the line is a special order", () => {
    const d = draftOf();
    const l = d.sections[0]?.options[0]?.lines[0];
    if (l) Object.assign(l, { specialOrder: false, specialOrderNote: "Ships in 6 weeks" });
    expect(draftSchema.parse(d).sections[0]?.options[0]?.lines[0]?.specialOrderNote).toBeNull();
    if (l) Object.assign(l, { specialOrder: true });
    expect(draftSchema.parse(d).sections[0]?.options[0]?.lines[0]?.specialOrderNote).toBe("Ships in 6 weeks");
  });
});

describe("draftTotals", () => {
  it("matches the hand-computed figures", () => {
    // Demo: labor 8 h x $60.00 = $480.00 cost, x1.25 = $600.00; allowance $500.00 cost, x1.10 = $550.00.
    // Cabinets recommended Better: 25 x $180.00 = $4,500.00 cost, x1.20 = $5,400.00. Low Good $3,600.00, high Best 7,800 - 1,000.
    const t = draftTotals(draftSchema.parse(kitchen()), 1000);
    if (t === null) throw new Error("expected totals");
    expect(t.costCents).toBe(548_000);
    expect(t.priceCents).toBe(655_000);
    expect(t.lowPriceCents).toBe(475_000);
    expect(t.highPriceCents).toBe(795_000);
    expect(t.marginBps).toBe(1634);
    expect(t.marginAfterOverheadBps).toBe(634);
  });
  it("has no margin at price 0 and no overhead margin while overhead is not set", () => {
    expect(draftTotals(draftOf({ sections: [] }), null)).toMatchObject({ priceCents: 0, marginBps: null, marginAfterOverheadBps: null });
    expect(draftTotals(kitchen(), null)?.marginAfterOverheadBps).toBeNull();
  });
  it("returns null, not a throw, while the draft is past a limit", () => {
    const d = kitchen();
    const l = d.sections[0]?.options[0]?.lines[0];
    if (l) l.qtyMilli = 2_000_000_000;
    expect(draftTotals(d, null)).toBeNull();
    const e = kitchen();
    const s0 = e.sections[0];
    if (s0) s0.recommendedOptionIndex = 5;
    expect(draftTotals(e, null)).toBeNull();
  });
});

describe("estimateErrorFor", () => {
  it("maps the database's refusals", () => {
    expect(estimateErrorFor({ code: "42501", message: "x" })?.message).toBe("Only owner or office can work with estimates.");
    expect(estimateErrorFor({ code: "40001", message: "x" })?.message).toBe(RELOAD);
    expect(estimateErrorFor({ code: "P0002", message: "Estimate not found" })?.message).toBe("That estimate no longer exists. Reload the page.");
    expect(estimateErrorFor({ code: "23505", message: "dup" })?.message).toBe("This lead already has an estimate.");
    expect(estimateErrorFor({ code: "22023", message: "This estimate can't be changed now: the lead is won or lost." })?.message).toBe(
      "This estimate can't be changed now: the lead is won or lost.",
    );
    expect(estimateErrorFor({ code: "22023", message: "Add a line before saving a version." })?.message).toBe("Add a line before saving a version.");
    expect(estimateErrorFor({ code: "22023", message: "Set a labor rate for that role first" })?.message).toBe("Set a labor rate for that role first.");
    expect(estimateErrorFor({ code: "22023", message: "internal: something odd" })?.message).toBe("Check the estimate: something in it can't be saved.");
    expect(estimateErrorFor({ code: "22003", message: "A line's price can't be more than $100,000,000.00" })?.message).toContain("priced over $100,000,000.00");
    expect(estimateErrorFor({ code: "22003", message: "Markup must be a whole number of basis points from 0 to 50000" })?.message).toBe(
      "Check the estimate: a number in it is out of range.",
    );
    expect(estimateErrorFor({ code: "XX000", message: "boom" })).toBeNull();
    expect(estimateErrorFor({ code: "22023", message: "Reload the estimate and try again." })?.message).toBe("Reload the estimate and try again.");
    expect(estimateErrorFor({ code: "22023", message: "A draft stamp goes only with an estimate's draft" })?.message).toBe("Reload the estimate and try again.");
    // Branch review M-7 and M-10: messages that carry a number or a line's place are passed on as written.
    expect(estimateErrorFor({ code: "22023", message: "Nothing has changed since version 12." })?.message).toBe("Nothing has changed since version 12.");
    const templateLine = 'This template can\'t be used: section 2, option 1, line 3 ("Roofer"): Set a labor rate for that role first.';
    expect(estimateErrorFor({ code: "22023", message: templateLine })?.message).toBe(templateLine);
    expect(estimateErrorFor({ code: "40001", message: "x" })).toBeInstanceOf(EstimateError);
  });
});

// ───────────────────────── A stand-in client ─────────────────────────
type Row = Record<string, unknown>;
type RpcAnswer = { data: unknown; error?: { code: string; message: string } | null };
type Request = { table: string; range: [number, number] | null; head: boolean };

/** In-memory tables behind a PostgREST-like builder: eq / in / order / range, 1,000-row cap, exact counts. */
function fakeCtx(
  tables: Record<string, Row[]>,
  rpc: (name: string, args: Record<string, unknown>) => RpcAnswer = () => ({ data: null }),
  countLies: Record<string, number> = {},
) {
  const requests: Request[] = [];
  const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    const orders: { column: string; ascending: boolean }[] = [];
    let range: [number, number] | null = null;
    let limit: number | null = null;
    let exact = false;
    let head = false;
    const run = () => {
      requests.push({ table, range, head });
      let rows = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
      for (const o of [...orders].reverse()) {
        rows = [...rows].sort((a, b) => {
          const x = a[o.column] as number | string;
          const y = b[o.column] as number | string;
          const c = x < y ? -1 : x > y ? 1 : 0;
          return o.ascending ? c : -c;
        });
      }
      const total = rows.length;
      const start = range ? range[0] : 0;
      const wanted = range ? range[1] - range[0] + 1 : (limit ?? 1000);
      const slice = head ? [] : rows.slice(start, start + Math.min(wanted, 1000));
      return { data: slice, error: null, count: exact ? (countLies[table] ?? total) : null };
    };
    const builder: Record<string, unknown> = {};
    builder.select = (_cols?: string, opts?: { count?: string; head?: boolean }) => {
      exact = opts?.count === "exact";
      head = opts?.head === true;
      return builder;
    };
    builder.eq = (c: string, v: unknown) => (filters.push((r) => r[c] === v), builder);
    builder.in = (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), builder);
    builder.order = (column: string, o?: { ascending?: boolean }) => (orders.push({ column, ascending: o?.ascending !== false }), builder);
    builder.range = (a: number, b: number) => ((range = [a, b]), builder);
    builder.limit = (n: number) => ((limit = n), builder);
    builder.maybeSingle = () => {
      const r = run();
      return Promise.resolve({ data: r.data[0] ?? null, error: null });
    };
    builder.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(run()).then(resolve, reject);
    return builder;
  };
  const supabase = {
    from,
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      const a = rpc(name, args);
      return Promise.resolve({ data: a.data, error: a.error ?? null });
    },
  };
  return { ctx: { supabase } as unknown as ServerCtx, requests, rpcCalls };
}

function lineRow(optionId: string, sort: number, over: Row = {}): Row {
  return {
    id: `l-${optionId}-${String(sort)}`,
    option_id: optionId,
    sort,
    kind: "item",
    item_kind: "material",
    description: `Line ${String(sort)}`,
    unit: "each",
    qty_milli: 1000,
    unit_cost_cents: 100,
    markup_bps: 0,
    cost_code_id: null,
    special_order: false,
    special_order_note: null,
    source_item_id: null,
    source_assembly_id: null,
    assembly_group: null,
    archived_source: false,
    ...over,
  };
}

function estimateTables(lineCount: number, over: Record<string, Row[]> = {}): Record<string, Row[]> {
  const perOption = Math.floor(lineCount / 3);
  const lines: Row[] = [];
  for (const [i, opt] of ["o1", "o2", "o3"].entries()) {
    const n = i === 2 ? lineCount - 2 * perOption : perOption;
    for (let s = 0; s < n; s++) lines.push(lineRow(opt, s));
  }
  return {
    estimates: [{ id: ID, lead_id: ID2, job_id: null, title: "Kitchen remodel", exclusions: null, notes: "N", draft_saved_at: STAMP }],
    leads: [{ id: ID2, stage: "estimating" }],
    company_financial_settings: [{ id: true, default_markup_bps: 2000, overhead_bps: null }],
    estimate_versions: [
      { id: "v2", estimate_id: ID, number: 2, label: null, saved_at: "2026-12-14T10:00:00+00:00", saved_by: null, title: "T", exclusions: null, notes: null, default_markup_bps: 2000, overhead_bps: 1000, cost_cents: 1, price_cents: 2, low_price_cents: 2, high_price_cents: 2 },
      { id: V1, estimate_id: ID, number: 1, label: "First", saved_at: "2026-12-13T10:00:00+00:00", saved_by: null, title: "T", exclusions: null, notes: null, default_markup_bps: null, overhead_bps: null, cost_cents: 1, price_cents: 2, low_price_cents: 2, high_price_cents: 2 },
    ],
    estimate_sections: [
      { id: "s2", estimate_id: ID, name: "Second", sort: 1, recommended_option_id: "o3" },
      { id: "s1", estimate_id: ID, name: "First", sort: 0, recommended_option_id: "o2" },
    ],
    estimate_options: [
      { id: "o3", section_id: "s2", name: "Only", sort: 0 },
      { id: "o2", section_id: "s1", name: "Better", sort: 1 },
      { id: "o1", section_id: "s1", name: "Good", sort: 0 },
    ],
    estimate_lines: lines,
    ...over,
  };
}

describe("loadEstimate", () => {
  it("returns null when the lead has no estimate", async () => {
    const { ctx } = fakeCtx({ estimates: [] });
    await expect(loadEstimate(ctx, ID2)).resolves.toBeNull();
  });

  it("builds the draft in order with the recommended option's place, settings and versions", async () => {
    const { ctx } = fakeCtx(estimateTables(6));
    const loaded = await loadEstimate(ctx, ID2);
    expect(loaded).not.toBeNull();
    if (!loaded) return;
    expect(loaded.estimate).toEqual({ id: ID, leadId: ID2, jobId: null, draftSavedAt: STAMP });
    expect(loaded.draft.title).toBe("Kitchen remodel");
    expect(loaded.draft.notes).toBe("N");
    expect(loaded.draft.sections.map((s) => s.name)).toEqual(["First", "Second"]);
    expect(loaded.draft.sections[0]?.recommendedOptionIndex).toBe(1);
    expect(loaded.draft.sections[0]?.options.map((o) => o.name)).toEqual(["Good", "Better"]);
    expect(loaded.draft.sections[0]?.options[0]?.lines.map((l) => l.description)).toEqual(["Line 0", "Line 1"]);
    expect(loaded.settings).toEqual({ defaultMarkupBps: 2000, overheadBps: null });
    expect(loaded.versions.map((v) => v.number)).toEqual([2, 1]);
    expect(loaded.versions[1]).toMatchObject({ id: V1, label: "First", defaultMarkupBps: null, priceCents: 2 });
    expect(loaded.readOnly).toBe(false);
  });

  it("is read only when the lead is won or lost, or the estimate is linked to a job", async () => {
    for (const stage of ["won", "lost"]) {
      const { ctx } = fakeCtx(estimateTables(3, { leads: [{ id: ID2, stage }] }));
      expect((await loadEstimate(ctx, ID2))?.readOnly).toBe(true);
    }
    const linked = estimateTables(3);
    linked.estimates = [{ id: ID, lead_id: ID2, job_id: ID, title: "T", exclusions: null, notes: null, draft_saved_at: STAMP }];
    expect((await loadEstimate(fakeCtx(linked).ctx, ID2))?.readOnly).toBe(true);
  });

  it("reads 1,800 lines past the 1,000-row cap and keeps them in order", async () => {
    const { ctx, requests } = fakeCtx(estimateTables(1800));
    const loaded = await loadEstimate(ctx, ID2);
    const lines = loaded?.draft.sections.flatMap((s) => s.options.flatMap((o) => o.lines)) ?? [];
    expect(lines).toHaveLength(1800);
    expect(lines.filter((l) => l.description === "Line 599")).toHaveLength(3);
    const lineRequests = requests.filter((r) => r.table === "estimate_lines");
    expect(lineRequests.length).toBeGreaterThanOrEqual(2);
  });

  it("refuses a short read", async () => {
    const { ctx } = fakeCtx(estimateTables(6), undefined, { estimate_lines: 7 });
    await expect(loadEstimate(ctx, ID2)).rejects.toThrow("Estimate lines read 6 of 7");
  });
});

describe("startEstimate", () => {
  it("starts through the function and reads the estimate back", async () => {
    const { ctx, rpcCalls } = fakeCtx(estimateTables(3), () => ({ data: ID }));
    await expect(startEstimate(ctx, ID2, ID2)).resolves.toBe(ID);
    expect(rpcCalls[0]).toEqual({ name: "start_estimate", args: { p_lead: ID2, p_template: ID2 } });
  });
  it("says so when the lead already has one", async () => {
    const { ctx } = fakeCtx(estimateTables(3), () => ({ data: null, error: { code: "23505", message: "dup" } }));
    await expect(startEstimate(ctx, ID2)).rejects.toThrow("This lead already has an estimate.");
  });
  it("says nothing was saved when the estimate isn't there afterwards", async () => {
    const { ctx } = fakeCtx(estimateTables(3, { estimates: [] }), () => ({ data: ID }));
    await expect(startEstimate(ctx, ID2)).rejects.toThrow("Nothing was saved. Try again.");
  });
});

describe("saveDraft", () => {
  it("sends the stamp as given, the sections in the database's form, and returns the new stamp after reading back", async () => {
    const draft = draftSchema.parse(kitchen());
    const tables = estimateTables(0);
    tables.estimates = [{ id: ID, lead_id: ID2, job_id: null, title: "Kitchen remodel", exclusions: null, notes: null, draft_saved_at: STAMP2 }];
    // The tables hold what the database would hold after the save.
    tables.estimate_sections = [
      { id: "s1", estimate_id: ID, name: "Demo", sort: 0, recommended_option_id: "o1" },
      { id: "s2", estimate_id: ID, name: "Cabinets", sort: 1, recommended_option_id: "o3" },
    ];
    tables.estimate_options = [
      { id: "o1", section_id: "s1", name: "Standard", sort: 0 },
      { id: "o2", section_id: "s2", name: "Good", sort: 0 },
      { id: "o3", section_id: "s2", name: "Better", sort: 1 },
      { id: "o4", section_id: "s2", name: "Best", sort: 2 },
    ];
    const toRow = (optionId: string, sort: number, l: DraftLine): Row =>
      lineRow(optionId, sort, {
        kind: l.kind,
        item_kind: l.itemKind,
        description: l.description,
        unit: l.unit,
        qty_milli: l.qtyMilli,
        unit_cost_cents: l.unitCostCents,
        markup_bps: l.markupBps,
      });
    tables.estimate_lines = [
      ...(draft.sections[0]?.options[0]?.lines ?? []).map((l, i) => toRow("o1", i, l)),
      ...(draft.sections[1]?.options[0]?.lines ?? []).map((l, i) => toRow("o2", i, l)),
      ...(draft.sections[1]?.options[1]?.lines ?? []).map((l, i) => toRow("o3", i, l)),
      ...(draft.sections[1]?.options[2]?.lines ?? []).map((l, i) => toRow("o4", i, l)),
    ];
    const { ctx, rpcCalls } = fakeCtx(tables, () => ({ data: STAMP2 }));
    const stamp = await saveDraft(ctx, ID, STAMP, draft);
    expect(stamp).toBe(STAMP2);
    const call = rpcCalls[0];
    expect(call?.name).toBe("save_estimate_draft");
    expect(call?.args).toMatchObject({ p_estimate: ID, p_expected: STAMP, p_title: "Kitchen remodel" });
    const sections = call?.args.p_sections as { name: string; recommended_option_index: number; options: { name: string; lines: Row[] }[] }[];
    expect(sections.map((s) => s.name)).toEqual(["Demo", "Cabinets"]);
    expect(sections[1]?.recommended_option_index).toBe(1);
    expect(sections[1]?.options[2]?.lines[1]).toMatchObject({ kind: "credit", qty_milli: 1000, markup_bps: 0, unit: "lump_sum", item_kind: null });
    expect(Object.keys(sections[0]?.options[0]?.lines[0] ?? {}).sort()).toEqual(
      ["archived_source", "assembly_group", "cost_code_id", "description", "item_kind", "kind", "markup_bps", "qty_milli", "source_assembly_id", "source_item_id", "special_order", "special_order_note", "unit", "unit_cost_cents"],
    );
  });

  it("surfaces a stale stamp as the reload message and writes nothing else", async () => {
    const { ctx, rpcCalls } = fakeCtx(estimateTables(3), () => ({ data: null, error: { code: "40001", message: RELOAD } }));
    const err = await saveDraft(ctx, ID, STAMP, draftSchema.parse(kitchen())).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EstimateError);
    expect((err as Error).message).toBe(RELOAD);
    expect(rpcCalls).toHaveLength(1);
  });

  it("refuses a draft that doesn't pass the schema before calling the database", async () => {
    const { ctx, rpcCalls } = fakeCtx(estimateTables(3));
    const bad = kitchen();
    bad.title = "  ";
    await expect(saveDraft(ctx, ID, STAMP, bad)).rejects.toBeInstanceOf(EstimateError);
    expect(rpcCalls).toHaveLength(0);
    await expect(saveDraft(ctx, ID, "not a stamp", kitchen())).rejects.toBeInstanceOf(EstimateError);
    expect(rpcCalls).toHaveLength(0);
  });

  it("says nothing was saved when what is stored differs from what was sent", async () => {
    const tables = estimateTables(6);
    tables.estimates = [{ id: ID, lead_id: ID2, job_id: null, title: "Kitchen remodel", exclusions: null, notes: "N", draft_saved_at: STAMP2 }];
    const { ctx } = fakeCtx(tables, () => ({ data: STAMP2 }));
    await expect(saveDraft(ctx, ID, STAMP, draftSchema.parse(kitchen()))).rejects.toThrow("Nothing was saved. Try again.");
  });

  it("tells the person to reload when the stamp has moved on since the save", async () => {
    const { ctx } = fakeCtx(estimateTables(6), () => ({ data: STAMP2 }));
    await expect(saveDraft(ctx, ID, STAMP, draftSchema.parse(kitchen()))).rejects.toThrow(RELOAD);
  });
});

describe("libraryLines", () => {
  const dbLine = (over: Row = {}): Row => ({
    kind: "item",
    item_kind: "labor",
    description: "Framer",
    unit: "hour",
    qty_milli: 8000,
    unit_cost_cents: 5500,
    markup_bps: 2000,
    cost_code_id: CODE,
    special_order: false,
    special_order_note: null,
    source_item_id: ID,
    source_assembly_id: null,
    assembly_group: null,
    archived_source: false,
    ...over,
  });

  it("returns the lines in the draft's form", async () => {
    const { ctx, rpcCalls } = fakeCtx({}, () => ({ data: [dbLine()] }));
    const lines = await libraryLines(ctx, { itemId: ID, qtyMilli: 8000 });
    expect(rpcCalls[0]).toEqual({ name: "library_lines", args: { p_item: ID, p_assembly: undefined, p_qty_milli: 8000 } });
    expect(lines).toEqual([line({ itemKind: "labor", description: "Framer", unit: "hour", qtyMilli: 8000, unitCostCents: 5500, markupBps: 2000, costCodeId: CODE, sourceItemId: ID })]);
  });

  it("wants exactly one of item or assembly and a quantity in range", async () => {
    const { ctx, rpcCalls } = fakeCtx({}, () => ({ data: [dbLine()] }));
    await expect(libraryLines(ctx, { qtyMilli: 1000 })).rejects.toBeInstanceOf(EstimateError);
    await expect(libraryLines(ctx, { itemId: ID, assemblyId: ID2, qtyMilli: 1000 })).rejects.toBeInstanceOf(EstimateError);
    await expect(libraryLines(ctx, { itemId: ID, qtyMilli: 1_000_000_001 })).rejects.toBeInstanceOf(EstimateError);
    await expect(libraryLines(ctx, { itemId: ID, qtyMilli: 1.5 })).rejects.toBeInstanceOf(EstimateError);
    await expect(libraryLines(ctx, { itemId: "nope", qtyMilli: 1 })).rejects.toBeInstanceOf(EstimateError);
    expect(rpcCalls).toHaveLength(0);
  });

  it("checks an assembly came back with every item it has", async () => {
    const asm = { assembly_items: [{ assembly_id: ID2 }, { assembly_id: ID2 }] };
    const two = fakeCtx(asm, () => ({ data: [dbLine({ assembly_group: "g", source_assembly_id: ID2 }), dbLine({ assembly_group: "g", source_assembly_id: ID2 })] }));
    await expect(libraryLines(two.ctx, { assemblyId: ID2, qtyMilli: 2000 })).resolves.toHaveLength(2);
    const one = fakeCtx(asm, () => ({ data: [dbLine({ assembly_group: "g", source_assembly_id: ID2 })] }));
    await expect(libraryLines(one.ctx, { assemblyId: ID2, qtyMilli: 2000 })).rejects.toThrow("Couldn't add those lines. Try again.");
  });

  it("maps an archived item to its message", async () => {
    const { ctx } = fakeCtx({}, () => ({ data: null, error: { code: "22023", message: "That item is archived" } }));
    await expect(libraryLines(ctx, { itemId: ID, qtyMilli: 1000 })).rejects.toThrow("That item is archived.");
  });
});

describe("saveVersion", () => {
  const versionRow = { id: ID2, estimate_id: ID, number: 3, label: "Client copy" };
  it("sends the draft stamp and reads the version back", async () => {
    const { ctx, rpcCalls } = fakeCtx({ estimate_versions: [versionRow] }, () => ({ data: ID2 }));
    await expect(saveVersion(ctx, ID, STAMP, "  Client copy ")).resolves.toEqual({ id: ID2, number: 3 });
    expect(rpcCalls[0]).toEqual({ name: "save_estimate_version", args: { p_estimate: ID, p_expected: STAMP, p_label: "Client copy" } });
  });
  it("leaves the label out when blank", async () => {
    const { ctx, rpcCalls } = fakeCtx({ estimate_versions: [{ ...versionRow, label: null }] }, () => ({ data: ID2 }));
    await saveVersion(ctx, ID, STAMP, "   ");
    expect(rpcCalls[0]?.args.p_label).toBeUndefined();
  });
  it("surfaces a stale draft as the reload message", async () => {
    const { ctx } = fakeCtx({}, () => ({ data: null, error: { code: "40001", message: RELOAD } }));
    await expect(saveVersion(ctx, ID, STAMP)).rejects.toThrow(RELOAD);
  });
  it("refuses a bad stamp or label without calling the database", async () => {
    const { ctx, rpcCalls } = fakeCtx({});
    await expect(saveVersion(ctx, ID, "")).rejects.toBeInstanceOf(EstimateError);
    await expect(saveVersion(ctx, ID, STAMP, "x".repeat(121))).rejects.toBeInstanceOf(EstimateError);
    expect(rpcCalls).toHaveLength(0);
  });
  it("says nothing was saved when the version isn't there or belongs elsewhere", async () => {
    await expect(saveVersion(fakeCtx({ estimate_versions: [] }, () => ({ data: ID2 })).ctx, ID, STAMP)).rejects.toThrow("Nothing was saved. Try again.");
    await expect(
      saveVersion(fakeCtx({ estimate_versions: [{ ...versionRow, estimate_id: ID2 }] }, () => ({ data: ID2 })).ctx, ID, STAMP),
    ).rejects.toThrow("Nothing was saved. Try again.");
  });
});

function versionTables(): Record<string, Row[]> {
  return {
    estimate_versions: [{ id: V1, estimate_id: ID, number: 1, label: null, saved_at: "2026-12-13T10:00:00+00:00", saved_by: null, title: "Kitchen", exclusions: "Paint", notes: null, default_markup_bps: 2000, overhead_bps: 1000, cost_cents: 100, price_cents: 120, low_price_cents: 120, high_price_cents: 120 }],
    estimate_version_sections: [{ id: "vs1", version_id: V1, name: "Demo", sort: 0, recommended_option_id: "vo1" }],
    estimate_version_options: [{ id: "vo1", section_id: "vs1", name: "Standard", sort: 0, cost_cents: 100, price_cents: 120 }],
    estimate_version_lines: [
      {
        ...lineRow("vo1", 0, { unit_cost_cents: 100, markup_bps: 2000, cost_code_id: CODE }),
        cost_code_code: "06-100",
        cost_code_name: "Rough carpentry",
        line_cost_cents: 100,
        line_price_cents: 120,
      },
    ],
  };
}

describe("loadVersion", () => {
  it("returns the frozen version with its figures", async () => {
    const { ctx } = fakeCtx(versionTables());
    const v = await loadVersion(ctx, V1);
    expect(v).toMatchObject({ id: V1, number: 1, title: "Kitchen", exclusions: "Paint", notes: null, overheadBps: 1000, priceCents: 120 });
    expect(v?.sections[0]).toMatchObject({ name: "Demo", recommendedOptionIndex: 0 });
    expect(v?.sections[0]?.options[0]).toMatchObject({ name: "Standard", costCents: 100, priceCents: 120 });
    expect(v?.sections[0]?.options[0]?.lines[0]).toMatchObject({ description: "Line 0", lineCostCents: 100, linePriceCents: 120 });
    // Branch review M-8: the cost code as it was when the version was saved.
    expect(v?.sections[0]?.options[0]?.lines[0]).toMatchObject({ costCodeId: CODE, costCodeCode: "06-100", costCodeName: "Rough carpentry" });
  });
  it("returns null for a version that isn't there", async () => {
    await expect(loadVersion(fakeCtx({ estimate_versions: [] }).ctx, ID2)).resolves.toBeNull();
  });
});

describe("copyVersionToDraft", () => {
  function afterCopy(over: Row = {}): Record<string, Row[]> {
    const t = versionTables();
    t.estimates = [{ id: ID, lead_id: ID2, job_id: null, title: "Kitchen", exclusions: "Paint", notes: null, draft_saved_at: STAMP2, ...over }];
    t.estimate_sections = [{ id: "s1", estimate_id: ID, name: "Demo", sort: 0, recommended_option_id: "o1" }];
    t.estimate_options = [{ id: "o1", section_id: "s1", name: "Standard", sort: 0 }];
    t.estimate_lines = [lineRow("o1", 0, { unit_cost_cents: 100, markup_bps: 2000, cost_code_id: CODE })];
    return t;
  }
  it("sends the draft stamp, returns the new one and checks the draft is the version", async () => {
    const { ctx, rpcCalls } = fakeCtx(afterCopy(), () => ({ data: STAMP2 }));
    await expect(copyVersionToDraft(ctx, V1, STAMP)).resolves.toBe(STAMP2);
    expect(rpcCalls[0]).toEqual({ name: "copy_version_to_draft", args: { p_version: V1, p_expected: STAMP } });
  });
  it("surfaces a stale stamp", async () => {
    const { ctx } = fakeCtx(versionTables(), () => ({ data: null, error: { code: "40001", message: RELOAD } }));
    await expect(copyVersionToDraft(ctx, V1, STAMP)).rejects.toThrow(RELOAD);
  });
  it("says nothing was saved when the draft isn't the version afterwards", async () => {
    const { ctx } = fakeCtx(afterCopy({ title: "Other" }), () => ({ data: STAMP2 }));
    await expect(copyVersionToDraft(ctx, V1, STAMP)).rejects.toThrow("Nothing was saved. Try again.");
  });
});

/** Sections in the stored body form (snake case), as save_estimate_template keeps them. */
function bodyJson(sections: Draft["sections"]): unknown {
  return sections.map((sec) => ({
    name: sec.name,
    recommended_option_index: sec.recommendedOptionIndex,
    options: sec.options.map((o) => ({
      name: o.name,
      lines: o.lines.map((l) => ({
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
      })),
    })),
  }));
}

describe("saveTemplate", () => {
  const templateRow = (over: Row = {}) => ({ id: ID, name: "Kitchen", trade: "Carpentry", body: [{}], ...over });
  async function draftSections(): Promise<Draft["sections"]> {
    const loaded = await loadEstimate(fakeCtx(estimateTables(3)).ctx, ID2);
    if (loaded === null) throw new Error("no draft");
    return loaded.draft.sections;
  }
  it("saves from an estimate and reads the row back", async () => {
    const tables = estimateTables(3, { estimate_templates: [templateRow({ body: bodyJson(await draftSections()) })] });
    const { ctx, rpcCalls } = fakeCtx(tables, () => ({ data: ID }));
    await expect(saveTemplate(ctx, { id: null, name: " Kitchen ", trade: "Carpentry", source: { from: "estimate", estimateId: ID, expected: STAMP } })).resolves.toBe(ID);
    expect(rpcCalls[0]).toEqual({
      name: "save_estimate_template",
      args: { p_id: undefined, p_name: "Kitchen", p_trade: "Carpentry", p_from_estimate: ID, p_from_version: undefined, p_body: undefined, p_expected: STAMP },
    });
  });
  it("saves a typed body as sections", async () => {
    const draft = draftSchema.parse(kitchen());
    const { ctx, rpcCalls } = fakeCtx({ estimate_templates: [templateRow({ body: bodyJson(draft.sections), trade: null })] }, () => ({ data: ID }));
    await expect(saveTemplate(ctx, { id: ID, name: "Kitchen", trade: null, source: { from: "body", sections: draft.sections } })).resolves.toBe(ID);
    const body = rpcCalls[0]?.args.p_body as { name: string }[];
    expect(body.map((sec) => sec.name)).toEqual(["Demo", "Cabinets"]);
    expect(rpcCalls[0]?.args.p_id).toBe(ID);
  });
  it("saves from a version and checks the body is the version's", async () => {
    const version = await loadVersion(fakeCtx(versionTables()).ctx, V1);
    if (version === null) throw new Error("no version");
    const sections = version.sections.map((sec) => ({ ...sec, options: sec.options.map((o) => ({ name: o.name, lines: o.lines })) }));
    const good = fakeCtx({ ...versionTables(), estimate_templates: [templateRow({ body: bodyJson(sections) })] }, () => ({ data: ID }));
    await expect(saveTemplate(good.ctx, { id: null, name: "Kitchen", trade: "Carpentry", source: { from: "version", versionId: V1 } })).resolves.toBe(ID);
    const changed = bodyJson(sections.map((sec) => ({ ...sec, name: "Other" })));
    const bad = fakeCtx({ ...versionTables(), estimate_templates: [templateRow({ body: changed })] }, () => ({ data: ID }));
    await expect(saveTemplate(bad.ctx, { id: null, name: "Kitchen", trade: "Carpentry", source: { from: "version", versionId: V1 } })).rejects.toThrow(
      "Nothing was saved. Try again.",
    );
  });
  it("says nothing was saved when the stored body isn't what was sent (branch review M-6)", async () => {
    const draft = draftSchema.parse(kitchen());
    const lessOneLine = draft.sections.map((sec, i) => (i === 0 ? { ...sec, options: sec.options.map((o) => ({ ...o, lines: o.lines.slice(1) })) } : sec));
    for (const body of [bodyJson(lessOneLine), [{}, {}], "x"]) {
      const { ctx } = fakeCtx({ estimate_templates: [templateRow({ body, trade: null })] }, () => ({ data: ID }));
      await expect(saveTemplate(ctx, { id: null, name: "Kitchen", trade: null, source: { from: "body", sections: draft.sections } })).rejects.toThrow(
        "Nothing was saved. Try again.",
      );
    }
    // From an estimate: a stored body that isn't the draft.
    const sections = await draftSections();
    const other = estimateTables(3, { estimate_templates: [templateRow({ body: bodyJson(sections.slice(1)) })] });
    await expect(
      saveTemplate(fakeCtx(other, () => ({ data: ID })).ctx, { id: null, name: "Kitchen", trade: "Carpentry", source: { from: "estimate", estimateId: ID, expected: STAMP } }),
    ).rejects.toThrow("Nothing was saved. Try again.");
  });
  it("refuses a missing name and a body with no section", async () => {
    const { ctx, rpcCalls } = fakeCtx({});
    await expect(saveTemplate(ctx, { id: null, name: "  ", trade: null, source: { from: "version", versionId: ID2 } })).rejects.toBeInstanceOf(EstimateError);
    await expect(saveTemplate(ctx, { id: null, name: "A", trade: null, source: { from: "body", sections: [] } })).rejects.toBeInstanceOf(EstimateError);
    expect(rpcCalls).toHaveLength(0);
  });
  it("says nothing was saved when the row differs", async () => {
    const { ctx } = fakeCtx({ ...versionTables(), estimate_templates: [templateRow({ name: "Other" })] }, () => ({ data: ID }));
    await expect(saveTemplate(ctx, { id: null, name: "Kitchen", trade: "Carpentry", source: { from: "version", versionId: V1 } })).rejects.toThrow(
      "Nothing was saved. Try again.",
    );
  });
  it("an estimate that isn't there, or that the caller can't work with, is refused by the database's answer", async () => {
    const gone = fakeCtx({ estimates: [] }, () => ({ data: null, error: { code: "P0002", message: "Estimate not found" } }));
    await expect(saveTemplate(gone.ctx, { id: null, name: "A", trade: null, source: { from: "estimate", estimateId: ID, expected: STAMP } })).rejects.toThrow(
      "That estimate no longer exists. Reload the page.",
    );
    // Re-review m-4: a caller with no access is told so, not that the estimate is gone (no read comes first).
    const denied = fakeCtx({ estimates: [] }, () => ({ data: null, error: { code: "42501", message: "Only owner or office can work with estimates." } }));
    await expect(saveTemplate(denied.ctx, { id: null, name: "A", trade: null, source: { from: "estimate", estimateId: ID, expected: STAMP } })).rejects.toThrow(
      "Only owner or office can work with estimates.",
    );
    expect(denied.requests).toHaveLength(0);
  });
  it("a draft someone saved before the template was saved asks for a reload, and nothing was saved (re-review, concern 3)", async () => {
    const { ctx } = fakeCtx(estimateTables(3), () => ({ data: null, error: { code: "40001", message: RELOAD } }));
    await expect(saveTemplate(ctx, { id: null, name: "Kitchen", trade: "Carpentry", source: { from: "estimate", estimateId: ID, expected: STAMP } })).rejects.toThrow(
      RELOAD,
    );
  });
  it("a draft saved after the template was saved is not a failure: the database checked the stamp", async () => {
    // The template holds the draft at STAMP (the database compared it under a lock); someone saved a new draft afterwards.
    const sections = await draftSections();
    const tables = estimateTables(3, { estimate_templates: [templateRow({ body: bodyJson(sections) })] });
    const { ctx } = fakeCtx(tables, () => {
      const row = tables.estimates?.[0];
      if (row) row.draft_saved_at = STAMP2;
      tables.estimate_sections = [];
      return { data: ID };
    });
    await expect(saveTemplate(ctx, { id: null, name: "Kitchen", trade: "Carpentry", source: { from: "estimate", estimateId: ID, expected: STAMP } })).resolves.toBe(ID);
  });
  it("needs the draft stamp the screen shows when saving from a draft", async () => {
    const { ctx, rpcCalls } = fakeCtx(estimateTables(3), () => ({ data: ID }));
    await expect(saveTemplate(ctx, { id: null, name: "A", trade: null, source: { from: "estimate", estimateId: ID, expected: "" } })).rejects.toThrow(
      "Reload the estimate and try again.",
    );
    expect(rpcCalls).toHaveLength(0);
  });
  it("maps a trade the company doesn't have", async () => {
    const { ctx } = fakeCtx(estimateTables(3), () => ({ data: null, error: { code: "22023", message: "That trade is not one of the company's trades" } }));
    await expect(saveTemplate(ctx, { id: null, name: "A", trade: "Roofing", source: { from: "estimate", estimateId: ID, expected: STAMP } })).rejects.toThrow(
      "Choose one of the company's trades.",
    );
  });
});

describe("ids", () => {
  it("never lets a malformed id reach the database", async () => {
    const { ctx, rpcCalls, requests } = fakeCtx(estimateTables(3));
    await expect(loadEstimate(ctx, "nope")).resolves.toBeNull();
    await expect(loadVersion(ctx, "nope")).resolves.toBeNull();
    await expect(startEstimate(ctx, "nope")).rejects.toBeInstanceOf(EstimateError);
    await expect(startEstimate(ctx, ID2, "nope")).rejects.toBeInstanceOf(EstimateError);
    await expect(saveDraft(ctx, "nope", STAMP, kitchen())).rejects.toThrow("That estimate no longer exists. Reload the page.");
    await expect(saveVersion(ctx, "nope", STAMP)).rejects.toThrow("That estimate no longer exists. Reload the page.");
    await expect(copyVersionToDraft(ctx, "nope", STAMP)).rejects.toThrow("That version no longer exists. Reload the page.");
    expect(rpcCalls).toHaveLength(0);
    expect(requests).toHaveLength(0);
  });

  it("sends ids lower case, as Postgres returns them, so the read-back matches", async () => {
    const upper = ID.toUpperCase();
    const { ctx, rpcCalls } = fakeCtx({ estimates: [{ id: ID, lead_id: ID2 }] }, () => ({ data: ID }));
    await expect(startEstimate(ctx, ID2.toUpperCase(), upper)).resolves.toBe(ID);
    expect(rpcCalls[0]?.args).toEqual({ p_lead: ID2, p_template: ID });
    const lib = fakeCtx({}, () => ({ data: [{ kind: "item", item_kind: "material", description: "x", unit: "each", qty_milli: 1, unit_cost_cents: 1, markup_bps: 0, cost_code_id: null, special_order: false, special_order_note: null, source_item_id: ID, source_assembly_id: null, assembly_group: null, archived_source: false }] }));
    await libraryLines(lib.ctx, { itemId: upper, qtyMilli: 1 });
    expect(lib.rpcCalls[0]?.args.p_item).toBe(ID);
    const draft = kitchen();
    const l = draft.sections[0]?.options[0]?.lines[0];
    if (l) l.costCodeId = CODE.toUpperCase();
    expect(draftSchema.parse(draft).sections[0]?.options[0]?.lines[0]?.costCodeId).toBe(CODE);
  });
});

describe("saveDraft arguments", () => {
  it("leaves p_exclusions and p_notes out when blank so they clear", async () => {
    const { ctx, rpcCalls } = fakeCtx(estimateTables(3), () => ({ data: STAMP2 }));
    await saveDraft(ctx, ID, STAMP, kitchen()).catch(() => undefined);
    const args = rpcCalls[0]?.args ?? {};
    expect(args.p_exclusions).toBeUndefined();
    expect(args.p_notes).toBeUndefined();
    expect(Object.values(args).includes(null)).toBe(false);
  });
  it("sends them when given", async () => {
    const { ctx, rpcCalls } = fakeCtx(estimateTables(3), () => ({ data: STAMP2 }));
    await saveDraft(ctx, ID, STAMP, { ...kitchen(), exclusions: " Paint ", notes: "N" }).catch(() => undefined);
    expect(rpcCalls[0]?.args).toMatchObject({ p_exclusions: "Paint", p_notes: "N" });
  });
});

describe("libraryLines wording", () => {
  it("does not say a read saved nothing", async () => {
    const { ctx } = fakeCtx({}, () => ({ data: [] }));
    await expect(libraryLines(ctx, { itemId: ID, qtyMilli: 1 })).rejects.toThrow("Couldn't add those lines. Try again.");
  });
});

describe("builder helpers (Task 9)", () => {
  it("quantityText shows thousandths as typed", () => {
    expect(quantityText(12500)).toBe("12.5");
    expect(quantityText(1000)).toBe("1");
    expect(quantityText(1)).toBe("0.001");
    expect(quantityText(30000)).toBe("30");
    expect(quantityText(0)).toBe("0");
  });
  it("percentText shows basis points as a percent", () => {
    expect(percentText(2500)).toBe("25%");
    expect(percentText(1225)).toBe("12.25%");
    expect(percentText(1250)).toBe("12.5%");
    expect(percentText(0)).toBe("0%");
  });
  it("blankLine makes an item, an allowance or a credit with the rules the database keeps", () => {
    expect(blankLine("item", 2500)).toMatchObject({ kind: "item", itemKind: "material", unit: "each", qtyMilli: 1000, unitCostCents: 0, markupBps: 2500 });
    expect(blankLine("item", null)).toMatchObject({ markupBps: 0 });
    expect(blankLine("allowance", 2500)).toMatchObject({ kind: "allowance", itemKind: null, unit: "lump_sum", qtyMilli: 1000, markupBps: 0 });
    expect(blankLine("credit", 2500)).toMatchObject({ kind: "credit", itemKind: null, unit: "lump_sum", qtyMilli: 1000, markupBps: 0 });
  });
  it("newOptionName names options Good, Better, Best", () => {
    expect(newOptionName(0)).toBe("Good");
    expect(newOptionName(1)).toBe("Better");
    expect(newOptionName(2)).toBe("Best");
  });
});

describe("estimate summaries for the lead and job panels (Task 10)", () => {
  const JOB = "1d7a3c1e-2f4b-4c6d-9e8f-0a1b2c3d4e5f";
  // A draft that says exactly what version 1 (versionTables) says.
  const tables = (over: Row = {}, lines: Row[] = [lineRow("o1", 0, { unit_cost_cents: 100, markup_bps: 2000, cost_code_id: CODE })]) => ({
    ...versionTables(),
    estimates: [{ id: ID, lead_id: ID2, job_id: JOB, title: "Kitchen", exclusions: "Paint", notes: null, draft_saved_at: STAMP, ...over }],
    estimate_sections: [{ id: "s1", estimate_id: ID, name: "Demo", sort: 0, recommended_option_id: "o1" }],
    estimate_options: [{ id: "o1", section_id: "s1", name: "Standard", sort: 0 }],
    estimate_lines: lines,
  });

  it("gives the latest version; a draft that says the same has no changes, whatever its stamp", async () => {
    const { ctx } = fakeCtx(tables({ draft_saved_at: "2026-12-20T10:00:00.000Z" }));
    expect(await estimateSummaryForLead(ctx, ID2)).toMatchObject({ estimateId: ID, leadId: ID2, draftChanged: false, latest: { number: 1, priceCents: 120, costCents: 100 } });
  });
  it("a draft that says something else has changes", async () => {
    const { ctx } = fakeCtx(tables({ notes: "Call first" }));
    expect((await estimateSummaryForLead(ctx, ID2))?.draftChanged).toBe(true);
  });
  it("no version yet: latest is null and a draft with lines counts as changed; with no line it doesn't", async () => {
    const noVersion = fakeCtx({ ...tables(), estimate_versions: [] });
    expect(await estimateSummaryForLead(noVersion.ctx, ID2)).toMatchObject({ latest: null, draftChanged: true });
    const empty = fakeCtx({ ...tables({}, []), estimate_versions: [] });
    expect((await estimateSummaryForLead(empty.ctx, ID2))?.draftChanged).toBe(false);
  });
  it("no estimate, or a bad id: null, and a bad id asks nothing", async () => {
    const none = fakeCtx({ estimates: [] });
    expect(await estimateSummaryForLead(none.ctx, ID2)).toBeNull();
    const bad = fakeCtx({ estimates: [] });
    expect(await estimateSummaryForLead(bad.ctx, "not-an-id")).toBeNull();
    expect(bad.requests).toHaveLength(0);
  });
  it("the job's estimate is found by the job", async () => {
    const { ctx } = fakeCtx(tables());
    expect(await estimateSummaryForJob(ctx, JOB)).toMatchObject({ leadId: ID2, latest: { number: 1 } });
  });
  it("the job panel's summary never reads the draft or the version's lines, which it doesn't show", async () => {
    const { ctx, requests } = fakeCtx(tables());
    await estimateSummaryForJob(ctx, JOB);
    expect(requests.map((r) => r.table)).toEqual(["estimates", "estimate_versions"]);
  });
});

describe("builder helpers (final review fixes)", () => {
  it("client keys never count as a change and are never posted", () => {
    const keyed = withClientKeys(kitchen());
    expect(draftsEqual(keyed, kitchen())).toBe(true);
    expect(JSON.stringify(canonicalDraft(keyed))).not.toContain("clientKey");
    const keys = keyed.sections.flatMap((s) => [s.clientKey, ...s.options.flatMap((o) => o.lines.map((l) => l.clientKey))]);
    expect(keys.every((k) => typeof k === "string" && k !== "")).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("a draft differs from a version as the database's comparison does: no lines is never a change", () => {
    const draft = kitchen();
    expect(draftDiffersFromVersion(draft, kitchen())).toBe(false);
    expect(draftDiffersFromVersion({ ...draft, notes: "Call first" }, kitchen())).toBe(true);
    expect(draftDiffersFromVersion(draft, null)).toBe(true);
    const empty: Draft = { ...draft, sections: draft.sections.map((s) => ({ ...s, options: s.options.map((o) => ({ ...o, lines: [] })) })) };
    expect(draftDiffersFromVersion(empty, kitchen())).toBe(false);
    expect(draftDiffersFromVersion(empty, null)).toBe(false);
  });
  it("whole dollars drop zero cents only", () => {
    expect(formatWholeCents(1370000)).toBe("$13,700");
    expect(formatWholeCents(1370050)).toBe("$13,700.50");
    expect(formatWholeCents(-35000)).toBe("-$350");
  });
  it("edited time reads in minutes within the hour, and null after it", () => {
    const now = "2026-12-14T15:00:00.000Z";
    expect(editedAgoText("2026-12-14T14:59:40Z", now)).toBe("just now");
    expect(editedAgoText("2026-12-14T14:56:00+00:00", now)).toBe("4 min ago");
    expect(editedAgoText("2026-12-14T14:00:00Z", now)).toBeNull();
    expect(editedAgoText("not a time", now)).toBeNull();
  });
});

describe("renameTemplate (final review I-9: templates are edited in the library)", () => {
  it("keeps the template's sections and changes its name and trade, read back", async () => {
    const draft = draftSchema.parse(kitchen());
    const row = { id: ID, name: "Kitchen mid-range", trade: "Carpentry", body: bodyJson(draft.sections) };
    const { ctx, rpcCalls } = fakeCtx({ estimate_templates: [row] }, () => ({ data: ID }));
    await expect(renameTemplate(ctx, ID, " Kitchen mid-range ", "Carpentry")).resolves.toBe(ID);
    expect(rpcCalls[0]?.name).toBe("save_estimate_template");
    expect(rpcCalls[0]?.args.p_id).toBe(ID);
    expect(rpcCalls[0]?.args.p_name).toBe("Kitchen mid-range");
    expect(JSON.stringify(rpcCalls[0]?.args.p_body)).toBe(JSON.stringify(row.body));
  });
  it("a template that is gone says so and saves nothing", async () => {
    const { ctx, rpcCalls } = fakeCtx({ estimate_templates: [] }, () => ({ data: ID }));
    await expect(renameTemplate(ctx, ID, "Kitchen", "")).rejects.toThrow("That template no longer exists. Reload the page.");
    expect(rpcCalls).toHaveLength(0);
  });
});

describe("draftOnReload (what the builder shows when the database's draft changes)", () => {
  const stored = kitchen();
  const typed = { ...kitchen(), title: "Typed after Save" };
  it("keeps the screen when it already says what is stored", () => {
    expect(draftOnReload(withClientKeys(stored), stored, null)).toBe("keep");
  });
  it("keeps edits typed after this screen's own save (the stored draft is what it posted)", () => {
    expect(draftOnReload(typed, stored, stored)).toBe("keep");
  });
  it("takes the stored draft when it is someone else's, or not what was posted", () => {
    expect(draftOnReload(typed, stored, null)).toBe("take");
    expect(draftOnReload(typed, stored, { ...kitchen(), notes: "Something else" })).toBe("take");
  });
});
