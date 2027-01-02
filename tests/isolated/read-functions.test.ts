// Which Postgres functions may be asked again when no answer comes (read-limit.server.ts). Postgres decides: it refuses
// any change inside a function marked stable or immutable. A new function the app calls has to be on the right side.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { READ_FUNCTIONS } from "~/lib/supabase/read-functions";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let started: IsolatedDatabase | undefined;
beforeAll(async () => {
  started = await startIsolatedDatabase();
});
afterAll(async () => {
  await started?.stop();
});

/** Every function the app calls by name. */
function called(): Set<string> {
  const files = readdirSync("app", { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
  const names = files.flatMap((f) => [...readFileSync(join("app", f), "utf8").matchAll(/\.rpc\(\s*"([a-z_]+)"/g)].map((m) => m[1] ?? ""));
  // Called by a name held in a variable (queue.server.ts).
  return new Set([...names, "homeowner_message_still_due", "message_alert_still_due"]);
}

it("the list is exactly the functions the app calls that Postgres lets change nothing", async () => {
  const { rows } = (await started?.admin.query<{ name: string }>(
    "select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' group by p.proname having bool_and(p.provolatile in ('s', 'i')) order by 1",
  )) ?? { rows: [] };
  const app = called();
  expect([...READ_FUNCTIONS]).toEqual(rows.map((r) => r.name).filter((name) => app.has(name)));
});

it("none of them calls a function that can change something", async () => {
  const { rows } =
    (await started?.admin.query<{ name: string; body: string; changes: boolean }>(
      "select p.proname as name, pg_get_functiondef(p.oid) as body, p.provolatile = 'v' as changes from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f'",
    )) ?? { rows: [] };
  expect(rows.length).toBeGreaterThan(100);
  const names = new Set(rows.map((r) => r.name));
  const callsOf = (name: string) =>
    rows.filter((r) => r.name === name).flatMap((r) => [...r.body.slice(r.body.indexOf("AS $")).matchAll(/([a-z_]+)\s*\(/g)].map((m) => m[1] ?? "").filter((n) => n !== name && names.has(n)));
  const reached = new Map<string, string>();
  const queue = [...READ_FUNCTIONS];
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    for (const next of callsOf(name)) {
      if (reached.has(next)) continue;
      reached.set(next, name);
      queue.push(next);
    }
  }
  expect(reached.size).toBeGreaterThan(5);
  expect(rows.filter((r) => r.changes && reached.has(r.name)).map((r) => `${reached.get(r.name) ?? ""} calls ${r.name}`)).toEqual([
    // It saves nothing: it isn't marked stable because accept and decline have it hold the proposal's row still.
    "proposal_for_homeowner calls my_proposal",
  ]);
});
