// 0043 on a throwaway Postgres: the company contract template, kept as frozen versions of sections, edited by
// owners in Settings · Terms (plan docs/superpowers/plans/2026-12-17-phase-4-contracts.md Task 4;
// spec docs/superpowers/specs/2026-12-17-phase-4-contracts-design.md §6).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fixtures, sqlState } from "./support/fixtures";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
const fx = fixtures(database);
const admin = () => database().admin;

type Section = { key?: string | null; title: string; text: string; initial: boolean };
type Template = { number: number | null; sections: { key: string; title: string; text: string; initial: boolean }[] };

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await admin().query(
    "insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary, trades, contract_boilerplate) values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878', array['Kitchens'], '  Our standard terms.  ')",
  );
});
afterAll(async () => {
  await started?.stop();
});
beforeEach(async () => {
  await admin().query("delete from public.contract_template_versions");
});

async function current(userId: string): Promise<Template> {
  const { rows } = await (await fx.as(userId)).query<{ t: Template }>("select public.current_contract_template() as t");
  const t = rows[0]?.t;
  if (t === undefined) throw new Error("no template");
  return t;
}
async function save(userId: string, sections: Section[]): Promise<number> {
  const { rows } = await (await fx.as(userId)).query<{ n: number }>("select public.save_contract_template($1::jsonb) as n", [JSON.stringify(sections)]);
  const n = rows[0]?.n;
  if (n === undefined) throw new Error("no number");
  return n;
}
async function saveState(userId: string, sections: unknown): Promise<string | null> {
  return sqlState((await fx.as(userId)).query("select public.save_contract_template($1::jsonb)", [JSON.stringify(sections)]));
}
const TWO: Section[] = [
  { title: "Scope of work", text: "Scope text.", initial: false },
  { title: "Changes to the work", text: "Changes text.", initial: true },
];

describe("the contract template", () => {
  it("first save turns the boilerplate into version 1", async () => {
    const owner = await fx.person("owner");
    const before = await current(owner);
    expect(before.number).toBeNull();
    expect(before.sections).toHaveLength(1);
    expect(before.sections[0]).toMatchObject({ title: "Contract terms", text: "Our standard terms.", initial: false });
    expect(await save(owner, before.sections)).toBe(1);
    expect((await current(owner)).number).toBe(1);
  });

  it("saving makes a new version and keeps keys", async () => {
    const owner = await fx.person("owner");
    expect(await save(owner, TWO)).toBe(1);
    const v1 = await current(owner);
    expect(v1.sections.map((s) => s.title)).toEqual(["Scope of work", "Changes to the work"]);
    for (const s of v1.sections) expect(s.key).toMatch(/^[0-9a-f-]{36}$/);
    const edited = [v1.sections[1], { ...v1.sections[0], text: "New scope text." }, { key: null, title: "Warranty", text: "One year.", initial: false }];
    expect(await save(owner, edited as Section[])).toBe(2);
    const v2 = await current(owner);
    expect(v2.sections.map((s) => s.key).slice(0, 2)).toEqual([v1.sections[1]?.key, v1.sections[0]?.key]);
    expect(v2.sections[2]?.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("text is trimmed and an identical save makes no version", async () => {
    const owner = await fx.person("owner");
    expect(await save(owner, [{ title: "  Scope  ", text: " Scope text.\n ", initial: false }])).toBe(1);
    const v1 = await current(owner);
    expect(v1.sections[0]).toMatchObject({ title: "Scope", text: "Scope text." });
    expect(await save(owner, v1.sections)).toBe(1);
    const { rows } = await admin().query<{ n: string }>("select count(*) as n from public.contract_template_versions");
    expect(rows[0]?.n).toBe("1");
  });

  it("office can read and can't save", async () => {
    const owner = await fx.person("owner");
    await save(owner, TWO);
    const office = await fx.person("office");
    expect((await current(office)).number).toBe(1);
    const { rows } = await (await fx.as(office)).query("select id from public.contract_template_versions");
    expect(rows).toHaveLength(1);
    expect(await saveState(office, TWO)).toBe("42501");
  });

  it("crew lead, crew, sub and homeowner read nothing and save nothing", async () => {
    await save(await fx.person("owner"), TWO);
    for (const role of ["crew_lead", "crew", "sub", "homeowner"] as const) {
      const person = await fx.person(role);
      const client = await fx.as(person);
      expect((await client.query("select id from public.contract_template_versions")).rows, `${role} reads`).toHaveLength(0);
      expect(await sqlState(client.query("select public.current_contract_template()")), `${role} current`).toBe("42501");
      expect(await saveState(person, TWO), `${role} save`).toBe("42501");
    }
  });

  it("versions can't change", async () => {
    await save(await fx.person("owner"), TWO);
    expect(await sqlState(admin().query("update public.contract_template_versions set sections = '[]'::jsonb"))).toBe("42501");
    expect(await sqlState(admin().query("update public.contract_template_versions set number = 9"))).toBe("42501");
  });

  it("limits are enforced", async () => {
    const owner = await fx.person("owner");
    const section = (i: number): Section => ({ title: `Section ${String(i)}`, text: "Text.", initial: false });
    expect(await saveState(owner, [])).toBe("22023");
    expect(await saveState(owner, Array.from({ length: 41 }, (_, i) => section(i)))).toBe("22023");
    expect(await save(owner, Array.from({ length: 40 }, (_, i) => section(i)))).toBe(1);
    expect(await saveState(owner, [{ title: "Long", text: "é".repeat(20001), initial: false }])).toBe("22023");
    expect(await save(owner, [{ title: "Long", text: "é".repeat(20000), initial: false }])).toBe(2);
    expect(await saveState(owner, [{ title: "x".repeat(121), text: "Text.", initial: false }])).toBe("22023");
    expect(await saveState(owner, [{ title: "  ", text: "Text.", initial: false }])).toBe("22023");
    expect(await saveState(owner, [{ title: "Title", text: " ", initial: false }])).toBe("22023");
    expect(await saveState(owner, [{ title: "Title", text: "Text.", initial: "yes" }])).toBe("22023");
    const key = "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";
    expect(await saveState(owner, [{ key, title: "A", text: "A.", initial: false }, { key, title: "B", text: "B.", initial: false }])).toBe("22023");
  });
});
