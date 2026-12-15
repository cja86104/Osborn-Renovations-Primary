import { describe, expect, it } from "vitest";
import type { ServerCtx } from "~/lib/auth/session.server";
import { parseDollarsToCents, parseMarkupToBps, parseQuantityToMilli } from "~/lib/cost-library";
import {
  LibraryError,
  assemblySchema,
  costCodeSchema,
  costItemSchema,
  currentLaborRates,
  deleteTemplate,
  ilikeAny,
  itemNamesById,
  libraryErrorFor,
  likePattern,
  listAllCostCodes,
  listLibrary,
  saveAssembly,
  saveCostCode,
  saveCostItem,
  setAssemblyArchived,
  setCostCodeArchived,
  setCostItemArchived,
} from "~/lib/cost-library.server";

const ID = "8d7a3c1e-2f4b-4c6d-9e8f-0a1b2c3d4e5f";
const issues = (schema: { safeParse: (v: unknown) => { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } } }, input: unknown) => {
  const result = schema.safeParse(input);
  return result.success ? [] : (result.error?.issues ?? []).map((i) => `${i.path.join(".")}: ${i.message}`);
};

describe("parseDollarsToCents", () => {
  it("reads dollars typed any usual way", () => {
    expect(parseDollarsToCents("1,234.50")).toBe(123450);
    expect(parseDollarsToCents("$1,234.50")).toBe(123450);
    expect(parseDollarsToCents(" $ 12 ")).toBe(1200);
    expect(parseDollarsToCents("0.05")).toBe(5);
    expect(parseDollarsToCents("3.9")).toBe(390);
    expect(parseDollarsToCents("1000000")).toBe(100_000_000);
    expect(parseDollarsToCents(".5")).toBe(50);
    expect(parseDollarsToCents("007")).toBe(700);
    expect(parseDollarsToCents("0")).toBe(0);
  });
  it("refuses the odd ones", () => {
    expect(parseDollarsToCents("-0")).toBeNull();
    expect(parseDollarsToCents("1.")).toBeNull();
    expect(parseDollarsToCents("1 2")).toBeNull();
    expect(parseDollarsToCents("1 000")).toBeNull();
    expect(parseDollarsToCents("0,001")).toBeNull();
    expect(parseDollarsToCents("00,000")).toBeNull();
    expect(parseDollarsToCents("9".repeat(30))).toBeNull();
    expect(parseDollarsToCents("9".repeat(400))).toBeNull();
    expect(parseDollarsToCents("１２")).toBeNull();
    expect(parseDollarsToCents(".")).toBeNull();
  });
  it("refuses more than two decimals, junk, negatives and too large", () => {
    expect(parseDollarsToCents("1.234")).toBeNull();
    expect(parseDollarsToCents("abc")).toBeNull();
    expect(parseDollarsToCents("1,23")).toBeNull();
    expect(parseDollarsToCents("-5")).toBeNull();
    expect(parseDollarsToCents("1000000.01")).toBeNull();
    expect(parseDollarsToCents("")).toBeNull();
  });
});

describe("parseQuantityToMilli", () => {
  it("reads up to three decimals", () => {
    expect(parseQuantityToMilli("12.5")).toBe(12500);
    expect(parseQuantityToMilli("1,000")).toBe(1_000_000);
    expect(parseQuantityToMilli("0.001")).toBe(1);
    expect(parseQuantityToMilli("1000000")).toBe(1_000_000_000);
  });
  it("refuses a fourth decimal, junk and too large", () => {
    expect(parseQuantityToMilli("1.2345")).toBeNull();
    expect(parseQuantityToMilli("x")).toBeNull();
    expect(parseQuantityToMilli("1000000.001")).toBeNull();
    expect(parseQuantityToMilli("-1")).toBeNull();
  });
});

describe("parseMarkupToBps", () => {
  it("reads percent with or without the sign", () => {
    expect(parseMarkupToBps("25%")).toBe(2500);
    expect(parseMarkupToBps("25")).toBe(2500);
    expect(parseMarkupToBps("12.25")).toBe(1225);
    expect(parseMarkupToBps(" 0 % ")).toBe(0);
    expect(parseMarkupToBps("500")).toBe(50_000);
  });
  it("refuses a third decimal, junk and too large", () => {
    expect(parseMarkupToBps("12.255")).toBeNull();
    expect(parseMarkupToBps("500.01")).toBeNull();
    expect(parseMarkupToBps("-1")).toBeNull();
    expect(parseMarkupToBps("abc")).toBeNull();
  });
});

describe("costCodeSchema", () => {
  it("trims and accepts a code and name", () => {
    const r = costCodeSchema.parse({ code: " 06-100 ", name: " Framing " });
    expect(r).toEqual({ code: "06-100", name: "Framing", description: null });
  });
  it("takes what goes in it, trimmed; empty is none; 500 characters at most, counted as characters (0036)", () => {
    expect(costCodeSchema.parse({ code: "09-30", name: "Tile", description: "  Tile, setting materials \r\n" }).description).toBe(
      "Tile, setting materials",
    );
    expect(costCodeSchema.parse({ code: "09-30", name: "Tile", description: "   " }).description).toBeNull();
    expect(costCodeSchema.parse({ code: "09-30", name: "Tile", description: "😀".repeat(500) }).description).toHaveLength(1000);
    expect(issues(costCodeSchema, { code: "09-30", name: "Tile", description: "x".repeat(501) })).toContain(
      "description: Use 500 characters or fewer.",
    );
  });
  it("checks lengths", () => {
    expect(issues(costCodeSchema, { code: "", name: "x" })).toContain("code: Give it a code.");
    expect(issues(costCodeSchema, { code: "x".repeat(21), name: "x" })).toContain("code: Use 20 characters or fewer.");
    expect(issues(costCodeSchema, { code: "A", name: "  " })).toContain("name: Give it a name.");
    expect(issues(costCodeSchema, { code: "A", name: "x".repeat(121) })).toContain("name: Use 120 characters or fewer.");
  });
});

const item = { kind: "material", name: "2x4 stud", description: "", unit: "each", unitCost: "$3.89", markup: "", costCodeId: ID, trade: "", laborRole: "" };

describe("costItemSchema", () => {
  it("turns typed values into stored ones", () => {
    expect(costItemSchema.parse({ ...item, markup: "25%", trade: "Framing" })).toEqual({
      kind: "material",
      name: "2x4 stud",
      description: null,
      unit: "each",
      unitCostCents: 389,
      markupBps: 2500,
      costCodeId: ID,
      trade: "Framing",
      laborRole: null,
    });
  });
  it("blank markup means the company default (null)", () => {
    expect(costItemSchema.parse(item).markupBps).toBeNull();
  });
  it("gives field messages", () => {
    expect(issues(costItemSchema, { ...item, name: " " })).toContain("name: Give it a name.");
    expect(issues(costItemSchema, { ...item, description: "x".repeat(501) })).toContain("description: Use 500 characters or fewer.");
    expect(issues(costItemSchema, { ...item, unitCost: "1.234" })).toContain("unitCost: Use dollars and cents, like 12.50.");
    expect(issues(costItemSchema, { ...item, unitCost: "" })).toContain("unitCost: Enter the cost per unit.");
    expect(issues(costItemSchema, { ...item, unitCost: "-1" })).toContain("unitCost: A cost can't be negative.");
    expect(issues(costItemSchema, { ...item, unitCost: "1000000.01" })).toContain("unitCost: Use $1,000,000.00 or less.");
    expect(issues(costItemSchema, { ...item, markup: "500.5" })).toContain("markup: Use 500% or less.");
    expect(issues(costItemSchema, { ...item, markup: "1.234" })).toContain("markup: Use a percent with up to 2 decimals, like 12.25.");
    expect(issues(costItemSchema, { ...item, markup: "-1" })).toContain("markup: A markup can't be negative.");
    expect(issues(costItemSchema, { ...item, kind: "nope" })).toContain("kind: Choose a kind.");
    expect(issues(costItemSchema, { ...item, unit: "nope" })).toContain("unit: Choose a unit.");
    expect(issues(costItemSchema, { ...item, costCodeId: "abc" })).toContain("costCodeId: Pick a cost code.");
    expect(issues(costItemSchema, { ...item, costCodeId: "" })).toContain("costCodeId: Pick a cost code.");
  });
  it("labor priced from a rate is hourly labor only", () => {
    const labor = { ...item, kind: "labor", unit: "day", laborRole: "crew" };
    expect(issues(costItemSchema, labor)).toContain("laborRole: Labor priced from a rate is per hour.");
    expect(issues(costItemSchema, { ...labor, unit: "hour" })).toEqual([]);
    expect(issues(costItemSchema, { ...item, laborRole: "crew" })).toContain("laborRole: Only labor can be priced from a rate.");
    expect(issues(costItemSchema, { ...item, kind: "labor", unit: "hour", laborRole: "homeowner" })).toContain("laborRole: Choose a role.");
  });
});

const assembly = { name: "Wall", description: " ", unit: "linear_ft", trade: "", items: [{ costItemId: ID, quantity: "0.5" }] };

describe("assemblySchema", () => {
  it("turns typed quantities into milli", () => {
    expect(assemblySchema.parse(assembly)).toEqual({
      name: "Wall",
      description: null,
      unit: "linear_ft",
      trade: null,
      items: [{ costItemId: ID, qtyPerUnitMilli: 500 }],
    });
  });
  it("needs 1 to 2,000 items and valid quantities", () => {
    expect(issues(assemblySchema, { ...assembly, items: [] })).toContain("items: Add at least one item.");
    const many = Array.from({ length: 2001 }, () => ({ costItemId: ID, quantity: "1" }));
    expect(issues(assemblySchema, { ...assembly, items: many })).toContain("items: An assembly holds up to 2,000 items.");
    expect(issues(assemblySchema, { ...assembly, items: [{ costItemId: ID, quantity: "0" }] })).toContain(
      "items.0.quantity: Use a quantity above zero.",
    );
    expect(issues(assemblySchema, { ...assembly, items: [{ costItemId: ID, quantity: "1.2345" }] })).toContain(
      "items.0.quantity: Use up to 3 decimals, like 12.5.",
    );
    expect(issues(assemblySchema, { ...assembly, items: [{ costItemId: ID, quantity: "1000001" }] })).toContain(
      "items.0.quantity: Use 1,000,000 or less.",
    );
    expect(issues(assemblySchema, { ...assembly, items: [{ costItemId: "", quantity: "1" }] })).toContain("items.0.costItemId: Choose an item.");
    expect(issues(assemblySchema, { ...assembly, name: "" })).toContain("name: Give it a name.");
  });
});

describe("libraryErrorFor", () => {
  it("maps what the database says", () => {
    expect(libraryErrorFor({ code: "23505", message: "dup" })?.message).toBe("That code is already used.");
    expect(libraryErrorFor({ code: "22023", message: "That item is archived or gone" })?.message).toBe(
      "That item is archived. Restore it or pick another.",
    );
    expect(libraryErrorFor({ code: "42501", message: "x" })?.message).toBe("Only owner or office can work with the cost library.");
    expect(libraryErrorFor({ code: "P0002", message: "x" })?.message).toBe("That one is gone. Reload the page.");
    expect(libraryErrorFor({ code: "23514", message: "x" })?.message).toBe("Check the form: something in it can't be saved.");
    expect(libraryErrorFor({ code: "22023", message: "Pick a cost code." })?.message).toBe("Pick a cost code.");
    for (const code of ["40001", "40P01", "55P03"]) expect(libraryErrorFor({ code, message: "x" })?.message).toBe("Someone else changed this. Reload and try again.");
    expect(libraryErrorFor({ code: "23503", message: "x" })?.message).toBe("That code, item or assembly is gone. Reload the page.");
    expect(libraryErrorFor({ code: "XX000", message: "x" })).toBeNull();
  });
  it("names a missing kind, unit, cost or quantity (branch review M-4)", () => {
    expect(libraryErrorFor({ code: "22023", message: "Kind is required" })?.message).toBe("Choose a kind.");
    expect(libraryErrorFor({ code: "22023", message: "Unit is required" })?.message).toBe("Choose a unit.");
    expect(libraryErrorFor({ code: "22023", message: "Unit cost is required" })?.message).toBe("Enter a unit cost.");
    expect(libraryErrorFor({ code: "22023", message: "Quantity is required" })?.message).toBe("Enter a quantity for each item.");
  });
});

describe("likePattern", () => {
  it("escapes wildcards and the escape character", () => {
    expect(likePattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });
  it("turns * (a PostgREST wildcard) into a space", () => {
    expect(likePattern("2*4")).toBe("%2 4%");
  });
  it("quotes the value inside the or() filter so commas, brackets and quotes can't break out", () => {
    expect(ilikeAny(["name", "description"], 'a,b)"x')).toEqual(['name.ilike."%a,b)\\"x%"', 'description.ilike."%a,b)\\"x%"']);
  });
});

/** A stand-in client whose calls answer from a script. */
function fakeCtx(rpc: { data: unknown; error: { code: string; message: string } | null }, row: unknown): ServerCtx {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: () => Promise.resolve({ data: row, error: null }),
  };
  const supabase = { rpc: () => Promise.resolve(rpc), from: () => query };
  return { supabase } as unknown as ServerCtx;
}

describe("read-back", () => {
  it("saveCostCode returns the id when the row matches", async () => {
    const ctx = fakeCtx({ data: ID, error: null }, { code: "A1", name: "Framing", description: null });
    await expect(saveCostCode(ctx, null, { code: "A1", name: "Framing", description: null })).resolves.toBe(ID);
  });
  it("saveCostCode sends what goes in it and checks it was saved (0036)", async () => {
    const saved = fakeCtx({ data: ID, error: null }, { code: "A1", name: "Framing", description: "Lumber, framing labor" });
    await expect(saveCostCode(saved, null, { code: "A1", name: "Framing", description: "Lumber, framing labor" })).resolves.toBe(ID);
    const lost = fakeCtx({ data: ID, error: null }, { code: "A1", name: "Framing", description: null });
    await expect(saveCostCode(lost, null, { code: "A1", name: "Framing", description: "Lumber, framing labor" })).rejects.toThrow(
      "Nothing was saved. Try again.",
    );
  });
  it("saveCostCode says nothing was saved when the row differs", async () => {
    const ctx = fakeCtx({ data: ID, error: null }, { code: "A1", name: "Other" });
    await expect(saveCostCode(ctx, null, { code: "A1", name: "Framing", description: null })).rejects.toThrow("Nothing was saved. Try again.");
  });
  it("saveCostCode turns a duplicate into a LibraryError", async () => {
    const ctx = fakeCtx({ data: null, error: { code: "23505", message: "dup" } }, null);
    await expect(saveCostCode(ctx, null, { code: "A1", name: "x", description: null })).rejects.toBeInstanceOf(LibraryError);
  });
  it("setCostCodeArchived checks the archive state", async () => {
    await expect(setCostCodeArchived(fakeCtx({ data: null, error: null }, { archived_at: null }), ID, true)).rejects.toThrow(
      "Nothing was saved. Try again.",
    );
    await expect(
      setCostCodeArchived(fakeCtx({ data: null, error: null }, { archived_at: "2026-12-14T00:00:00Z" }), ID, true),
    ).resolves.toBeUndefined();
  });
});

type Call = [string, ...unknown[]];
type Answer = { data: unknown; error?: { code: string; message: string } | null; count?: number | null };

/** A stand-in client: every query records its calls, and `answer` says what the awaited query returns. */
function scriptedCtx(
  answer: (table: string, calls: Call[]) => Answer,
  rpc: Answer = { data: ID },
): { ctx: ServerCtx; queries: { table: string; calls: Call[] }[] } {
  const queries: { table: string; calls: Call[] }[] = [];
  const from = (table: string) => {
    const calls: Call[] = [];
    queries.push({ table, calls });
    const builder: Record<string, unknown> = {};
    for (const method of ["select", "eq", "in", "is", "not", "or", "order", "limit", "range"]) {
      builder[method] = (...args: unknown[]) => {
        calls.push([method, ...args]);
        return builder;
      };
    }
    builder.maybeSingle = () => {
      const a = answer(table, calls);
      return Promise.resolve({ data: a.data, error: a.error ?? null });
    };
    builder.then = (resolve: (value: unknown) => unknown) => {
      const a = answer(table, calls);
      return Promise.resolve({ data: a.data, error: a.error ?? null, count: a.count ?? null }).then(resolve);
    };
    return builder;
  };
  const supabase = { from, rpc: () => Promise.resolve({ data: rpc.data, error: rpc.error ?? null }) };
  return { ctx: { supabase } as unknown as ServerCtx, queries };
}

const codeRow = (n: number) => ({ id: `c${String(n)}`, code: `C${String(n)}`, name: "Code", archived_at: null });
const itemRow = (over: Record<string, unknown> = {}) => ({
  id: "i1",
  kind: "material",
  name: "Stud",
  description: null,
  unit: "each",
  unit_cost_cents: 389,
  markup_bps: null,
  cost_code_id: ID,
  trade: null,
  labor_role: null,
  archived_at: null,
  ...over,
});
const callsOf = (queries: { table: string; calls: Call[] }[], table: string) => queries.filter((q) => q.table === table).map((q) => q.calls);

describe("listLibrary", () => {
  it("asks for at most 500 per list with an exact count and says when it cut the list", async () => {
    const { ctx, queries } = scriptedCtx((table) => {
      if (table === "cost_codes") return { data: [codeRow(1)], count: 1 };
      if (table === "cost_items") return { data: [itemRow()], count: 1234 };
      if (table === "assemblies") return { data: [], count: 0 };
      return { data: [], count: 0 };
    });
    const library = await listLibrary(ctx);
    expect(library.items).toMatchObject({ total: 1234, truncated: true });
    expect(library.items.rows).toHaveLength(1);
    expect(library.costCodes).toMatchObject({ total: 1, truncated: false });
    for (const table of ["cost_codes", "cost_items", "assemblies"]) {
      const [calls] = callsOf(queries, table);
      expect(calls).toContainEqual(["limit", 500]);
      expect(calls).toContainEqual(["select", expect.any(String), { count: "exact" }]);
    }
  });

  it("reads assembly items in a separate paged query and checks the count", async () => {
    const itemsOf = (from: number, n: number) =>
      Array.from({ length: n }, (_, k) => ({ assembly_id: "a1", cost_item_id: ID, qty_per_unit_milli: 1000, sort: from + k }));
    const { ctx, queries } = scriptedCtx((table, calls) => {
      if (table === "assemblies") return { data: [{ id: "a1", name: "Wall", description: null, unit: "each", trade: null, archived_at: null }], count: 1 };
      if (table === "assembly_items") {
        const range = calls.find((c) => c[0] === "range");
        return range?.[1] === 0 ? { data: itemsOf(0, 1000), count: 1500 } : { data: itemsOf(1000, 500), count: 1500 };
      }
      return { data: [], count: 0 };
    });
    const library = await listLibrary(ctx);
    expect(library.assemblies.rows[0]?.items).toHaveLength(1500);
    expect(callsOf(queries, "assembly_items").map((c) => c.find((x) => x[0] === "range"))).toEqual([["range", 0, 999], ["range", 1000, 1999]]);
    expect(callsOf(queries, "assembly_items")[0]).toContainEqual(["in", "assembly_id", ["a1"]]);
  });

  it("makes no extra request when the rows read equal the count exactly at a page boundary", async () => {
    const rows = Array.from({ length: 1000 }, (_, k) => ({ assembly_id: "a1", cost_item_id: ID, qty_per_unit_milli: 1000, sort: k }));
    const { ctx, queries } = scriptedCtx((table) => {
      if (table === "assemblies") return { data: [{ id: "a1", name: "Wall", description: null, unit: "each", trade: null, archived_at: null }], count: 1 };
      if (table === "assembly_items") return { data: rows, count: 1000 };
      return { data: [], count: 0 };
    });
    const library = await listLibrary(ctx);
    expect(library.assemblies.rows[0]?.items).toHaveLength(1000);
    expect(callsOf(queries, "assembly_items")).toHaveLength(1);
  });

  it("refuses a short read of assembly items", async () => {
    const { ctx } = scriptedCtx((table) => {
      if (table === "assemblies") return { data: [{ id: "a1", name: "Wall", description: null, unit: "each", trade: null, archived_at: null }], count: 1 };
      if (table === "assembly_items") return { data: [{ assembly_id: "a1", cost_item_id: ID, qty_per_unit_milli: 1, sort: 0 }], count: 3 };
      return { data: [], count: 0 };
    });
    await expect(listLibrary(ctx)).rejects.toThrow("Assembly items read 1 of 3");
  });

  it("builds the exact search filters, with codes capped", async () => {
    const { ctx, queries } = scriptedCtx((table, calls) => {
      if (table === "cost_codes" && calls.some((c) => c[0] === "limit" && c[1] === 101)) return { data: [{ id: "c1" }, { id: "c2" }] };
      return { data: [], count: 0 };
    });
    await listLibrary(ctx, { search: 'a,b)*"_', trade: "Roofing", kind: "labor", archived: true });
    const items = callsOf(queries, "cost_items")[0] ?? [];
    expect(items).toContainEqual([
      "or",
      'name.ilike."%a,b) \\"\\\\_%",description.ilike."%a,b) \\"\\\\_%",cost_code_id.in.(c1,c2)',
    ]);
    expect(items).toContainEqual(["eq", "trade", "Roofing"]);
    expect(items).toContainEqual(["eq", "kind", "labor"]);
    expect(items).toContainEqual(["not", "archived_at", "is", null]);
    const lookup = callsOf(queries, "cost_codes")[0] ?? [];
    expect(lookup).toContainEqual(["limit", 101]);
  });

  it("marks items truncated when more than 100 codes match the search", async () => {
    const { ctx, queries } = scriptedCtx((table, calls) => {
      if (table === "cost_codes" && calls.some((c) => c[0] === "limit" && c[1] === 101)) return { data: Array.from({ length: 101 }, (_, n) => ({ id: `c${String(n)}` })) };
      return { data: [], count: 0 };
    });
    const library = await listLibrary(ctx, { search: "framing" });
    expect(library.items.truncated).toBe(true);
    const filter = callsOf(queries, "cost_items")[0]?.find((c) => c[0] === "or")?.[1];
    expect(String(filter).split("cost_code_id.in.(")[1]?.split(",")).toHaveLength(100);
  });

  it("a blank or star-only search adds no filter", async () => {
    const { ctx, queries } = scriptedCtx(() => ({ data: [], count: 0 }));
    await listLibrary(ctx, { search: " * " });
    expect(callsOf(queries, "cost_items")[0]?.some((c) => c[0] === "or")).toBe(false);
  });
});

describe("read-back of items and assemblies", () => {
  const input = {
    kind: "material" as const,
    name: "Stud",
    description: null,
    unit: "each" as const,
    unitCostCents: 389,
    markupBps: null,
    costCodeId: ID,
    trade: null,
    laborRole: null,
  };
  it("saveCostItem accepts a matching row", async () => {
    const { ctx } = scriptedCtx(() => ({ data: itemRow() }));
    await expect(saveCostItem(ctx, null, input)).resolves.toBe(ID);
  });
  it("saveCostItem refuses a row where markup came back 0 instead of null", async () => {
    const { ctx } = scriptedCtx(() => ({ data: itemRow({ markup_bps: 0 }) }));
    await expect(saveCostItem(ctx, null, input)).rejects.toThrow("Nothing was saved. Try again.");
  });
  const assembly = {
    name: "Wall",
    description: null,
    unit: "each" as const,
    trade: null,
    items: [
      { costItemId: "a", qtyPerUnitMilli: 1 },
      { costItemId: "b", qtyPerUnitMilli: 2 },
    ],
  };
  const head = { name: "Wall", description: null, unit: "each", trade: null };
  it("saveAssembly checks items in order", async () => {
    const rows = (order: string[]) => order.map((id, sort) => ({ cost_item_id: id, qty_per_unit_milli: id === "a" ? 1 : 2, sort }));
    const good = scriptedCtx((table) => (table === "assemblies" ? { data: head } : { data: rows(["a", "b"]) }));
    await expect(saveAssembly(good.ctx, null, assembly)).resolves.toBe(ID);
    const swapped = scriptedCtx((table) => (table === "assemblies" ? { data: head } : { data: rows(["b", "a"]) }));
    await expect(saveAssembly(swapped.ctx, null, assembly)).rejects.toThrow("Nothing was saved. Try again.");
  });
});

describe("deleteTemplate", () => {
  it("passes a missing template (P0002) as 'gone'", async () => {
    const { ctx } = scriptedCtx(() => ({ data: null }), { data: null, error: { code: "P0002", message: "Template not found" } });
    await expect(deleteTemplate(ctx, ID)).rejects.toThrow("That one is gone. Reload the page.");
  });
  it("checks the row is gone", async () => {
    const { ctx } = scriptedCtx(() => ({ data: { id: ID } }), { data: null });
    await expect(deleteTemplate(ctx, ID)).rejects.toThrow("Nothing was saved. Try again.");
  });
});

describe("ids are lower case", () => {
  it("lowers a cost code id and an assembly item id, as Postgres returns them", () => {
    const code = costItemSchema.parse({ kind: "material", name: "x", unit: "each", unitCost: "1", costCodeId: ID.toUpperCase() });
    expect(code.costCodeId).toBe(ID);
    const asm = assemblySchema.parse({ name: "a", unit: "each", items: [{ costItemId: ID.toUpperCase(), quantity: "1" }] });
    expect(asm.items[0]?.costItemId).toBe(ID);
  });
});

describe("ids are checked before the database (branch review M-5)", () => {
  /** A client that records every call and answers each the same way. */
  function countingCtx(): { ctx: ServerCtx; calls: string[] } {
    const calls: string[] = [];
    const query: Record<string, unknown> = {};
    for (const method of ["select", "eq"]) query[method] = () => query;
    query.maybeSingle = () => Promise.resolve({ data: null, error: null });
    const supabase = {
      rpc: (name: string) => {
        calls.push(`rpc ${name}`);
        return Promise.resolve({ data: ID, error: null });
      },
      from: (table: string) => {
        calls.push(`from ${table}`);
        return query;
      },
    };
    return { ctx: { supabase } as unknown as ServerCtx, calls };
  }
  const item = { kind: "material" as const, name: "Stud", description: null, unit: "each" as const, unitCostCents: 389, markupBps: null, costCodeId: ID, trade: null, laborRole: null };
  const assembly = { name: "Wall", description: null, unit: "each" as const, trade: null, items: [{ costItemId: ID, qtyPerUnitMilli: 1 }] };

  it("a malformed id is refused as gone and nothing is sent", async () => {
    for (const bad of ["nope", "", `${ID}x`, "8d7a3c1e2f4b4c6d9e8f0a1b2c3d4e5f"]) {
      const { ctx, calls } = countingCtx();
      const gone = "That one is gone. Reload the page.";
      await expect(setCostCodeArchived(ctx, bad, true)).rejects.toThrow(gone);
      await expect(setCostItemArchived(ctx, bad, true)).rejects.toThrow(gone);
      await expect(setAssemblyArchived(ctx, bad, false)).rejects.toThrow(gone);
      await expect(deleteTemplate(ctx, bad)).rejects.toThrow(gone);
      await expect(saveCostCode(ctx, bad, { code: "A1", name: "Framing", description: null })).rejects.toThrow(gone);
      await expect(saveCostItem(ctx, bad, item)).rejects.toThrow(gone);
      await expect(saveAssembly(ctx, bad, assembly)).rejects.toThrow(gone);
      expect(calls).toEqual([]);
    }
  });

  it("an id in capitals or with spaces is sent as Postgres writes it", async () => {
    const ids: unknown[] = [];
    const query: Record<string, unknown> = {};
    query.select = () => query;
    query.eq = (_column: string, value: unknown) => (ids.push(value), query);
    query.maybeSingle = () => Promise.resolve({ data: { archived_at: "2026-12-14T00:00:00Z" }, error: null });
    const supabase = {
      rpc: (_name: string, args: { p_id: unknown }) => (ids.push(args.p_id), Promise.resolve({ data: null, error: null })),
      from: () => query,
    };
    await setCostItemArchived({ supabase } as unknown as ServerCtx, `  ${ID.toUpperCase()} `, true);
    expect(ids).toEqual([ID, ID]);
  });
});

describe("cost library screen helpers (Task 8)", () => {
  it("listAllCostCodes reads every code, current and archived, in pages and checks the count", async () => {
    const rows = (from: number, n: number) => Array.from({ length: n }, (_, k) => ({ ...codeRow(from + k), archived_at: k === 0 ? "2026-12-01T00:00:00Z" : null }));
    const { ctx, queries } = scriptedCtx((table, calls) => {
      const range = calls.find((c) => c[0] === "range");
      return range?.[1] === 0 ? { data: rows(0, 1000), count: 1200 } : { data: rows(1000, 200), count: 1200 };
    });
    const codes = await listAllCostCodes(ctx);
    expect(codes).toHaveLength(1200);
    expect(codes[0]).toMatchObject({ id: "c0", code: "C0", archivedAt: "2026-12-01T00:00:00Z" });
    const calls = callsOf(queries, "cost_codes");
    expect(calls.map((c) => c.find((x) => x[0] === "range"))).toEqual([["range", 0, 999], ["range", 1000, 1999]]);
    expect(calls[0]?.some((c) => c[0] === "is" || c[0] === "not")).toBe(false);
  });

  it("listAllCostCodes refuses a short read", async () => {
    const { ctx } = scriptedCtx(() => ({ data: [codeRow(1)], count: 2 }));
    await expect(listAllCostCodes(ctx)).rejects.toThrow("Cost codes read 1 of 2");
  });

  it("itemNamesById asks for the names in groups of 100 ids", async () => {
    const ids = Array.from({ length: 150 }, (_, k) => `8d7a3c1e-2f4b-4c6d-9e8f-${String(k).padStart(12, "0")}`);
    const { ctx, queries } = scriptedCtx((table, calls) => {
      const asked = calls.find((c) => c[0] === "in")?.[2] as string[] | undefined;
      return { data: (asked ?? []).map((id) => ({ id, name: `Item ${id.slice(-3)}` })) };
    });
    const names = await itemNamesById(ctx, [...ids, ids[0] ?? ""]);
    expect(names.size).toBe(150);
    expect(names.get(ids[149] ?? "")).toBe("Item 149");
    const calls = callsOf(queries, "cost_items");
    expect(calls).toHaveLength(2);
    expect((calls[0]?.find((c) => c[0] === "in")?.[2] as string[]).length).toBe(100);
  });

  it("itemNamesById makes no request for no ids", async () => {
    const { ctx, queries } = scriptedCtx(() => ({ data: [] }));
    expect((await itemNamesById(ctx, [])).size).toBe(0);
    expect(queries).toHaveLength(0);
  });

  it("currentLaborRates asks Postgres for each staff role's rate in force today", async () => {
    const asked: unknown[] = [];
    const supabase = {
      rpc: (name: string, args: { p_role: string }) => {
        asked.push([name, args.p_role]);
        return Promise.resolve({ data: args.p_role === "crew_lead" ? 6200 : null, error: null });
      },
    };
    const rates = await currentLaborRates({ supabase } as unknown as ServerCtx);
    expect(rates).toEqual({ owner: null, office: null, crew_lead: 6200, crew: null });
    expect(asked).toEqual([
      ["current_labor_rate_cents", "owner"],
      ["current_labor_rate_cents", "office"],
      ["current_labor_rate_cents", "crew_lead"],
      ["current_labor_rate_cents", "crew"],
    ]);
  });
});
