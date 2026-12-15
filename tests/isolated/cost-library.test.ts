// 0035 part 1 on a throwaway Postgres: the cost library (cost codes, items, assemblies and their items) and the
// current labor rate. Owner and office only, at every layer; every write goes through a function
// (plan docs/superpowers/plans/2026-12-14-phase-3a-estimating.md Task 2; spec 2026-12-14-phase-3a-estimating-design.md §5, §5.4).
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtures, sqlState } from "./support/fixtures";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
const fx = fixtures(database);

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await database().admin.query(
    "insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary, trades) values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878', array['Roofing', 'Plumbing'])",
  );
});
afterAll(async () => {
  await started?.stop();
});

type Item = Record<string, string | number | null>;

/** A run-unique code, so tests never collide on the case-insensitive unique code. */
function uniqueCode(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

async function returnedId(run: Promise<{ rows: { id: string | null }[] }>): Promise<string> {
  const { rows } = await run;
  const id = rows[0]?.id;
  if (id === undefined || id === null) throw new Error("no id returned");
  return id;
}

function saveCode(client: Client, id: string | null, code: string, name: string): Promise<string> {
  return returnedId(client.query<{ id: string | null }>("select public.save_cost_code(p_id => $1, p_code => $2, p_name => $3) as id", [id, code, name]));
}

let defaultCodeId: string | undefined;
/** Every item needs a cost code (0035): items saved here get one shared code unless the test names its own (or null). */
async function defaultCode(): Promise<string> {
  if (defaultCodeId !== undefined) return defaultCodeId;
  const { rows } = await database().admin.query<{ id: string }>("insert into public.cost_codes (code, name) values ('DEFAULT', 'Default code') returning id");
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("no cost code id returned");
  defaultCodeId = id;
  return id;
}

async function saveItem(client: Client, id: string | null, item: unknown): Promise<string> {
  const withCode = typeof item === "object" && item !== null && !Array.isArray(item) ? { cost_code_id: await defaultCode(), ...item } : item;
  return returnedId(client.query<{ id: string | null }>("select public.save_cost_item(p_id => $1, p_item => $2::jsonb) as id", [id, JSON.stringify(withCode)]));
}

function saveAssembly(client: Client, id: string | null, assembly: Item, items: unknown): Promise<string> {
  return returnedId(
    client.query<{ id: string | null }>("select public.save_assembly(p_id => $1, p_assembly => $2::jsonb, p_items => $3::jsonb) as id", [
      id,
      JSON.stringify(assembly),
      JSON.stringify(items),
    ]),
  );
}

const SHINGLES: Item = {
  kind: "material",
  name: "  Architectural shingles  ",
  description: " Bundle covers 33.3 sq ft \n",
  unit: "bundle",
  unit_cost_cents: 3895,
  markup_bps: 2500,
  trade: "Roofing",
  labor_role: null,
};
const ROOFER_HOURS: Item = {
  kind: "labor",
  name: "Roofer",
  description: null,
  unit: "hour",
  unit_cost_cents: 0,
  markup_bps: null,
  trade: "Roofing",
  labor_role: "crew",
};
const TEAR_OFF: Item = { name: "Tear-off and reroof", description: "", unit: "square", trade: "Roofing" };

async function row(table: string, id: string): Promise<Record<string, unknown>> {
  const { rows } = await database().admin.query<Record<string, unknown>>(`select * from public.${table} where id = $1`, [id]);
  const found = rows[0];
  if (found === undefined) throw new Error(`${table} ${id} not found`);
  return found;
}

async function assemblyLines(assemblyId: string): Promise<{ cost_item_id: string; qty_per_unit_milli: string; sort: number }[]> {
  const { rows } = await database().admin.query<{ cost_item_id: string; qty_per_unit_milli: string; sort: number }>(
    "select cost_item_id, qty_per_unit_milli, sort from public.assembly_items where assembly_id = $1 order by sort",
    [assemblyId],
  );
  return rows;
}

describe("cost library", () => {
  it("owner and office save codes, items and assemblies", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const office = await fx.as(await fx.person("office"));
    const code = uniqueCode("07");
    const codeId = await saveCode(owner, null, `  ${code} `, " Roofing ");
    expect(await row("cost_codes", codeId)).toMatchObject({ code, name: "Roofing", archived_at: null });
    await saveCode(office, codeId, code, "Roofing and gutters");
    expect(await row("cost_codes", codeId)).toMatchObject({ code, name: "Roofing and gutters" });

    const officeId = await fx.person("office");
    const shinglesId = await saveItem(await fx.as(officeId), null, { ...SHINGLES, cost_code_id: codeId });
    expect(await row("cost_items", shinglesId)).toMatchObject({
      kind: "material",
      name: "Architectural shingles",
      description: "Bundle covers 33.3 sq ft",
      unit: "bundle",
      unit_cost_cents: 3895,
      markup_bps: 2500,
      cost_code_id: codeId,
      trade: "Roofing",
      labor_role: null,
      archived_at: null,
      updated_by: officeId,
    });
    const rooferId = await saveItem(owner, null, ROOFER_HOURS);
    expect(await row("cost_items", rooferId)).toMatchObject({ kind: "labor", unit: "hour", markup_bps: null, labor_role: "crew" });
    // Editing sends the whole item: blank description and trade clear.
    await saveItem(office, shinglesId, { ...SHINGLES, description: " \n ", trade: " ", unit_cost_cents: 4100, markup_bps: null });
    expect(await row("cost_items", shinglesId)).toMatchObject({ description: null, trade: null, unit_cost_cents: 4100, markup_bps: null, cost_code_id: await defaultCode() });

    const assemblyId = await saveAssembly(office, null, TEAR_OFF, [
      { cost_item_id: shinglesId, qty_per_unit_milli: 3000 },
      { cost_item_id: rooferId, qty_per_unit_milli: 2500 },
    ]);
    expect(await row("assemblies", assemblyId)).toMatchObject({ name: "Tear-off and reroof", description: null, unit: "square", trade: "Roofing" });
    expect(await assemblyLines(assemblyId)).toEqual([
      { cost_item_id: shinglesId, qty_per_unit_milli: "3000", sort: 0 },
      { cost_item_id: rooferId, qty_per_unit_milli: "2500", sort: 1 },
    ]);
    // Saving again replaces the items: new order, one fewer.
    await saveAssembly(owner, assemblyId, { ...TEAR_OFF, name: "Reroof" }, [{ cost_item_id: rooferId, qty_per_unit_milli: 1250 }]);
    expect(await row("assemblies", assemblyId)).toMatchObject({ name: "Reroof" });
    expect(await assemblyLines(assemblyId)).toEqual([{ cost_item_id: rooferId, qty_per_unit_milli: "1250", sort: 0 }]);

    // Owner and office read the library.
    const { rows } = await office.query<{ n: number }>("select count(*)::int as n from public.cost_items where id = any($1)", [[shinglesId, rooferId]]);
    expect(rows[0]?.n).toBe(2);
    const lines = await owner.query<{ n: number }>("select count(*)::int as n from public.assembly_items where assembly_id = $1", [assemblyId]);
    expect(lines.rows[0]?.n).toBe(1);
  });

  it("crew lead, crew, sub and homeowner read none and call none", async () => {
    const office = await fx.as(await fx.person("office"));
    const codeId = await saveCode(office, null, uniqueCode("09"), "Finishes");
    const itemId = await saveItem(office, null, { ...SHINGLES, cost_code_id: codeId });
    const assemblyId = await saveAssembly(office, null, TEAR_OFF, [{ cost_item_id: itemId, qty_per_unit_milli: 1000 }]);
    for (const role of ["crew_lead", "crew", "sub", "homeowner"] as const) {
      const other = await fx.as(await fx.person(role));
      const counts: Record<string, number> = {};
      for (const table of ["cost_codes", "cost_items", "assemblies", "assembly_items"]) {
        const { rows } = await other.query<{ n: number }>(`select count(*)::int as n from public.${table}`);
        counts[table] = rows[0]?.n ?? -1;
      }
      expect({ role, counts }).toEqual({ role, counts: { cost_codes: 0, cost_items: 0, assemblies: 0, assembly_items: 0 } });
      const refused = {
        saveCode: await sqlState(saveCode(other, null, uniqueCode("X"), "Sneaky")),
        editCode: await sqlState(saveCode(other, codeId, uniqueCode("X"), "Sneaky")),
        archiveCode: await sqlState(other.query("select public.set_cost_code_archived(p_id => $1, p_archived => true)", [codeId])),
        saveItem: await sqlState(saveItem(other, null, SHINGLES)),
        editItem: await sqlState(saveItem(other, itemId, { ...SHINGLES, unit_cost_cents: 1 })),
        archiveItem: await sqlState(other.query("select public.set_cost_item_archived(p_id => $1, p_archived => true)", [itemId])),
        saveAssembly: await sqlState(saveAssembly(other, null, TEAR_OFF, [{ cost_item_id: itemId, qty_per_unit_milli: 1000 }])),
        editAssembly: await sqlState(saveAssembly(other, assemblyId, TEAR_OFF, [{ cost_item_id: itemId, qty_per_unit_milli: 9 }])),
        archiveAssembly: await sqlState(other.query("select public.set_assembly_archived(p_id => $1, p_archived => true)", [assemblyId])),
        laborRate: await sqlState(other.query("select public.current_labor_rate_cents(p_role => 'crew')")),
        insertItem: await sqlState(other.query("insert into public.cost_items (kind, name, unit, unit_cost_cents) values ('material', 'x', 'each', 1)")),
      };
      expect({ role, refused }).toEqual({
        role,
        refused: Object.fromEntries(Object.keys(refused).map((k) => [k, "42501"])),
      });
    }
    expect(await row("cost_items", itemId)).toMatchObject({ unit_cost_cents: 3895, archived_at: null });
    expect(await assemblyLines(assemblyId)).toEqual([{ cost_item_id: itemId, qty_per_unit_milli: "1000", sort: 0 }]);
  });

  it("a disabled owner or office person reads none and calls none", async () => {
    const office = await fx.as(await fx.person("office"));
    const itemId = await saveItem(office, null, SHINGLES);
    for (const role of ["owner", "office"] as const) {
      const disabled = await fx.as(await fx.person(role, { status: "disabled" }));
      const { rows } = await disabled.query<{ n: number }>("select count(*)::int as n from public.cost_items");
      expect({ role, n: rows[0]?.n }).toEqual({ role, n: 0 });
      expect({ role, state: await sqlState(saveItem(disabled, itemId, { ...SHINGLES, unit_cost_cents: 1 })) }).toEqual({ role, state: "42501" });
      expect({ role, state: await sqlState(disabled.query("select public.current_labor_rate_cents(p_role => 'crew')")) }).toEqual({
        role,
        state: "42501",
      });
    }
    expect(await row("cost_items", itemId)).toMatchObject({ unit_cost_cents: 3895 });
  });

  it("a refusal names the cost library", async () => {
    const crew = await fx.as(await fx.person("crew"));
    await expect(saveCode(crew, null, uniqueCode("m"), "Message")).rejects.toThrow("Only owner or office can work with the cost library.");
  });

  it("owner and office have no direct writes either", async () => {
    const office = await fx.as(await fx.person("office"));
    const itemId = await saveItem(office, null, SHINGLES);
    const assemblyId = await saveAssembly(office, null, TEAR_OFF, [{ cost_item_id: itemId, qty_per_unit_milli: 1000 }]);
    expect(await sqlState(office.query("insert into public.cost_codes (code, name) values ('Z1', 'Direct')"))).toBe("42501");
    expect(await sqlState(office.query("update public.cost_items set unit_cost_cents = 1 where id = $1", [itemId]))).toBe("42501");
    expect(await sqlState(office.query("delete from public.assembly_items where assembly_id = $1", [assemblyId]))).toBe("42501");
    expect(await sqlState(office.query("delete from public.assemblies where id = $1", [assemblyId]))).toBe("42501");
  });

  it("duplicate code (any case) is refused", async () => {
    const office = await fx.as(await fx.person("office"));
    const code = uniqueCode("dup");
    const first = await saveCode(office, null, code, "First");
    expect(await sqlState(saveCode(office, null, code.toUpperCase(), "Second"))).toBe("23505");
    const second = await saveCode(office, null, uniqueCode("dup"), "Second");
    expect(await sqlState(saveCode(office, second, ` ${code.toUpperCase()} `, "Second"))).toBe("23505");
    // Only A–Z are folded, whatever the database locale: accented capitals are their own code (as address_key, 0029).
    const tail = crypto.randomUUID().slice(0, 8);
    await saveCode(office, null, `ÉCLAIR-${tail}`, "Accented capital");
    await saveCode(office, null, `éclair-${tail}`, "Accented small");
    expect(await sqlState(saveCode(office, null, `ÉcLaIr-${tail}`, "Folds A–Z only"))).toBe("23505");
    const { rows } = await database().admin.query<{ folded: string }>("select public.ascii_lower('ABC-É-Ж-z') as folded");
    expect(rows[0]?.folded).toBe("abc-É-Ж-z");
    // An archived code still holds its code.
    await office.query("select public.set_cost_code_archived(p_id => $1, p_archived => true)", [first]);
    expect(await sqlState(saveCode(office, null, code, "Third"))).toBe("23505");
  });

  it("a labor item with a role must be priced per hour", async () => {
    const office = await fx.as(await fx.person("office"));
    expect(await sqlState(saveItem(office, null, { ...ROOFER_HOURS, unit: "day" }))).toBe("23514");
    expect(await sqlState(saveItem(office, null, { ...ROOFER_HOURS, kind: "material" }))).toBe("23514");
    // A labor item without a role may use any unit.
    await saveItem(office, null, { ...ROOFER_HOURS, unit: "day", labor_role: null });
    // Only staff roles have labor rates.
    expect(await sqlState(saveItem(office, null, { ...ROOFER_HOURS, labor_role: "sub" }))).toBe("22023");
    expect(await sqlState(saveItem(office, null, { ...ROOFER_HOURS, labor_role: "boss" }))).toBe("22023");
  });

  it("values outside the lists and bounds are refused", async () => {
    const office = await fx.as(await fx.person("office"));
    const cases: [string, unknown, string][] = [
      ["unknown kind", { ...SHINGLES, kind: "tool" }, "23514"],
      ["unknown unit", { ...SHINGLES, unit: "sq ft" }, "23514"],
      ["negative cost", { ...SHINGLES, unit_cost_cents: -1 }, "23514"],
      ["cost over the cap", { ...SHINGLES, unit_cost_cents: 100_000_001 }, "23514"],
      ["markup over the cap", { ...SHINGLES, markup_bps: 50_001 }, "23514"],
      ["negative markup", { ...SHINGLES, markup_bps: -1 }, "23514"],
      ["fractional cents", { ...SHINGLES, unit_cost_cents: 12.5 }, "22023"],
      ["cost as text", { ...SHINGLES, unit_cost_cents: "3895" }, "22023"],
      ["huge number", { ...SHINGLES, unit_cost_cents: 1e30 }, "22023"],
      ["missing cost (named, branch review M-4)", { ...SHINGLES, unit_cost_cents: null }, "22023"],
      ["name as number", { ...SHINGLES, name: 5 }, "22023"],
      ["blank name", { ...SHINGLES, name: " \n " }, "23514"],
      ["long name", { ...SHINGLES, name: "a".repeat(121) }, "23514"],
      ["long description", { ...SHINGLES, description: "a".repeat(501) }, "23514"],
      ["trade not in company trades", { ...SHINGLES, trade: "Electrical" }, "22023"],
      ["bad cost code id", { ...SHINGLES, cost_code_id: "not-a-uuid" }, "22023"],
      ["no cost code", { ...SHINGLES, cost_code_id: null }, "22023"],
      ["unknown cost code", { ...SHINGLES, cost_code_id: "00000000-0000-4000-8000-000000000000" }, "22023"],
      ["not an object", ["material"], "22023"],
      ["misspelt key", { ...SHINGLES, markup: 2500 }, "22023"],
    ];
    const results = [];
    for (const [label, item, expected] of cases) results.push({ label, state: await sqlState(saveItem(office, null, item)), expected });
    expect(results.map((r) => ({ label: r.label, state: r.state }))).toEqual(results.map((r) => ({ label: r.label, state: r.expected })));
    // Lengths are characters, not UTF-16 units.
    const emoji = await saveItem(office, null, { ...SHINGLES, name: "😀".repeat(120), description: "😀".repeat(500) });
    expect(await row("cost_items", emoji)).toMatchObject({ name: "😀".repeat(120) });
    expect(await sqlState(saveCode(office, null, "a".repeat(21), "Long"))).toBe("23514");
    expect(await sqlState(saveCode(office, null, " ", "Blank"))).toBe("23514");
    expect(await sqlState(saveCode(office, null, uniqueCode("n"), "a".repeat(121)))).toBe("23514");
    expect(await sqlState(saveItem(office, "00000000-0000-4000-8000-000000000000", SHINGLES))).toBe("P0002");
    expect(await sqlState(saveCode(office, "00000000-0000-4000-8000-000000000000", uniqueCode("n"), "Nobody"))).toBe("P0002");
  });

  it("an archived cost code can't be given to an item, but an item keeps the one it has", async () => {
    const office = await fx.as(await fx.person("office"));
    const codeId = await saveCode(office, null, uniqueCode("arc"), "Old code");
    const itemId = await saveItem(office, null, { ...SHINGLES, cost_code_id: codeId });
    await office.query("select public.set_cost_code_archived(p_id => $1, p_archived => true)", [codeId]);
    expect(await sqlState(saveItem(office, null, { ...SHINGLES, cost_code_id: codeId }))).toBe("22023");
    await saveItem(office, itemId, { ...SHINGLES, cost_code_id: codeId, unit_cost_cents: 4000 });
    expect(await row("cost_items", itemId)).toMatchObject({ cost_code_id: codeId, unit_cost_cents: 4000 });
  });

  it("an assembly can't include an archived item", async () => {
    const office = await fx.as(await fx.person("office"));
    const live = await saveItem(office, null, SHINGLES);
    const archived = await saveItem(office, null, ROOFER_HOURS);
    await office.query("select public.set_cost_item_archived(p_id => $1, p_archived => true)", [archived]);
    expect(
      await sqlState(
        saveAssembly(office, null, TEAR_OFF, [
          { cost_item_id: live, qty_per_unit_milli: 1000 },
          { cost_item_id: archived, qty_per_unit_milli: 1000 },
        ]),
      ),
    ).toBe("22023");
    const assemblyId = await saveAssembly(office, null, TEAR_OFF, [{ cost_item_id: live, qty_per_unit_milli: 1000 }]);
    expect(await sqlState(saveAssembly(office, assemblyId, TEAR_OFF, [{ cost_item_id: archived, qty_per_unit_milli: 1000 }]))).toBe("22023");
    expect(await assemblyLines(assemblyId)).toEqual([{ cost_item_id: live, qty_per_unit_milli: "1000", sort: 0 }]);
  });

  it("an item archived since it was put in an assembly may stay; it can't be added anew", async () => {
    const office = await fx.as(await fx.person("office"));
    const kept = await saveItem(office, null, SHINGLES);
    const other = await saveItem(office, null, ROOFER_HOURS);
    const assemblyId = await saveAssembly(office, null, TEAR_OFF, [{ cost_item_id: kept, qty_per_unit_milli: 1000 }]);
    const secondId = await saveAssembly(office, null, TEAR_OFF, [{ cost_item_id: other, qty_per_unit_milli: 1000 }]);
    await office.query("select public.set_cost_item_archived(p_id => $1, p_archived => true)", [kept]);
    // Renamed, quantity changed and moved down the list: the archived item stays.
    await saveAssembly(office, assemblyId, { ...TEAR_OFF, name: "Renamed" }, [
      { cost_item_id: other, qty_per_unit_milli: 500 },
      { cost_item_id: kept, qty_per_unit_milli: 2000 },
    ]);
    expect(await row("assemblies", assemblyId)).toMatchObject({ name: "Renamed" });
    expect(await assemblyLines(assemblyId)).toEqual([
      { cost_item_id: other, qty_per_unit_milli: "500", sort: 0 },
      { cost_item_id: kept, qty_per_unit_milli: "2000", sort: 1 },
    ]);
    // Another assembly that never held it can't take it.
    expect(
      await sqlState(
        saveAssembly(office, secondId, TEAR_OFF, [
          { cost_item_id: other, qty_per_unit_milli: 1000 },
          { cost_item_id: kept, qty_per_unit_milli: 1000 },
        ]),
      ),
    ).toBe("22023");
    // Once dropped from the assembly, it can't come back while archived.
    await saveAssembly(office, assemblyId, TEAR_OFF, [{ cost_item_id: other, qty_per_unit_milli: 500 }]);
    expect(await sqlState(saveAssembly(office, assemblyId, TEAR_OFF, [{ cost_item_id: kept, qty_per_unit_milli: 500 }]))).toBe("22023");
  });

  it("an unknown key is refused by name", async () => {
    const office = await fx.as(await fx.person("office"));
    const item = await saveItem(office, null, SHINGLES);
    await expect(saveItem(office, null, { ...SHINGLES, markup: 2500 })).rejects.toThrow('Unknown field "markup" in the item');
    await expect(saveAssembly(office, null, { ...TEAR_OFF, units: "square" }, [{ cost_item_id: item, qty_per_unit_milli: 1000 }])).rejects.toThrow(
      'Unknown field "units" in the assembly',
    );
    await expect(saveAssembly(office, null, TEAR_OFF, [{ cost_item_id: item, qty: 1000 }])).rejects.toThrow('Unknown field "qty" in an assembly item');
  });

  it("assembly items and fields are checked", async () => {
    const office = await fx.as(await fx.person("office"));
    const item = await saveItem(office, null, SHINGLES);
    const cases: [string, Item, unknown, string][] = [
      ["no items", TEAR_OFF, [], "22023"],
      ["items not a list", TEAR_OFF, { cost_item_id: item }, "22023"],
      ["zero quantity", TEAR_OFF, [{ cost_item_id: item, qty_per_unit_milli: 0 }], "23514"],
      ["quantity over the cap", TEAR_OFF, [{ cost_item_id: item, qty_per_unit_milli: 1_000_000_001 }], "23514"],
      ["fractional quantity", TEAR_OFF, [{ cost_item_id: item, qty_per_unit_milli: 1.5 }], "22023"],
      ["unknown item", TEAR_OFF, [{ cost_item_id: "00000000-0000-4000-8000-000000000000", qty_per_unit_milli: 1000 }], "22023"],
      ["bad item id", TEAR_OFF, [{ cost_item_id: 7, qty_per_unit_milli: 1000 }], "22023"],
      ["too many items", TEAR_OFF, Array.from({ length: 2001 }, () => ({ cost_item_id: item, qty_per_unit_milli: 1000 })), "22023"],
      ["unknown unit", { ...TEAR_OFF, unit: "acre" }, [{ cost_item_id: item, qty_per_unit_milli: 1000 }], "23514"],
      ["trade not in company trades", { ...TEAR_OFF, trade: "Electrical" }, [{ cost_item_id: item, qty_per_unit_milli: 1000 }], "22023"],
      ["long name", { ...TEAR_OFF, name: "a".repeat(121) }, [{ cost_item_id: item, qty_per_unit_milli: 1000 }], "23514"],
      ["misspelt assembly key", { ...TEAR_OFF, units: "square" }, [{ cost_item_id: item, qty_per_unit_milli: 1000 }], "22023"],
      ["misspelt item key", TEAR_OFF, [{ cost_item_id: item, qty: 1000 }], "22023"],
    ];
    const results = [];
    for (const [label, assembly, items, expected] of cases) results.push({ label, state: await sqlState(saveAssembly(office, null, assembly, items)), expected });
    expect(results.map((r) => ({ label: r.label, state: r.state }))).toEqual(results.map((r) => ({ label: r.label, state: r.expected })));
    expect(await sqlState(saveAssembly(office, "00000000-0000-4000-8000-000000000000", TEAR_OFF, [{ cost_item_id: item, qty_per_unit_milli: 1000 }]))).toBe(
      "P0002",
    );
  });

  it("a missing kind, unit, cost or quantity is named, not left to the column (branch review M-4)", async () => {
    const office = await fx.as(await fx.person("office"));
    const item = await saveItem(office, null, SHINGLES);
    const refusal = async (run: Promise<unknown>) => {
      try {
        await run;
        return null;
      } catch (error) {
        const e = error as { code?: string; message?: string };
        return { code: e.code, message: e.message };
      }
    };
    const without = (from: Item, key: string): Item => Object.fromEntries(Object.entries(from).filter(([k]) => k !== key));
    const noKind = without(SHINGLES, "kind");
    const noUnit = without(SHINGLES, "unit");
    const noCost = without(SHINGLES, "unit_cost_cents");
    expect(await refusal(saveItem(office, null, noKind))).toEqual({ code: "22023", message: "Kind is required" });
    expect(await refusal(saveItem(office, null, { ...SHINGLES, kind: null }))).toEqual({ code: "22023", message: "Kind is required" });
    expect(await refusal(saveItem(office, null, noUnit))).toEqual({ code: "22023", message: "Unit is required" });
    expect(await refusal(saveItem(office, null, { ...SHINGLES, unit: "  " }))).toEqual({ code: "22023", message: "Unit is required" });
    expect(await refusal(saveItem(office, null, noCost))).toEqual({ code: "22023", message: "Unit cost is required" });
    const assemblyNoUnit = without(TEAR_OFF, "unit");
    expect(await refusal(saveAssembly(office, null, assemblyNoUnit, [{ cost_item_id: item, qty_per_unit_milli: 1000 }]))).toEqual({
      code: "22023",
      message: "Unit is required",
    });
    expect(await refusal(saveAssembly(office, null, TEAR_OFF, [{ cost_item_id: item }]))).toEqual({ code: "22023", message: "Quantity is required" });
    expect(await refusal(saveAssembly(office, null, TEAR_OFF, [{ cost_item_id: item, qty_per_unit_milli: null }]))).toEqual({
      code: "22023",
      message: "Quantity is required",
    });
  });

  it("a trade later taken off the company list stays on what already has it", async () => {
    const office = await fx.as(await fx.person("office"));
    await database().admin.query("update public.company_settings set trades = array_append(trades, 'Siding')");
    const itemId = await saveItem(office, null, { ...SHINGLES, trade: "Siding" });
    const item = await saveItem(office, null, SHINGLES);
    const assemblyId = await saveAssembly(office, null, { ...TEAR_OFF, trade: "Siding" }, [{ cost_item_id: item, qty_per_unit_milli: 1000 }]);
    await database().admin.query("update public.company_settings set trades = array_remove(trades, 'Siding')");
    await saveItem(office, itemId, { ...SHINGLES, trade: "Siding", unit_cost_cents: 1 });
    await saveAssembly(office, assemblyId, { ...TEAR_OFF, trade: "Siding", name: "Siding job" }, [{ cost_item_id: item, qty_per_unit_milli: 1000 }]);
    expect(await row("cost_items", itemId)).toMatchObject({ trade: "Siding", unit_cost_cents: 1 });
    expect(await row("assemblies", assemblyId)).toMatchObject({ trade: "Siding", name: "Siding job" });
    expect(await sqlState(saveItem(office, null, { ...SHINGLES, trade: "Siding" }))).toBe("22023");
  });

  it("archived items leave nothing behind", async () => {
    const office = await fx.as(await fx.person("office"));
    const codeId = await saveCode(office, null, uniqueCode("a"), "Archive me");
    const itemId = await saveItem(office, null, { ...SHINGLES, cost_code_id: codeId });
    const assemblyId = await saveAssembly(office, null, TEAR_OFF, [{ cost_item_id: itemId, qty_per_unit_milli: 1000 }]);
    for (const [fn, table, id] of [
      ["set_cost_code_archived", "cost_codes", codeId],
      ["set_cost_item_archived", "cost_items", itemId],
      ["set_assembly_archived", "assemblies", assemblyId],
    ] as const) {
      await office.query(`select public.${fn}(p_id => $1, p_archived => true)`, [id]);
      const { rows } = await office.query<{ archived_at: Date | null }>(`select archived_at from public.${table} where id = $1`, [id]);
      expect(rows[0]?.archived_at).toBeInstanceOf(Date);
      const firstArchivedAt = rows[0]?.archived_at;
      // Archiving again keeps the first time.
      await office.query(`select public.${fn}(p_id => $1, p_archived => true)`, [id]);
      expect((await row(table, id)).archived_at).toEqual(firstArchivedAt);
      await office.query(`select public.${fn}(p_id => $1, p_archived => false)`, [id]);
      expect((await row(table, id)).archived_at).toBeNull();
      expect(await sqlState(office.query(`select public.${fn}(p_id => $1, p_archived => true)`, ["00000000-0000-4000-8000-000000000000"]))).toBe("P0002");
      expect(await sqlState(office.query(`select public.${fn}(p_id => $1, p_archived => null)`, [id]))).toBe("22023");
    }
    // Archived rows stay with everything that points at them.
    await office.query("select public.set_cost_item_archived(p_id => $1, p_archived => true)", [itemId]);
    expect(await row("cost_items", itemId)).toMatchObject({ cost_code_id: codeId });
    expect(await assemblyLines(assemblyId)).toEqual([{ cost_item_id: itemId, qty_per_unit_milli: "1000", sort: 0 }]);
  });

  it("current labor rate is the one in force today", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const office = await fx.as(await fx.person("office"));
    const admin = database().admin;
    await admin.query(
      `insert into public.labor_rates (role, rate_cents_per_hour, effective_from) values
        ('crew', 3000, public.company_today() - 400),
        ('crew', 3500, public.company_today() - 10),
        ('crew', 9900, public.company_today() + 1),
        ('crew_lead', 5000, public.company_today())`,
    );
    const rate = async (client: Client, role: string): Promise<number | null> => {
      const { rows } = await client.query<{ rate: number | null }>("select public.current_labor_rate_cents(p_role => $1) as rate", [role]);
      return rows[0]?.rate ?? null;
    };
    expect(await rate(office, "crew")).toBe(3500);
    expect(await rate(owner, "crew_lead")).toBe(5000);
    expect(await rate(office, "office")).toBeNull();
  });

  it("audit records items and assembly items", async () => {
    const office = await fx.as(await fx.person("office"));
    const codeId = await saveCode(office, null, uniqueCode("au"), "Audited");
    const itemId = await saveItem(office, null, { ...SHINGLES, cost_code_id: codeId });
    const assemblyId = await saveAssembly(office, null, TEAR_OFF, [{ cost_item_id: itemId, qty_per_unit_milli: 2000 }]);
    await saveItem(office, itemId, { ...SHINGLES, cost_code_id: codeId, unit_cost_cents: 4200 });
    const admin = database().admin;
    const { rows: items } = await admin.query<{ action: string; after: { unit_cost_cents?: number } }>(
      "select action, after from public.audit_log where table_name = 'cost_items' and row_id = $1 order by id",
      [itemId],
    );
    expect(items.map((r) => [r.action, r.after.unit_cost_cents])).toEqual([
      ["insert", 3895],
      ["update", 4200],
    ]);
    const { rows: lines } = await admin.query<{ after: { cost_item_id?: string; qty_per_unit_milli?: number } }>(
      "select after from public.audit_log where table_name = 'assembly_items' and row_id = $1 and action = 'insert'",
      [`${assemblyId}:0`],
    );
    expect(lines[0]?.after).toMatchObject({ cost_item_id: itemId, qty_per_unit_milli: 2000 });
    for (const [table, id] of [
      ["cost_codes", codeId],
      ["assemblies", assemblyId],
    ] as const) {
      const { rows } = await admin.query("select 1 from public.audit_log where table_name = $1 and row_id = $2 and action = 'insert'", [table, id]);
      expect({ table, n: rows.length }).toEqual({ table, n: 1 });
    }
  });
});
