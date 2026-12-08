import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signOutThisDevice } from "~/lib/auth/session.server";
import { amrMethods, signInMethodAllowed } from "~/lib/auth/sign-in-method";
import { adminClient, anonClient, type TestClient } from "./support/clients";
import { getTestEnv } from "./support/env";
import { createIdentity, disposeIdentities, type TestIdentity } from "./support/identities";

let homeowner: TestIdentity;
let crew: TestIdentity;

beforeAll(async () => {
  getTestEnv();
  homeowner = await createIdentity({ role: "homeowner" });
  crew = await createIdentity({ role: "crew" });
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

async function methodsOf(client: TestClient): Promise<string[]> {
  const { data, error } = await client.auth.getClaims();
  if (error !== null) throw error;
  return amrMethods(data?.claims.amr);
}

describe("sign-in methods on real sessions", () => {
  it("refuses a homeowner's password session", async () => {
    const methods = await methodsOf(await passwordClient(homeowner));
    expect(methods).toContain("password");
    expect(signInMethodAllowed("homeowner", methods)).toBe(false);
  });

  it("accepts a homeowner's email-link session", async () => {
    const link = await adminClient().auth.admin.generateLink({ type: "magiclink", email: homeowner.email });
    if (link.error !== null) throw link.error;
    const client = anonClient();
    const verified = await client.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: "magiclink" });
    expect(verified.error).toBeNull();
    const methods = await methodsOf(client);
    expect(methods).not.toContain("password");
    expect(signInMethodAllowed("homeowner", methods)).toBe(true);
  });

  it("keeps password sign-in for crew", async () => {
    expect(signInMethodAllowed("crew", await methodsOf(await passwordClient(crew)))).toBe(true);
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
