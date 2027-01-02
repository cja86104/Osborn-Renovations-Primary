// A read that gets no answer is given up, asked once more, and then reported (Chris, 1 Jan 2027). A save never is.
import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "~/lib/database.types";
import { READ_LIMITS_MS, withReadLimit } from "~/lib/supabase/read-limit.server";

const HOST = "https://x.supabase.co";
const ok = (body: unknown = []) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json", "Content-Range": "0-0/7" } });
/** Never answers; gives way only when it is given up. */
const silence = (signal: AbortSignal | null | undefined) =>
  new Promise<Response>((_, reject) => {
    signal?.addEventListener("abort", () => { reject(new DOMException("aborted", "AbortError")); });
  });
/** Answers the headers, and then nothing. */
const halfAnswer = (signal: AbortSignal | null | undefined) =>
  new Response(new ReadableStream({ start: (c) => { signal?.addEventListener("abort", () => { c.error(new DOMException("aborted", "AbortError")); }); } }), { status: 200 });
type Answer = (signal: AbortSignal | null | undefined) => Response | Promise<Response>;

function supabase(...answers: Answer[]) {
  const asked: string[] = [];
  const fetchFn = ((input: RequestInfo | URL, init?: RequestInit) => {
    asked.push(`${init?.method ?? "GET"} ${new URL(input instanceof Request ? input.url : input).pathname}`);
    return Promise.resolve((answers[asked.length - 1] ?? (() => ok()))(init?.signal));
  }) as typeof fetch;
  const limited = withReadLimit(fetchFn);
  return { asked, limited, client: createClient<Database>(HOST, "key", { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: limited } }) };
}
const [FIRST, SECOND] = READ_LIMITS_MS;

describe("a read that gets no answer", () => {
  const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  beforeEach(() => { vi.useFakeTimers(); warned.mockClear(); });
  afterEach(() => { vi.useRealTimers(); });

  it("is asked once more, and the second answer is used", async () => {
    for (const first of [silence, halfAnswer]) {
      const s = supabase(first, () => ok([{ id: "a" }]));
      const read = s.client.from("jobs").select("id").ilike("name", "%Miller%").then((r) => r);
      await vi.advanceTimersByTimeAsync(FIRST);
      expect((await read).data).toEqual([{ id: "a" }]);
      expect(s.asked).toEqual(["GET /rest/v1/jobs", "GET /rest/v1/jobs"]);
    }
    // The log says what was slow, never what was looked for.
    expect(warned.mock.calls.flat().join()).toContain("/rest/v1/jobs");
    expect(warned.mock.calls.flat().join()).not.toContain("Miller");
  });
  it("twice is an error, and nothing tries a third time", async () => {
    const s = supabase(silence, silence, silence);
    const read = s.client.from("jobs").select("id").then((r) => r);
    await vi.advanceTimersByTimeAsync(FIRST + SECOND);
    expect((await read).error?.message).toContain("didn't answer in time");
    await vi.advanceTimersByTimeAsync(120_000);
    expect(s.asked).toHaveLength(2);
  });
  it("counts a Postgres function that can't change anything as a read", async () => {
    const s = supabase(silence, () => ok({ rows: [], older: false }));
    const read = s.client.rpc("inbox_list").then((r) => r);
    await vi.advanceTimersByTimeAsync(FIRST);
    expect((await read).error).toBeNull();
    expect(s.asked).toEqual(["POST /rest/v1/rpc/inbox_list", "POST /rest/v1/rpc/inbox_list"]);
  });
  it("keeps the answer whole: status, count and an empty body", async () => {
    const s = supabase(() => ok([{ id: "a" }]), () => new Response(null, { status: 204 }), () => new Response(JSON.stringify({ code: "42501", message: "no" }), { status: 403 }));
    expect((await s.client.from("jobs").select("id", { count: "exact" })).count).toBe(7);
    expect((await s.limited(`${HOST}/rest/v1/jobs`)).status).toBe(204);
    // A refusal is an answer: it isn't asked again.
    expect((await s.client.from("jobs").select("id")).error?.code).toBe("42501");
    expect(s.asked).toHaveLength(3);
  });
  it("given up by whoever asked, is not asked again", async () => {
    const s = supabase(silence);
    const stop = new AbortController();
    const read = s.limited(`${HOST}/rest/v1/jobs`, { signal: stop.signal });
    const refused = expect(read).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(1_000);
    stop.abort();
    await refused;
    expect(s.asked).toHaveLength(1);
  });
});

describe("a save", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  it("is never cut short or sent twice, whatever makes it", async () => {
    for (const [save, path] of [
      [(s: ReturnType<typeof supabase>) => s.client.rpc("send_message", { p_id: "a", p_to: {} }), "POST /rest/v1/rpc/send_message"],
      [(s: ReturnType<typeof supabase>) => s.client.from("jobs").update({ name: "x" }).eq("id", "a"), "PATCH /rest/v1/jobs"],
      [(s: ReturnType<typeof supabase>) => s.client.from("jobs").delete().eq("id", "a"), "DELETE /rest/v1/jobs"],
      [(s: ReturnType<typeof supabase>) => s.limited(`${HOST}/auth/v1/token?grant_type=refresh_token`, { method: "POST" }), "POST /auth/v1/token"],
      // A file can rightly take longer than this.
      [(s: ReturnType<typeof supabase>) => s.limited(`${HOST}/storage/v1/object/private-files/a`), "GET /storage/v1/object/private-files/a"],
    ] as const) {
      const late: { give: () => void } = { give: () => undefined };
      const s = supabase((signal) => new Promise((resolve, reject) => {
        late.give = () => { resolve(ok({})); };
        signal?.addEventListener("abort", () => { reject(new Error("cut short")); });
      }));
      let done = false;
      void Promise.resolve(save(s)).then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(120_000);
      expect([done, s.asked]).toEqual([false, [path]]);
      late.give();
      await vi.advanceTimersByTimeAsync(1);
      expect([done, s.asked]).toEqual([true, [path]]);
    }
  });
});

describe("every client the server makes", () => {
  it("has the limit", async () => {
    for (const [name, value] of Object.entries({ SUPABASE_URL: HOST, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x", SUPABASE_SECRET_KEY: "sb_secret_x", PUBLIC_ORIGIN: "https://example.test", RESEND_API_KEY: "re_x", EMAIL_FROM: "Osborn <a@example.test>", CRON_SECRET: "x".repeat(40) })) vi.stubEnv(name, value);
    const { createSupabaseServerClient, createSupabaseAnonClient, createSupabaseAdminClient } = await import("~/lib/supabase/server.server");
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const client of [createSupabaseServerClient(new Request("https://example.test/")).supabase, createSupabaseAnonClient(), createSupabaseAdminClient()]) {
      let asked = 0;
      vi.stubGlobal("fetch", (_: unknown, init?: RequestInit) => { asked += 1; return silence(init?.signal); });
      const read = client.from("jobs").select("id").then((r) => r);
      await vi.advanceTimersByTimeAsync(FIRST + SECOND);
      expect((await read).error?.message).toContain("didn't answer in time");
      expect(asked).toBe(2);
    }
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });
});
