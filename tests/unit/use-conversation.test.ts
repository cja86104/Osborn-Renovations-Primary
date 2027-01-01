// An open conversation's own behavior (Phase 6A spec §8): checking, sending, editing and marking read, with the
// server, the clock and the network made up.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createConversationWatch, FRESH_MS, mergeLatest, mergeOlder, POLL_MS, type Reply, secondsLeftAt, WAIT_MS } from "~/lib/conversation-watch";
import type { Conversation, Message } from "~/lib/messages";

const ID = "8d7a3c1e-2f4b-4c6d-9e8f-0a1b2c3d4e5f";
const MINE = "1c0f6a52-7f0e-4f0e-8a53-6a0f3c1d2e3f";

const said = (seq: number, change: Partial<Message> = {}): Message => ({
  id: `m${String(seq)}`, seq, author: "Karen Bell", role: "office", mine: false, fromOffice: true, forOwner: null, body: `Message ${String(seq)}`, files: [],
  sentAt: "2027-03-04T14:58:00Z", edited: false, unsent: false, secondsLeft: 0, ...change,
});
const page = (version: number, messages: Message[], change: Partial<Conversation> = {}): Conversation => ({
  id: ID, kind: "team", job: { id: "j", name: "Camp Hill addition" }, company: null, person: null, name: null, people: [], closed: false,
  version, canWrite: true, owners: [], homeownerEmailsOff: false, older: false, messages, ...change,
});

type Asked = { path: string; body: Record<string, unknown> | null };
/** A server that answers from `answer`, recording what it was asked. */
function server(answer: (asked: Asked) => Reply | Promise<Reply>) {
  const asked: Asked[] = [];
  const told = vi.fn();
  return {
    asked,
    told,
    ports: {
      ask: async (path: string, init: { body?: unknown; signal: AbortSignal }) => {
        const one = { path, body: (init.body ?? null) as Record<string, unknown> | null };
        asked.push(one);
        return Promise.race([
          Promise.resolve(answer(one)),
          new Promise<Reply>((resolve) => {
            init.signal.addEventListener("abort", () => { resolve(null); });
          }),
        ]);
      },
      now: () => Date.now(),
      told,
    },
  };
}
const ok = (body: unknown): Reply => ({ status: 200, body });
const same = ok({ kind: "same" });
const shows = (p: Conversation) => ok({ kind: "page", page: p });
const draft = { id: MINE, body: "Running 15 late", files: [], forOwner: null };
const posts = (asked: Asked[], intent?: string) => asked.filter((a) => a.body !== null && (intent === undefined || a.body.intent === intent));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2027-03-04T15:00:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("checking for news", () => {
  it("asks every 5 seconds while looked at, with the version on the screen, and stops when it isn't", async () => {
    const s = server(() => same);
    const watch = createConversationWatch(page(3, [said(1)]), null, s.ports);
    watch.look(true);
    await vi.advanceTimersByTimeAsync(POLL_MS * 2 + 10);
    expect(s.asked.filter((a) => a.body === null).map((a) => a.path)).toEqual(Array(3).fill(`/api/messages/${ID}?known=3`));
    watch.look(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.asked.filter((a) => a.body === null)).toHaveLength(3);
  });
  it("an older answer never replaces a newer one", async () => {
    const late: { give?: (r: Reply) => void } = {};
    let first = true;
    const s = server(() => {
      if (!first) return shows(page(5, [said(1), said(2)]));
      first = false;
      return new Promise<Reply>((resolve) => { late.give = resolve; });
    });
    const watch = createConversationWatch(page(3, [said(1)]), null, s.ports);
    const slow = watch.check();
    await watch.check();
    late.give?.(shows(page(4, [said(1)])));
    await slow;
    expect(watch.get().page.version).toBe(5);
    expect(mergeLatest(page(5, [said(1), said(2)]), page(4, [said(1)])).version).toBe(5);
  });
  it("a failed check, or an answer over 15 seconds old, says it can't check and since when; the next good one clears it", async () => {
    expect(POLL_MS + WAIT_MS).toBeLessThanOrEqual(FRESH_MS);
    let reply: Reply | "never" = same;
    const s = server(() => (reply === "never" ? new Promise<Reply>(() => undefined) : reply));
    const watch = createConversationWatch(page(3, []), null, s.ports);
    watch.look(true);
    await vi.advanceTimersByTimeAsync(10);
    const good = watch.get().checkedAt;
    reply = null;
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(watch.get()).toMatchObject({ signal: "unknown", checkedAt: good });
    reply = same;
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(watch.get().signal).toBe("current");
    reply = "never";
    await vi.advanceTimersByTimeAsync(FRESH_MS);
    expect(watch.get().signal).toBe("unknown");
  });
  it("taken off the job: it is gone and nothing more is asked", async () => {
    const s = server(() => ok({ kind: "gone" }));
    const watch = createConversationWatch(page(3, [said(1)]), null, s.ports);
    watch.look(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(watch.get().gone).toBe(true);
    expect(s.asked).toHaveLength(1);
  });
  it("one not started yet asks by who it is for, and becomes the real one when somebody writes", async () => {
    const target = { kind: "team", job: "j" } as const;
    let reply = same;
    const s = server(() => reply);
    const watch = createConversationWatch(page(0, [], { id: null }), target, s.ports);
    await watch.check();
    expect(s.asked[0]?.path).toBe("/api/messages/new?kind=team&job=j&known=0");
    reply = shows(page(1, [said(1)]));
    await watch.check();
    expect(watch.get().page).toMatchObject({ id: ID, messages: [{ seq: 1 }] });
  });
});

describe("what is on the screen", () => {
  it("older messages someone opened stay above the latest ones, unless there is a gap between", () => {
    const shown = mergeOlder(page(3, [said(51), said(52)], { older: true }), page(3, [said(49), said(50)], { older: false }));
    expect(shown.messages.map((m) => m.seq)).toEqual([49, 50, 51, 52]);
    expect(shown.older).toBe(false);
    expect(mergeLatest(shown, page(4, [said(51), said(52), said(53)], { older: true }))).toMatchObject({ version: 4, older: false, messages: [{ seq: 49 }, { seq: 50 }, { seq: 51 }, { seq: 52 }, { seq: 53 }] });
    expect(mergeLatest(shown, page(9, [said(60), said(61)], { older: true }))).toMatchObject({ older: true, messages: [{ seq: 60 }, { seq: 61 }] });
  });
  it("seconds left counts down and stops at 0", () => {
    const at = 1_000_000;
    expect([0, 12_000, 59_999, 60_000, 90_000].map((ms) => secondsLeftAt(said(1, { secondsLeft: 60 }), at, at + ms))).toEqual([60, 48, 1, 0, 0]);
  });
});

describe("sending", () => {
  /** Keeps messages by id, as send_message does, and can lose its answer after saving. */
  function keeper() {
    const kept: Message[] = [];
    const state = { lose: false, down: false };
    const s = server(({ path, body }) => {
      if (state.down) return null;
      if (path === "/api/messages/send") {
        const input = body as { id: string; body: string };
        if (!kept.some((m) => m.id === input.id)) kept.push(said(kept.length + 1, { id: input.id, mine: true, body: input.body }));
        return state.lose ? null : ok({ ok: true, conversation: ID, seq: kept.length });
      }
      return shows(page(kept.length, [...kept]));
    });
    return { ...s, kept, state };
  }

  it("shows the message once the server has it", async () => {
    const k = keeper();
    const watch = createConversationWatch(page(0, [], { id: null }), { kind: "team", job: "j" }, k.ports);
    expect(await watch.send(draft)).toEqual({ kind: "sent" });
    expect(k.asked[0]?.body).toEqual({ id: MINE, to: { kind: "team", job: "j" }, body: "Running 15 late", files: [], forOwner: null });
    expect(watch.get().page).toMatchObject({ id: ID, messages: [{ body: "Running 15 late" }] });
  });
  it("a send whose answer was lost is one message after Try again", async () => {
    const k = keeper();
    const watch = createConversationWatch(page(0, []), null, k.ports);
    k.state.lose = true;
    expect(await watch.send(draft)).toEqual({ kind: "failed" });
    k.state.lose = false;
    expect(await watch.send(draft)).toEqual({ kind: "sent" });
    expect(k.kept).toHaveLength(1);
    expect(watch.get().page.messages).toHaveLength(1);
  });
  it("words changed after a lost answer are never dropped: it says the first ones had gone", async () => {
    const k = keeper();
    const watch = createConversationWatch(page(0, []), null, k.ports);
    k.state.lose = true;
    await watch.send(draft);
    k.state.lose = false;
    expect(await watch.send({ ...draft, body: "Running 30 late" })).toEqual({ kind: "earlier" });
    expect(k.kept.map((m) => m.body)).toEqual(["Running 15 late"]);
  });
  it("saved is sent, even when the check after it gets no answer", async () => {
    const s = server(({ path }) => (path.endsWith("/send") ? ok({ ok: true, conversation: ID, seq: 1 }) : null));
    expect(await createConversationWatch(page(0, []), null, s.ports).send(draft)).toEqual({ kind: "sent" });
  });
  it("a refusal says why, no access ends it, and signed out keeps the words", async () => {
    const answering = (reply: Reply) => createConversationWatch(page(0, []), null, server(() => reply).ports);
    expect(await answering(ok({ ok: false, reason: "too_fast", message: "Wait." })).send(draft)).toEqual({ kind: "refused", message: "Wait." });
    const gone = answering(ok({ ok: false, reason: "gone", message: "x" }));
    await gone.send(draft);
    expect(gone.get().gone).toBe(true);
    const out = answering({ status: 401, body: { error: "x", signedOut: true } });
    expect(await out.send(draft)).toEqual({ kind: "signed-out" });
    expect(out.get().signedOut).toBe(true);
    for (const reply of [null, { status: 500, body: { error: "x" } }, { status: 200, body: "<html>" }]) expect(await answering(reply).send(draft)).toEqual({ kind: "failed" });
  });
});

describe("reading", () => {
  it("marks up to the newest message once, only while it is being looked at, and tells the bar", async () => {
    let now = page(3, [said(1), said(2)]);
    const s = server(({ body }) => (body === null ? shows(now) : ok({ ok: true })));
    const watch = createConversationWatch(now, null, s.ports);
    watch.read(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(posts(s.asked, "read")).toEqual([]);
    watch.look(true);
    await vi.advanceTimersByTimeAsync(POLL_MS * 3);
    expect(posts(s.asked, "read").map((a) => a.body?.seq)).toEqual([2]);
    expect(s.told).toHaveBeenCalledTimes(1);
    // Scrolled up: a new one isn't read until they are back at the end.
    watch.read(false);
    now = page(4, [said(1), said(2), said(3)]);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(posts(s.asked, "read")).toHaveLength(1);
    watch.read(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(posts(s.asked, "read").map((a) => a.body?.seq)).toEqual([2, 3]);
  });
  it("one that didn't go through is tried again with the next check", async () => {
    let down = true;
    const s = server(({ body }) => (body === null ? same : down ? null : ok({ ok: true })));
    const watch = createConversationWatch(page(3, [said(1)]), null, s.ports);
    watch.read(true);
    watch.look(true);
    await vi.advanceTimersByTimeAsync(10);
    down = false;
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(s.told).toHaveBeenCalledTimes(1);
  });
});

describe("changing one's own message", () => {
  it("edits and unsends by its id, then shows it as it now is", async () => {
    const s = server(({ body }) => (body === null ? shows(page(4, [said(1, { body: "New", edited: true })])) : ok({ ok: true })));
    const watch = createConversationWatch(page(3, [said(1)]), null, s.ports);
    expect(await watch.edit("m1", "New")).toBeNull();
    expect(await watch.unsend("m1")).toBeNull();
    expect(posts(s.asked).map((a) => a.body)).toEqual([{ intent: "edit", id: "m1", body: "New" }, { intent: "unsend", id: "m1" }]);
    expect(watch.get().page.messages[0]?.body).toBe("New");
  });
  it("no reply needed is saved up to the message on the screen, and the tags are checked", async () => {
    const s = server(({ body }) => (body === null ? same : ok({ ok: true })));
    const watch = createConversationWatch(page(3, [said(1)]), null, s.ports);
    expect(await watch.answered(1)).toBeNull();
    expect(posts(s.asked).map((a) => a.body)).toEqual([{ intent: "answered", seq: 1 }]);
    expect(s.told).toHaveBeenCalledTimes(1);
  });
  it("too late is said, and so is no signal", async () => {
    const late = createConversationWatch(page(3, [said(1)]), null, server(() => ok({ ok: false, reason: "too_late", message: "Too late." })).ports);
    expect(await late.edit("m1", "New")).toBe("Too late.");
    const none = createConversationWatch(page(3, [said(1)]), null, server(() => null).ports);
    expect(await none.unsend("m1")).toContain("didn’t go through");
  });
});
