// The office inbox (Phase 6A spec §6): what is shown, counted and found, and how it keeps itself up to date.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInboxWatch, FIND_PAUSE_MS, INBOX_POLL_MS, type InboxAnswer } from "~/lib/inbox-watch";
import type { Reply } from "~/lib/conversation-watch";
import { filterInbox, forOwnerLabel, inboxCounts, inboxSections, jobRowOrder, previewOf, shapeTargets, targetWords, conversationPath, whoSees, writeTo, type MessageRow } from "~/lib/messages";

const JOHN = { id: "john", name: "John Osborn" };
const MARY = { id: "mary", name: "Mary Osborn" };
const row = (id: string, change: Partial<MessageRow> = {}): MessageRow => ({
  id, kind: "homeowner", job: { id: "j", name: "Kitchen remodel" }, company: null, person: null, name: null, closed: false,
  people: [{ id: "d", name: "Dana Miller", role: "homeowner" }],
  last: { seq: 1, author: "Dana Miller", mine: false, fromOffice: false, body: "Hi", photos: 0, pdfs: 0, at: "2027-03-04T14:58:00Z", unsent: false },
  needsAnswer: false, waitingSince: null, forOwners: [], unread: 0, ...change,
});
const waiting = (id: string, change: Partial<MessageRow> = {}) => row(id, { needsAnswer: true, waitingSince: "2027-03-04T14:58:00Z", ...change });
const channel = (id: string, unread = 0) => row(id, { kind: "private", job: null, name: "Leadership", unread });
const ids = (rows: MessageRow[]) => rows.map((r) => r.id);

describe("what the inbox shows", () => {
  const rows = [waiting("a", { forOwners: [JOHN] }), waiting("b"), waiting("m", { forOwners: [MARY] }), channel("quiet"), channel("loud", 2), row("c")];
  const john = { id: "john", role: "owner" } as const;
  const office = { id: "karen", role: "office" } as const;

  it("filters and counts agree", () => {
    for (const viewer of [john, office]) {
      const counts = inboxCounts(rows, viewer);
      expect(counts["needs-answer"]).toBe(filterInbox(rows, "needs-answer", viewer).length);
      expect(counts["for-me"]).toBe(filterInbox(rows, "for-me", viewer).length);
      expect(counts.private).toBe(filterInbox(rows, "private", viewer).length);
    }
    expect(ids(filterInbox(rows, "needs-answer", office))).toEqual(["a", "b", "m"]);
  });
  it("an owner's own, and every owner's to the office", () => {
    expect(ids(filterInbox(rows, "for-me", john))).toEqual(["a"]);
    expect(ids(filterInbox(rows, "for-me", office))).toEqual(["a", "m"]);
    expect(forOwnerLabel(john, [JOHN, MARY])).toBe("For John");
    expect(forOwnerLabel(office, [JOHN])).toBe("For John");
    expect(forOwnerLabel(office, [JOHN, MARY])).toBe("For an owner");
  });
  it("everything, in its parts: a private channel stays apart, and shows only while something in it is unread", () => {
    expect(inboxSections(rows, "all", office).map((s) => [s.title, ids(s.rows)])).toEqual([
      ["Needs an answer", ["a", "b", "m"]],
      ["Private channels", ["loud"]],
      ["Answered", ["c"]],
    ]);
    expect(inboxSections(rows, "private", office).map((s) => [s.title, ids(s.rows)])).toEqual([["Private channels", ["quiet", "loud"]]]);
    expect(inboxSections([row("c")], "all", office).map((s) => s.title)).toEqual(["Answered"]);
  });
  it("on a job: what needs an answer, then the newest", () => {
    const at = (id: string, when: string, change: Partial<MessageRow> = {}) => row(id, { ...change, last: { ...(row(id).last ?? neverNull()), at: when } });
    expect(ids([at("old", "2027-03-01T10:00:00Z"), at("new", "2027-03-03T10:00:00+00:00"), at("waits", "2027-02-01T10:00:00Z", { needsAnswer: true })].sort(jobRowOrder))).toEqual(["waits", "new", "old"]);
  });
});
function neverNull(): never {
  throw new Error("no last message");
}

describe("the office's words", () => {
  const office = { id: "karen", role: "office" } as const;
  it("a crew person's own conversation needs no name before their words", () => {
    const direct = row("x", { kind: "direct", job: null, person: { id: "m", name: "Marcus Tate" } });
    expect(previewOf(direct)).toBe("Hi");
    expect(previewOf({ ...direct, last: { ...(direct.last ?? neverNull()), author: "Karen Bell", fromOffice: true } })).toBe("Karen: Hi");
  });
  it("who will see it, and who the box writes to", () => {
    const crew = [{ id: "m", name: "Marcus Tate", role: "crew" as const }];
    const company = row("x", { kind: "company", company: { id: "r", name: "Ridgeway Plumbing" }, people: [] });
    const two = row("x", { people: [...row("x").people, { id: "s", name: "Sam Miller", role: "homeowner" }] });
    expect(whoSees(company)).toBe("Only Ridgeway Plumbing and the office will see this.");
    expect(whoSees(two)).toBe("Only Dana and Sam Miller and the office will see this.");
    expect(whoSees(row("x", { kind: "team", people: crew }))).toBe("Everyone on the job and the office will see this.");
    expect(whoSees(row("x", { kind: "direct", person: { id: "m", name: "Marcus Tate" }, people: crew }))).toBe("Only Marcus Tate and the office will see this.");
    expect([writeTo(two, office, null), writeTo(company, office, null), writeTo(row("x", { kind: "direct", person: { id: "m", name: "Marcus Tate" }, people: crew }), office, null)]).toEqual(["Write to Dana and Sam", "Write to Ridgeway Plumbing", "Write to Marcus"]);
  });
});

describe("who a new message can go to", () => {
  const job = { id: "j", name: "Boiling Springs bath" };
  const raw = [
    { kind: "team", company: null, people: [{ id: "b", name: "Ben Hale", role: "crew" }, { id: "m", name: "Marcus Tate", role: "crew" }], conversation: null },
    { kind: "company", company: { id: "r", name: "Ridgeway Plumbing" }, people: [{ id: "l", name: "Luis Ortega", role: "sub" }], conversation: "c1" },
    { kind: "homeowner", company: null, people: [{ id: "h", name: "Lee Harmon", role: "homeowner" }], conversation: null },
  ];
  it("names each, and opens the one already started or a new one", () => {
    const targets = shapeTargets(raw, job);
    expect(targets.map(targetWords)).toEqual([
      { title: "The job team", line: "Ben and Marcus" },
      { title: "Ridgeway Plumbing", line: "Luis Ortega" },
      { title: "The homeowner", line: "Lee Harmon" },
    ]);
    expect(targets.map((t) => conversationPath("office", t))).toEqual(["/office/messages/new?kind=team&job=j", "/office/messages/c1", "/office/messages/new?kind=homeowner&job=j"]);
    const [, company] = targets;
    if (company === undefined) throw new Error("no company");
    expect(conversationPath("office", { ...company, id: null })).toBe("/office/messages/new?kind=company&job=j&company=r");
  });
  it("refuses more than it should hold", () => {
    expect(() => shapeTargets([{ ...raw[0], email: "x" }], job)).toThrow(/email/);
  });
});

describe("keeping it up to date", () => {
  const answer = (rows: MessageRow[], older = false): InboxAnswer => ({ rows, older, readAt: new Date().toISOString() });
  function server(reply: (query: URLSearchParams) => Reply | Promise<Reply>) {
    const asked: string[] = [];
    return { asked, ports: { ask: async (path: string) => { asked.push(path); return Promise.resolve(reply(new URL(path, "https://x").searchParams)); }, now: () => Date.now() } };
  }
  const ok = (body: unknown): Reply => ({ status: 200, body });
  beforeEach(() => { vi.useFakeTimers({ now: new Date("2027-03-04T15:00:00Z") }); });
  afterEach(() => { vi.useRealTimers(); });

  it("asks every 15 seconds while looked at, and keeps what it has when no answer comes", async () => {
    let reply: Reply = ok(answer([row("b")]));
    const s = server(() => reply);
    const inbox = createInboxWatch(answer([row("a")]), s.ports);
    inbox.look(true);
    await vi.advanceTimersByTimeAsync(10);
    expect(ids(inbox.get().rows)).toEqual(["b"]);
    reply = null;
    await vi.advanceTimersByTimeAsync(INBOX_POLL_MS);
    expect(inbox.get()).toMatchObject({ signal: "unknown", rows: [{ id: "b" }] });
    inbox.look(false);
    await vi.advanceTimersByTimeAsync(INBOX_POLL_MS * 4);
    expect(s.asked).toHaveLength(2);
  });
  it("finding asks the server once typing stops, and says when nothing matches", async () => {
    const s = server((q) => ok(answer(q.get("find") === "boil" ? [row("x")] : q.get("find") === null ? [row("a")] : [])));
    const inbox = createInboxWatch(answer([row("a")]), s.ports);
    for (const typed of ["b", "bo", "boil"]) {
      inbox.find(typed);
      await vi.advanceTimersByTimeAsync(50);
    }
    expect(inbox.get().finding).toBe(true);
    await vi.advanceTimersByTimeAsync(FIND_PAUSE_MS);
    expect(s.asked).toEqual(["/api/messages/inbox?find=boil"]);
    expect(inbox.get()).toMatchObject({ finding: false, found: "boil", rows: [{ id: "x" }] });
    inbox.find("zzz");
    await vi.advanceTimersByTimeAsync(FIND_PAUSE_MS + 1);
    expect(inbox.get()).toMatchObject({ found: "zzz", rows: [] });
    inbox.find("  ");
    await vi.advanceTimersByTimeAsync(FIND_PAUSE_MS + 1);
    expect(inbox.get()).toMatchObject({ found: "", rows: [{ id: "a" }] });
  });
  it("an answer about an earlier search never shows", async () => {
    const slow: { give?: (r: Reply) => void } = {};
    const s = server((q) => (q.get("find") === "a" ? new Promise<Reply>((resolve) => { slow.give = resolve; }) : ok(answer([row("right")]))));
    const inbox = createInboxWatch(answer([]), s.ports);
    inbox.find("a");
    await vi.advanceTimersByTimeAsync(FIND_PAUSE_MS + 1);
    inbox.find("ab");
    await vi.advanceTimersByTimeAsync(FIND_PAUSE_MS + 1);
    slow.give?.(ok(answer([row("wrong")])));
    await vi.advanceTimersByTimeAsync(1);
    expect(ids(inbox.get().rows)).toEqual(["right"]);
  });
  it("older ones are added under what is there, and stay as it checks", async () => {
    const old = row("old", { last: { ...(row("old").last ?? neverNull()), at: "2027-01-01T00:00:00Z" } });
    const s = server((q) => ok(q.has("before") ? answer([old]) : answer([waiting("w"), row("a")], true)));
    const inbox = createInboxWatch(answer([waiting("w"), row("a")], true), s.ports);
    expect(await inbox.more()).toBe(true);
    // Before the oldest answered one: those that wait are always all there.
    expect(s.asked[0]).toBe("/api/messages/inbox?before=2027-03-04T14%3A58%3A00Z");
    expect(inbox.get()).toMatchObject({ older: false, rows: [{ id: "w" }, { id: "a" }, { id: "old" }] });
    await inbox.check();
    expect(inbox.get()).toMatchObject({ older: false, rows: [{ id: "w" }, { id: "a" }, { id: "old" }] });
  });
});
