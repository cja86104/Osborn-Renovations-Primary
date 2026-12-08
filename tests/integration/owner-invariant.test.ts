import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, type TestClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { getTestEnv } from "./support/env";
import { createIdentity, disposeIdentities, signInAs, type TestIdentity } from "./support/identities";

// Every other active owner in Osborn Testing (review accounts, other runs) is set aside for this file,
// so the two test owners are the only ones and a lost race would leave the company with none.
let setAside: string[] = [];
let ownerA: TestIdentity;
let ownerB: TestIdentity;
let clientA: TestClient;
let clientB: TestClient;

async function resetOwners(): Promise<void> {
  const { error } = await adminClient()
    .from("profiles")
    .update({ role: "owner", status: "active" })
    .in("id", [ownerA.id, ownerB.id]);
  if (error !== null) throw new Error(error.message);
}

async function activeOwnerCount(): Promise<number> {
  const { count, error } = await adminClient()
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("role", "owner")
    .eq("status", "active");
  if (error !== null) throw new Error(error.message);
  return count ?? 0;
}

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  const admin = adminClient();
  const { data, error } = await admin.from("profiles").select("id").eq("role", "owner").eq("status", "active");
  if (error !== null) throw new Error(error.message);
  setAside = data.map((p) => p.id);
  if (setAside.length > 0) {
    const off = await admin.from("profiles").update({ status: "disabled" }).in("id", setAside);
    if (off.error !== null) throw new Error(off.error.message);
  }
  ownerA = await createIdentity({ role: "owner" });
  ownerB = await createIdentity({ role: "owner" });
  clientA = await signInAs(ownerA);
  clientB = await signInAs(ownerB);
});

afterAll(async () => {
  try {
    if (setAside.length > 0) {
      const back = await adminClient().from("profiles").update({ status: "active" }).in("id", setAside);
      if (back.error !== null) throw new Error(back.error.message);
    }
  } finally {
    await disposeIdentities();
  }
});

type Race = (a: TestClient, b: TestClient) => PromiseLike<{ error: unknown }>[];

const RACES: [string, Race][] = [
  ["each owner demotes the other", (a, b) => [
    a.rpc("set_user_role", { p_user: ownerB.id, p_role: "office" }),
    b.rpc("set_user_role", { p_user: ownerA.id, p_role: "office" }),
  ]],
  ["each owner disables the other", (a, b) => [
    a.rpc("set_user_status", { p_user: ownerB.id, p_status: "disabled" }),
    b.rpc("set_user_status", { p_user: ownerA.id, p_status: "disabled" }),
  ]],
  ["one demotes while the other disables", (a, b) => [
    a.rpc("set_user_role", { p_user: ownerB.id, p_role: "crew" }),
    b.rpc("set_user_status", { p_user: ownerA.id, p_status: "disabled" }),
  ]],
];

describe("simultaneous owner changes never leave the company without an active owner", () => {
  for (const [name, race] of RACES) {
    it(name, async () => {
      for (let round = 0; round < 5; round++) {
        await resetOwners();
        expect(await activeOwnerCount()).toBe(2);
        const results = await Promise.all(race(clientA, clientB));
        expect(results.filter((r) => r.error === null)).toHaveLength(1);
        expect(await activeOwnerCount()).toBe(1);
      }
    });
  }
});
