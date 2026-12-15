// 0036 on a throwaway Postgres: a cost code says what goes in it (Chris, 15 Dec 2026). The description is optional,
// up to 500 characters once trimmed, written only by save_cost_code (whole form: empty clears), audited, and read by
// owner and office only, like the rest of the code.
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
});
afterAll(async () => {
  await started?.stop();
});

function uniqueCode(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

async function save(client: Client, id: string | null, code: string, name: string, description?: string | null): Promise<string> {
  const { rows } = await client.query<{ id: string | null }>(
    description === undefined
      ? "select public.save_cost_code(p_id => $1, p_code => $2, p_name => $3) as id"
      : "select public.save_cost_code(p_id => $1, p_code => $2, p_name => $3, p_description => $4) as id",
    description === undefined ? [id, code, name] : [id, code, name, description],
  );
  const saved = rows[0]?.id;
  if (saved === undefined || saved === null) throw new Error("no id returned");
  return saved;
}

async function description(id: string): Promise<string | null> {
  const { rows } = await database().admin.query<{ description: string | null }>("select description from public.cost_codes where id = $1", [id]);
  const row = rows[0];
  if (row === undefined) throw new Error("cost code not found");
  return row.description;
}

describe("cost code description (0036)", () => {
  it("is saved trimmed, kept as the whole form says, and cleared when empty", async () => {
    const office = await fx.as(await fx.person("office"));
    const id = await save(office, null, uniqueCode("09"), "Tile", "  Tile, setting materials, tile labor \n");
    expect(await description(id)).toBe("Tile, setting materials, tile labor");
    await save(office, id, uniqueCode("09"), "Tile", "Tile and grout");
    expect(await description(id)).toBe("Tile and grout");
    // The form always sends the description: an empty box clears it, as for an item's description.
    await save(office, id, uniqueCode("09"), "Tile", " \t ");
    expect(await description(id)).toBeNull();
    // Called without it (older callers): no description.
    const bare = await save(office, null, uniqueCode("02"), "Demolition");
    expect(await description(bare)).toBeNull();
  });

  it("refuses more than 500 characters, counted as characters", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const ok = await save(owner, null, uniqueCode("26"), "Electrical", "é".repeat(500));
    expect((await description(ok))?.length).toBe(500);
    expect(await sqlState(save(owner, null, uniqueCode("26"), "Electrical", "a".repeat(501)))).toBe("23514");
  });

  it("crew lead and crew can't write it or read it (the permission proof covers trade partners and homeowners)", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const id = await save(owner, null, uniqueCode("22"), "Plumbing", "Fixtures, plumbing sub");
    for (const role of ["crew_lead", "crew"] as const) {
      const person = await fx.as(await fx.person(role));
      expect(await sqlState(save(person, id, uniqueCode("22"), "Plumbing", "Changed"))).toBe("42501");
      const { rows } = await person.query("select description from public.cost_codes where id = $1", [id]);
      expect(rows).toHaveLength(0);
    }
    expect(await description(id)).toBe("Fixtures, plumbing sub");
  });

  it("is audited", async () => {
    const office = await fx.as(await fx.person("office"));
    const id = await save(office, null, uniqueCode("au"), "Audited", "First");
    await save(office, id, uniqueCode("au"), "Audited", "Second");
    const { rows } = await database().admin.query<{ action: string; after: { description?: string } }>(
      "select action, after from public.audit_log where table_name = 'cost_codes' and row_id = $1 order by id",
      [id],
    );
    expect(rows.map((r) => [r.action, r.after.description])).toEqual([
      ["insert", "First"],
      ["update", "Second"],
    ]);
  });
});
