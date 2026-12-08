import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signOutThisDevice } from "~/lib/auth/session.server";
import { amrMethods, signInMethodAllowed } from "~/lib/auth/sign-in-method";
import { anonClient, type TestClient } from "./support/clients";
import { getTestEnv } from "./support/env";
import {
  addMemberAsFixture,
  createIdentity,
  createJob,
  createSubCompany,
  disposeIdentities,
  signInByEmailLink,
  type TestIdentity,
} from "./support/identities";

let homeowner: TestIdentity;
let sub: TestIdentity;
let crew: TestIdentity;
let job: string;

beforeAll(async () => {
  getTestEnv();
  homeowner = await createIdentity({ role: "homeowner" });
  sub = await createIdentity({ role: "sub", subCompanyId: await createSubCompany("Auth Methods Plumbing", "Plumbing") });
  crew = await createIdentity({ role: "crew" });
  job = await createJob("Auth Methods Job");
  for (const person of [homeowner, sub, crew]) await addMemberAsFixture(job, person.id);
});

afterAll(async () => {
  await disposeIdentities();
});

async function passwordClient(identity: TestIdentity): Promise<TestClient> {
  const client = anonClient();
  const { error } = await client.auth.signInWithPassword({ email: identity.email, password: identity.password });
  if (error !== null) throw error;
  return client;
}

// One session per person and method for the access checks: Supabase Auth rate-limits sign-ins per IP.
const sessions = new Map<string, TestClient>();
async function session(identity: TestIdentity, method: "password" | "link"): Promise<TestClient> {
  const key = `${identity.id}:${method}`;
  const cached = sessions.get(key);
  if (cached !== undefined) return cached;
  let client: TestClient;
  if (method === "password") {
    client = await passwordClient(identity);
  } else {
    client = anonClient();
    await signInByEmailLink(client, identity);
  }
  sessions.set(key, client);
  return client;
}

async function jobRows(client: TestClient): Promise<number> {
  const { data, error } = await client.from("jobs").select("id").eq("id", job);
  if (error !== null) throw new Error(error.message);
  return data.length;
}

async function methodsOf(client: TestClient): Promise<string[]> {
  const { data, error } = await client.auth.getClaims();
  if (error !== null) throw error;
  return amrMethods(data?.claims.amr);
}

describe("sign-in methods on real sessions", () => {
  it("refuses a homeowner's password session", async () => {
    const methods = await methodsOf(await session(homeowner, "password"));
    expect(methods).toContain("password");
    expect(signInMethodAllowed("homeowner", methods)).toBe(false);
  });

  it("accepts a homeowner's email-link session", async () => {
    const methods = await methodsOf(await session(homeowner, "link"));
    expect(methods).not.toContain("password");
    expect(signInMethodAllowed("homeowner", methods)).toBe(true);
  });

  it("keeps password sign-in for crew", async () => {
    expect(signInMethodAllowed("crew", await methodsOf(await session(crew, "password")))).toBe(true);
  });
});

describe("the database enforces the sign-in method", () => {
  for (const who of ["homeowner", "sub"] as const) {
    it(`a ${who} reads their assigned job with an email-link session`, async () => {
      expect(await jobRows(await session(who === "homeowner" ? homeowner : sub, "link"))).toBe(1);
    });
    it(`the same ${who} is denied that job with a password session`, async () => {
      expect(await jobRows(await session(who === "homeowner" ? homeowner : sub, "password"))).toBe(0);
    });
    it(`the same ${who}'s password session sees no profile rows, not even their own`, async () => {
      const { data, error } = await (await session(who === "homeowner" ? homeowner : sub, "password")).from("profiles").select("id");
      expect(error).toBeNull();
      expect(data).toEqual([]);
    });
  }
  it("a sub reads their own company with an email-link session", async () => {
    const { data, error } = await (await session(sub, "link")).from("sub_companies").select("id");
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });
  it("the same sub's password session cannot read their company", async () => {
    const { data, error } = await (await session(sub, "password")).from("sub_companies").select("id");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });
  it("an email-link session keeps its access after the session is refreshed", async () => {
    const client = anonClient();
    await signInByEmailLink(client, homeowner);
    const before = await methodsOf(client);
    const refreshed = await client.auth.refreshSession();
    expect(refreshed.error).toBeNull();
    expect(await methodsOf(client)).toEqual(before);
    expect(signInMethodAllowed("homeowner", await methodsOf(client))).toBe(true);
    expect(await jobRows(client)).toBe(1);
  });
  it("crew keep password access to their job", async () => {
    expect(await jobRows(await session(crew, "password"))).toBe(1);
  });
  it("a refused session can still read its own account state, so the app can explain", async () => {
    const { data, error } = await (await session(homeowner, "password")).rpc("my_account");
    expect(error).toBeNull();
    expect(data).toEqual([expect.objectContaining({ id: homeowner.id, role: "homeowner", status: "active" })]);
  });
});

describe("signing out", () => {
  it("signs out this device only; the person's other device can still refresh", async () => {
    const laptop = await passwordClient(crew);
    const phone = await passwordClient(crew);
    await signOutThisDevice(laptop);
    const refreshed = await phone.auth.refreshSession();
    expect(refreshed.error).toBeNull();
    expect(refreshed.data.session).not.toBeNull();
  });
});
