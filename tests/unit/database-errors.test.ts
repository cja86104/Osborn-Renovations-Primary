// What Postgres says about a failure stays on the server (Chris, 1 Jan 2027). React Router hides the words of an Error in
// production and sends anything else to the browser as it is, and supabase-js answers with a plain object.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { inviteUser, InvitationError } from "~/lib/auth/invitations.server";
import type { RequiredSession } from "~/lib/auth/session.server";
import { createSupabaseAdminClient, createSupabaseAnonClient, createSupabaseServerClient } from "~/lib/supabase/server.server";

const DUPLICATE = { code: "23505", message: 'duplicate key value violates unique constraint "customers_email_key"', details: "Key (email)=(dana@example.test) already exists.", hint: null };
const answer = (body: unknown, status: number) => {
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(typeof body === "string" ? body : JSON.stringify(body), { status })));
};
const clients = () => [createSupabaseServerClient(new Request("https://example.test/")).supabase, createSupabaseAnonClient(), createSupabaseAdminClient()];

beforeAll(() => {
  for (const [name, value] of Object.entries({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x", SUPABASE_SECRET_KEY: "sb_secret_x", PUBLIC_ORIGIN: "https://example.test", RESEND_API_KEY: "re_x", EMAIL_FROM: "Osborn <a@example.test>", CRON_SECRET: "x".repeat(40) })) vi.stubEnv(name, value);
});
afterEach(() => { vi.unstubAllGlobals(); });
afterAll(() => { vi.unstubAllEnvs(); });

describe("a database error", () => {
  it("is a real Error from every client and every kind of request, and keeps what the server needs", async () => {
    for (const client of clients()) {
      answer(DUPLICATE, 409);
      for (const request of [
        client.from("jobs").select("id"),
        client.from("jobs").select("id").eq("id", "a").maybeSingle(),
        client.from("jobs").update({ name: "x" }).eq("id", "a").select("id").single(),
        client.from("jobs").delete().eq("id", "a"),
        client.rpc("my_account"),
        client.rpc("send_message", { p_id: "a", p_to: {} }),
      ]) {
        const { data, error, status } = await request;
        expect(error).toBeInstanceOf(Error);
        expect(error).toMatchObject({ code: "23505", message: DUPLICATE.message, details: DUPLICATE.details });
        expect([data, status]).toEqual([null, 409]);
      }
    }
  });
  it("is one too when the library made it: two rows for one, a page of HTML, no connection", async () => {
    const client = createSupabaseAnonClient();
    answer([{ id: "a" }, { id: "b" }], 200);
    expect((await client.from("jobs").select("id").maybeSingle()).error).toBeInstanceOf(Error);
    answer("<html>Bad gateway</html>", 502);
    expect((await client.from("jobs").select("id")).error).toBeInstanceOf(Error);
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("fetch failed")));
    expect((await client.rpc("send_message", { p_id: "a", p_to: {} })).error).toBeInstanceOf(Error);
  });
  it("is null when nothing went wrong, with the answer untouched", async () => {
    answer([{ id: "a" }], 200);
    const result = await createSupabaseAnonClient().from("jobs").select("id").then((r) => r);
    expect([result.error, result.data, result.status]).toEqual([null, [{ id: "a" }], 200]);
  });
});

describe("an invitation", () => {
  const input: Parameters<typeof inviteUser>[1] = { email: "dana@example.test", displayName: "Dana", role: "crew", jobId: null, subCompanyId: null, pay: null };
  const invite = () => inviteUser({ supabase: createSupabaseAnonClient() } as unknown as RequiredSession, input);
  /** The company is read first; what follows is the invitation itself. */
  const refusal = (body: object) => {
    vi.stubGlobal("fetch", (url: string) => Promise.resolve(url.includes("/company_public") ? new Response(JSON.stringify([{ legal_name: "Osborn", dba: null }])) : new Response(JSON.stringify(body), { status: 400 })));
  };
  it("says why it was refused in our own words", async () => {
    refusal({ code: "22023", message: "This person already has an account", details: null, hint: null });
    await expect(invite()).rejects.toThrow(new InvitationError("This person already has an account", "22023"));
  });
  it("never shows what Postgres says about any other failure", async () => {
    refusal(DUPLICATE);
    const failure: unknown = await invite().catch((e: unknown) => e);
    expect(failure).not.toBeInstanceOf(InvitationError);
    expect(failure).toMatchObject({ code: "23505" });
  });
});
