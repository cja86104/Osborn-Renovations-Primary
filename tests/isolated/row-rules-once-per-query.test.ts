// Migration 0032 (Chris, 11 Dec 2026): every row rule checks the signed-in person once per query, not once per row.
// 0029 did this for audit_log and the Phase 2 tables; this covers every rule left, Phase 1 tables and storage
// included, for all six no-argument helpers. Who can see what does not change. Throwaway Postgres.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtures } from "./support/fixtures";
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
    "insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary) values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878')",
  );
});
afterAll(async () => {
  await started?.stop();
});

/** The helpers that answer the same for every row of a query. */
const HELPERS = "(?:auth\\.uid|(?:public\\.)?(?:app_role|is_org_staff|is_staff|current_sub_company|company_today))";
/** Postgres writes `(select public.is_org_staff())` back as `( SELECT is_org_staff() AS is_org_staff)`. */
const WRAPPED = new RegExp(`\\(\\s*SELECT\\s+${HELPERS}\\(\\)\\s+AS\\s+\\w+\\)`, "g");
const BARE = new RegExp(`${HELPERS}\\(\\)`);
/** Rules left as they were, with the reason. */
const KEPT: Record<string, string> = {
  "public.files.files_select":
    "files_insert reads files under this rule; a sub-query here makes Postgres refuse every upload as infinite recursion (42P17)",
};

describe("row rules check the signed-in person once per query", () => {
  it("no rule in public or storage calls a per-person helper outside a sub-select", async () => {
    const { rows } = await database().admin.query<{ schemaname: string; tablename: string; policyname: string; qual: string | null; with_check: string | null }>(
      "select schemaname, tablename, policyname, qual, with_check from pg_policies where schemaname in ('public', 'storage')",
    );
    expect(rows.length).toBeGreaterThan(50);
    const bare: string[] = [];
    for (const row of rows) {
      for (const expression of [row.qual, row.with_check]) {
        if (expression === null) continue;
        const name = `${row.schemaname}.${row.tablename}.${row.policyname}`;
        if (name in KEPT) continue;
        if (BARE.test(expression.replace(WRAPPED, ""))) bare.push(name);
      }
    }
    expect(bare).toEqual([]);
    // Each kept rule still exists, so this list can't outlive its reason unnoticed.
    for (const name of Object.keys(KEPT)) expect(rows.map((r) => `${r.schemaname}.${r.tablename}.${r.policyname}`)).toContain(name);
  });

  it("a signed-in person can still record an upload and its smaller copy", async () => {
    // files_insert checks a copy's original with a sub-query on files, under files_select. Postgres refuses
    // (42P17, infinite recursion) if files_select then holds a sub-query of its own.
    const owner = await fx.as(await fx.person("owner"));
    const original = crypto.randomUUID();
    const copy = crypto.randomUUID();
    const insert = `insert into public.files (id, bucket, path, derivative_of, variant, audience, mime_type, byte_size, sha256)
      values ($1, 'private-files', $2, $3, $4, 'staff', 'image/jpeg', 10, repeat('a', 64))`;
    await owner.query(insert, [original, `${original}/photo.jpg`, null, "original"]);
    await owner.query(insert, [copy, `${copy}/photo.jpg`, original, "w400"]);
    const { rows } = await database().admin.query<{ n: number }>("select count(*)::int as n from public.files where id = any($1)", [[original, copy]]);
    expect(rows[0]?.n).toBe(2);
  });

  it("crew reading their notifications gets a plan that checks who they are once", async () => {
    const crew = await fx.as(await fx.person("crew"));
    const { rows } = await crew.query<{ "QUERY PLAN": string }>("explain select id from public.notifications limit 1");
    const plan = rows.map((r) => r["QUERY PLAN"]).join("\n");
    expect(plan).toMatch(/InitPlan/);
  });

  it("a trade partner reading people gets a plan that checks their company once", async () => {
    const sub = await fx.as(await fx.person("sub"));
    const { rows } = await sub.query<{ "QUERY PLAN": string }>("explain select id from public.profiles limit 1");
    const plan = rows.map((r) => r["QUERY PLAN"]).join("\n");
    expect(plan).toMatch(/InitPlan/);
  });
});
