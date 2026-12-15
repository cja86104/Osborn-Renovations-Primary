// Branch review I-1 (Phase 3A): the server key can't write a frozen version. Supabase gives every new table in
// `public` to anon, authenticated and service_role by default privileges; the throwaway Postgres doesn't, so this
// file applies migrations up to 0034, grants those defaults the way Supabase does, then applies 0035 and checks
// what each role is left with. Versions are written only by 0035's definer functions (as the table owner).
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}

const VERSION_TABLES = ["estimate_versions", "estimate_version_sections", "estimate_version_options", "estimate_version_lines"];

beforeAll(async () => {
  started = await startIsolatedDatabase("0034");
  const admin = database().admin;
  // Supabase's default privileges for objects the migration role creates in public.
  await admin.query("alter default privileges in schema public grant all on tables to anon, authenticated, service_role");
  const migrations = join(process.cwd(), "supabase", "migrations");
  const files = (await readdir(migrations)).filter((f) => f.endsWith(".sql") && f.slice(0, 4) === "0035");
  expect(files).toHaveLength(1);
  await admin.query(await readFile(join(migrations, files[0] ?? ""), "utf8"));
});
afterAll(async () => {
  await started?.stop();
});

describe("version tables (branch review I-1)", () => {
  it("service_role, authenticated and anon can't insert, update, delete or truncate a version table", async () => {
    const { rows } = await database().admin.query<{ role: string; table: string; privilege: string; ok: boolean }>(
      `select r as role, t as table, p as privilege, has_table_privilege(r, 'public.' || t, p) as ok
         from unnest(array['service_role', 'authenticated', 'anon']) as r,
              unnest($1::text[]) as t,
              unnest(array['insert', 'update', 'delete', 'truncate']) as p
        order by 1, 2, 3`,
      [VERSION_TABLES],
    );
    expect(rows).toHaveLength(3 * 4 * 4);
    expect(rows.filter((r) => r.ok)).toEqual([]);
  });

  it("service_role keeps reading versions, and only owner and office read through the API", async () => {
    const { rows } = await database().admin.query<{ table: string; service: boolean; authenticated: boolean; anon: boolean }>(
      `select t as table, has_table_privilege('service_role', 'public.' || t, 'select') as service,
              has_table_privilege('authenticated', 'public.' || t, 'select') as authenticated,
              has_table_privilege('anon', 'public.' || t, 'select') as anon
         from unnest($1::text[]) as t order by 1`,
      [VERSION_TABLES],
    );
    expect(rows).toEqual(VERSION_TABLES.slice().sort().map((table) => ({ table, service: true, authenticated: true, anon: false })));
  });

  it("estimate_versions has no index that repeats its unique key (branch review M-2)", async () => {
    const { rows } = await database().admin.query<{ name: string }>(
      "select indexname as name from pg_indexes where schemaname = 'public' and tablename = 'estimate_versions' order by 1",
    );
    expect(rows.map((r) => r.name)).toEqual(["estimate_versions_estimate_id_number_key", "estimate_versions_pkey"]);
  });
});
