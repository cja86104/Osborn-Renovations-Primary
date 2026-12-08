// The last-owner race runs on its own throwaway database, so its two fixture owners really are the only active
// owners and nobody else's account is touched (third-party recheck, 8 Dec 2026).
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

const ownerA = randomUUID();
const ownerB = randomUUID();
let started: IsolatedDatabase | undefined;
let clientA: Client;
let clientB: Client;

/** The database this file started; a clear error if it never started (beforeAll reports why). */
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}

beforeAll(async () => {
  started = await startIsolatedDatabase();
  const db = started;
  await db.admin.query("insert into auth.users (id, email) values ($1, 'a@example.test'), ($2, 'b@example.test')", [ownerA, ownerB]);
  await db.admin.query(
    "insert into public.profiles (id, role, display_name) values ($1, 'owner', 'Owner A'), ($2, 'owner', 'Owner B')",
    [ownerA, ownerB],
  );
  clientA = await db.connectAs(ownerA);
  clientB = await db.connectAs(ownerB);
});

afterAll(async () => {
  // Only stop what actually started, so a failed start is reported as itself.
  await started?.stop();
});

async function resetOwners(): Promise<void> {
  await database().admin.query("update public.profiles set role = 'owner', status = 'active' where id = any($1::uuid[])", [[ownerA, ownerB]]);
}

async function activeOwnerCount(): Promise<number> {
  const { rows } = await database().admin.query<{ n: number }>(
    "select count(*)::int as n from public.profiles where role = 'owner' and status = 'active'",
  );
  return rows[0]?.n ?? 0;
}

/** Resolves to true when the statement succeeded, false when the database refused it. */
async function attempt(client: Client, sql: string, params: unknown[]): Promise<boolean> {
  try {
    await client.query(sql, params);
    return true;
  } catch {
    return false;
  }
}

type Race = () => Promise<boolean>[];

const RACES: [string, Race][] = [
  ["each owner demotes the other", () => [
    attempt(clientA, "select public.set_user_role($1, 'office')", [ownerB]),
    attempt(clientB, "select public.set_user_role($1, 'office')", [ownerA]),
  ]],
  ["each owner disables the other", () => [
    attempt(clientA, "select public.set_user_status($1, 'disabled')", [ownerB]),
    attempt(clientB, "select public.set_user_status($1, 'disabled')", [ownerA]),
  ]],
  ["one demotes while the other disables", () => [
    attempt(clientA, "select public.set_user_role($1, 'crew')", [ownerB]),
    attempt(clientB, "select public.set_user_status($1, 'disabled')", [ownerA]),
  ]],
];

describe("simultaneous owner changes never leave the company without an active owner", () => {
  it("starts with exactly the two fixture owners and nobody else", async () => {
    const { rows } = await database().admin.query<{ n: number }>("select count(*)::int as n from public.profiles");
    expect(rows[0]?.n).toBe(2);
  });
  for (const [name, race] of RACES) {
    it(name, async () => {
      for (let round = 0; round < 5; round++) {
        await resetOwners();
        expect(await activeOwnerCount()).toBe(2);
        const results = await Promise.all(race());
        expect(results.filter(Boolean)).toHaveLength(1);
        expect(await activeOwnerCount()).toBe(1);
      }
    });
  }
});
