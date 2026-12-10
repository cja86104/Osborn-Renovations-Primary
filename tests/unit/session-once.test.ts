import { beforeEach, describe, expect, it, vi } from "vitest";

// Every screen layer's loader asks for the session; within one request they must share one sign-in check
// (10 Dec 2026: phone lag, each check is a round trip to Supabase).
type Claims = { sub: string; email: string; amr: { method: string; timestamp: number }[] } | null;

const state = vi.hoisted(() => ({
  claims: null as Claims,
  account: { id: "u1", role: "crew", status: "active", display_name: "Crew Person", sub_company_id: null, sub_company_removed: false },
  calls: { clients: 0, getUser: 0, getClaims: 0, rpc: 0, signOut: [] as string[] },
}));

vi.mock("~/lib/supabase/server.server", () => ({
  createSupabaseServerClient: () => {
    state.calls.clients += 1;
    return {
      headers: new Headers(),
      supabase: {
        auth: {
          getUser: () => {
            state.calls.getUser += 1;
            return Promise.resolve({ data: { user: null }, error: null });
          },
          getClaims: () => {
            state.calls.getClaims += 1;
            return Promise.resolve(
              state.claims === null
                ? { data: null, error: new Error("no session") }
                : { data: { claims: state.claims }, error: null },
            );
          },
          signOut: ({ scope }: { scope: string }) => {
            state.calls.signOut.push(scope);
            return Promise.resolve({ error: null });
          },
        },
        rpc: () => {
          state.calls.rpc += 1;
          return Promise.resolve({ data: [state.account], error: null });
        },
      },
    };
  },
}));

const { requireUser } = await import("~/lib/auth/session.server");

const signedIn = (method: string): Claims => ({ sub: "u1", email: "crew@example.test", amr: [{ method, timestamp: 1 }] });

async function thrown(promise: Promise<unknown>): Promise<Response> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Response) return error;
    throw error;
  }
  throw new Error("expected a redirect");
}

beforeEach(() => {
  state.claims = signedIn("password");
  state.account = { ...state.account, role: "crew" };
  state.calls = { clients: 0, getUser: 0, getClaims: 0, rpc: 0, signOut: [] };
});

describe("requireUser", () => {
  it("checks the sign-in once per request, however many screen layers ask", async () => {
    const request = new Request("https://app.test/field/notifications.data");
    const [layout, screen] = await Promise.all([requireUser(request), requireUser(request)]);
    expect(screen).toBe(layout);
    expect(state.calls).toEqual({ clients: 1, getUser: 0, getClaims: 1, rpc: 1, signOut: [] });
    expect(layout.user).toEqual({ id: "u1", email: "crew@example.test", role: "crew", displayName: "Crew Person", subCompanyId: null });
  });

  it("checks again for the next request", async () => {
    await requireUser(new Request("https://app.test/field"));
    await requireUser(new Request("https://app.test/field"));
    expect(state.calls.getClaims).toBe(2);
    expect(state.calls.rpc).toBe(2);
  });

  it("sends a visitor with no valid session to sign-in, keeping the page", async () => {
    state.claims = null;
    const response = await thrown(requireUser(new Request("https://app.test/field/notifications.data")));
    expect(response.headers.get("Location")).toBe("/auth/sign-in?next=%2Ffield%2Fnotifications");
    expect(state.calls.rpc).toBe(0);
  });

  it("refuses a homeowner's password session from the same check, signing out this device only", async () => {
    state.account = { ...state.account, role: "homeowner" };
    const response = await thrown(requireUser(new Request("https://app.test/portal")));
    expect(response.headers.get("Location")).toBe("/auth/sign-in?next=%2Fportal&reason=email-link");
    expect(state.calls.getClaims).toBe(1);
    expect(state.calls.signOut).toEqual(["local"]);
  });

  it("lets a homeowner in by email link", async () => {
    state.account = { ...state.account, role: "homeowner" };
    state.claims = signedIn("magiclink");
    const session = await requireUser(new Request("https://app.test/portal"));
    expect(session.user.role).toBe("homeowner");
  });
});
