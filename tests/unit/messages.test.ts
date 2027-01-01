// The words and shapes of messages (Phase 6A spec §6–§8), and the server's answers about them.
import { redirect } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { agoLabel, authorLabel, conversationPath, dayLabel, emptyWords, leftLabel, ownerNames, peopleLine, previewOf, SEND_REFUSALS, shapeChannelPeople, shapeConversation, shapeRows, sizeLabel, titleOf, writeTo, type ConversationHead, type MessageRow } from "~/lib/messages";
import { answerInJson } from "~/lib/message-answers.server";
import { channelSchema, editMessage, invalidMessage, messageTargetSchema, readConversation, sendMessage, sendMessageSchema } from "~/lib/messages.server";
import { fakeSupabase, PostgresRefusal, type FakeSupabase } from "./support/supabase-http";

const ID = "8d7a3c1e-2f4b-4c6d-9e8f-0a1b2c3d4e5f";
const JOB = "1c0f6a52-7f0e-4f0e-8a53-6a0f3c1d2e3f";
const DANA = { id: "00000000-0000-4000-8000-000000000001", name: "Dana Miller", role: "homeowner" };
const SAM = { id: "00000000-0000-4000-8000-000000000002", name: "Sam Miller", role: "homeowner" };
const BEN = { id: "00000000-0000-4000-8000-000000000003", name: "Ben Kowalski", role: "crew_lead" };

const head = { id: ID, kind: "homeowner", job: { id: JOB, name: "Kitchen remodel" }, company: null, person: null, name: null, people: [DANA, SAM], closed: false };
const last = { seq: 4, author: "Dana Miller", mine: false, from_office: false, body: "Is this the right side?", photos: 0, pdfs: 0, at: "2027-03-04T14:58:00+00:00", unsent: false };
const row = { ...head, last, needs_answer: true, waiting_since: "2027-03-04T14:58:00+00:00", for_owners: [], unread: 1 };
const message = {
  id: ID, seq: 1, author: "Dana Miller", role: "homeowner", mine: false, from_office: false, for_owner: null, body: "Hi",
  files: [{ id: ID, name: "Fixture list.pdf", mime: "application/pdf", small: null, large: null }], sent_at: "2027-03-04T14:58:00+00:00", edited: false, unsent: false, seconds_left: 0,
};
const page = { ...head, can_write: true, owners: [], homeowner_emails_off: false, version: 3, older: false, messages: [message] };

const shaped = (change: Partial<typeof row> = {}): MessageRow => {
  const [first] = shapeRows([{ ...row, ...change }]);
  if (first === undefined) throw new Error("no row");
  return first;
};

describe("shapes", () => {
  it("a page and a list come through as Postgres gives them", () => {
    expect(shapeConversation(page)).toMatchObject({ id: ID, canWrite: true, version: 3, people: [DANA, SAM], messages: [{ body: "Hi", secondsLeft: 0, files: [{ name: "Fixture list.pdf" }] }] });
    expect(shaped()).toMatchObject({ needsAnswer: true, unread: 1, last: { author: "Dana Miller" } });
  });
  it("one not started yet has no id and nothing said", () => {
    expect(shapeConversation({ ...page, id: null, version: 0, messages: [] })).toMatchObject({ id: null, messages: [] });
    expect(shaped({ id: null as never, last: null as never }).last).toBeNull();
  });
  it("a page with an unknown field is refused, at any depth", () => {
    expect(() => shapeConversation({ ...page, readers: [] })).toThrow("more than it should");
    expect(() => shapeConversation({ ...page, messages: [{ ...message, author_id: ID }] })).toThrow("more than it should");
    expect(() => shapeConversation({ ...page, messages: [{ ...message, files: [{ ...message.files[0], path: "x" }] }] })).toThrow("more than it should");
    expect(() => shapeConversation({ ...page, people: [{ ...DANA, email: "x" }] })).toThrow("more than it should");
    expect(() => shapeRows([{ ...row, members: 3 }])).toThrow("more than it should");
    expect(() => shapeRows([{ ...row, last: { ...last, files: [] } }])).toThrow("more than it should");
  });
});

describe("previewOf", () => {
  const preview = (change: Partial<typeof last>) => previewOf(shaped({ last: { ...last, ...change } }));
  it("says who, by first name, and what", () => {
    expect(preview({})).toBe("Dana: Is this the right side?");
    expect(preview({ mine: true })).toBe("You: Is this the right side?");
    expect(preview({ body: "One\n\n  two" })).toBe("Dana: One two");
  });
  it('a photo alone previews as "2 photos", a PDF by "PDF", never its name', () => {
    expect(preview({ body: null as never, photos: 2 })).toBe("Dana: 2 photos");
    expect(preview({ body: null as never, photos: 1 })).toBe("Dana: 1 photo");
    expect(preview({ body: null as never, pdfs: 1 })).toBe("Dana: PDF");
    expect(preview({ body: null as never, photos: 1, pdfs: 2 })).toBe("Dana: 1 photo, 2 PDFs");
    expect(preview({ body: "Rough-in is done.", photos: 2 })).toBe("Dana: Rough-in is done. 2 photos");
  });
  it("one taken back, and nothing said yet", () => {
    expect(preview({ unsent: true, body: null as never })).toBe("Dana Miller unsent a message");
    expect(preview({ unsent: true, body: null as never, mine: true })).toBe("You unsent a message");
    expect(previewOf(shaped({ last: null as never }))).toBeNull();
  });
});

describe("agoLabel, in the company's time zone", () => {
  const now = new Date("2027-03-04T15:24:00Z");
  const label = (at: string, waiting = false) => agoLabel(at, now, "America/New_York", { waiting });
  it("the time today, the day this week, then the date", () => {
    expect(label("2027-03-04T14:58:00Z")).toBe("9:58 AM");
    expect(label("2027-03-04T04:30:00Z")).toBe("Wed");
    expect(label("2027-02-26T15:00:00Z")).toBe("Fri");
    // A week ago today: its weekday would read as today.
    expect(label("2027-02-25T15:00:00Z")).toBe("Feb 25");
    expect(label("2026-12-04T15:00:00Z")).toBe("Dec 4, 2026");
  });
  it("one waiting for an answer keeps its time all week", () => {
    expect(label("2027-03-03T21:52:00Z", true)).toBe("Wed 4:52 PM");
    expect(label("2027-02-20T21:52:00Z", true)).toBe("Feb 20");
  });
});

describe("titleOf and peopleLine", () => {
  const office = { id: "00000000-0000-4000-8000-000000000009", role: "office" } as const;
  const of = (change: Partial<typeof head>): ConversationHead => shapeConversation({ ...page, ...change });
  it("homeowners by name, sharing a last name once", () => {
    expect(titleOf(of({}), office)).toBe("Dana and Sam Miller");
    expect(titleOf(of({ people: [DANA] }), office)).toBe("Dana Miller");
    expect(titleOf(of({ people: [DANA, { ...SAM, name: "Sam Reed" }] }), office)).toBe("Dana Miller and Sam Reed");
    expect(titleOf(of({ people: [DANA, SAM, { ...BEN, name: "Lee" }] }), office)).toBe("Dana Miller, Sam Miller and Lee");
    expect(titleOf(of({ people: [] }), office)).toBe("Kitchen remodel");
    expect(peopleLine(of({}), office)).toBe("Homeowners · Kitchen remodel");
    expect(peopleLine(of({ people: [DANA] }), office)).toBe("Homeowner · Kitchen remodel");
  });
  it("to the homeowner it is their project, and who else is in it", () => {
    expect(titleOf(of({}), { id: DANA.id, role: "homeowner" })).toBe("Kitchen remodel");
    expect(peopleLine(of({}), { id: DANA.id, role: "homeowner" })).toBe("You, Sam and the office");
    expect(peopleLine(of({ people: [DANA] }), { id: DANA.id, role: "homeowner" })).toBe("You and the office");
  });
  it("a job's team, a trade partner and one person", () => {
    const team = of({ kind: "team", people: [BEN] });
    expect([titleOf(team, office), peopleLine(team, office)]).toEqual(["Kitchen remodel", "Job team · 1 crew"]);
    expect(peopleLine(team, { id: BEN.id, role: "crew_lead" })).toBe("Everyone on the job and the office");
    const partner = of({ kind: "company", company: { id: ID, name: "Ridgeway Plumbing" } as never, people: [] });
    expect([titleOf(partner, office), peopleLine(partner, office)]).toEqual(["Ridgeway Plumbing", "Trade partner · Kitchen remodel"]);
    expect([titleOf(partner, { id: ID, role: "sub" }), peopleLine(partner, { id: ID, role: "sub" })]).toEqual(["Kitchen remodel", "Ridgeway Plumbing and the office"]);
    const direct = of({ kind: "direct", job: null as never, person: { id: BEN.id, name: BEN.name } as never, people: [BEN] });
    expect([titleOf(direct, office), peopleLine(direct, office)]).toEqual(["Ben Kowalski", "Crew · direct"]);
    expect(titleOf(direct, { id: BEN.id, role: "crew_lead" })).toBe("The office");
  });
  it("a private channel says so, and who is in it", () => {
    const me = { ...office, role: "owner" } as const;
    const channel = of({ kind: "private", job: null as never, name: "Leadership" as never, people: [BEN, { id: me.id, name: "John Osborn", role: "owner" }] });
    expect([titleOf(channel, me), peopleLine(channel, me)]).toEqual(["Leadership", "Private · you, Ben"]);
    expect(peopleLine({ ...channel, people: channel.people.slice(1) }, me)).toBe("Private · only you");
  });
});

describe("words in a conversation (locked mockups CrewThread, Homeowner, Partner and States)", () => {
  const john = { id: "j1", name: "John Osborn" };
  const crew = { id: BEN.id, role: "crew" } as const;
  const conversation = shapeConversation({ ...page, owners: [john] });
  it("who wrote it: You, the office and owners by their place, everyone else by name", () => {
    const [m] = conversation.messages;
    if (m === undefined) throw new Error("no message");
    expect(authorLabel({ ...m, mine: true })).toBe("You");
    expect(authorLabel({ ...m, author: "Karen Bell", role: "office" })).toBe("Karen Bell · Office");
    expect(authorLabel({ ...m, author: "John Osborn", role: "owner" })).toBe("John Osborn · Owner");
    expect(authorLabel(m)).toBe("Dana Miller");
  });
  it("the day: today, yesterday, then the date", () => {
    const now = new Date("2027-03-04T15:24:00Z");
    expect(["2027-03-04T05:30:00Z", "2027-03-04T04:30:00Z", "2027-03-01T12:12:00Z", "2026-12-04T15:00:00Z"].map((at) => dayLabel(at, now, "America/New_York"))).toEqual(["Today", "Yesterday", "Mon, Mar 1", "Fri, Dec 4, 2026"]);
  });
  it("owners by first name, whole when two share it", () => {
    expect(ownerNames([john])).toEqual(["John"]);
    expect(ownerNames([john, { id: "j2", name: "John Reed" }, { id: "m", name: "Mary Osborn" }])).toEqual(["John Osborn", "John Reed", "Mary"]);
  });
  it("who the box writes to", () => {
    expect(writeTo(conversation, { id: DANA.id, role: "homeowner" }, null)).toBe("Write to the office");
    expect(writeTo(conversation, { id: DANA.id, role: "homeowner" }, "John")).toBe("Write to John");
    expect(writeTo({ ...conversation, kind: "team" }, crew, null)).toBe("Write to everyone on the job");
    expect(writeTo({ ...conversation, kind: "private", name: "Leadership" }, crew, null)).toBe("Write to Leadership");
  });
  it("nobody has written yet: who will see it", () => {
    expect(emptyWords(conversation)).toBe("Ask a question or send a photo. The office and John will both see it.");
    expect(emptyWords({ ...conversation, owners: [] })).toBe("Ask a question or send a photo. The office will see it.");
    expect(emptyWords({ ...conversation, kind: "team", owners: [] })).toBe("Everyone on the job and the office will see what’s written here.");
    expect(emptyWords({ ...conversation, kind: "private", owners: [] })).toBe("Only the people in this channel will see what’s written here.");
  });
  it("the minute, and a file's size", () => {
    expect([60, 48, 5].map(leftLabel)).toEqual(["1:00 left", "0:48 left", "0:05 left"]);
    expect([300, 2_201_000, 15 * 1024, 26_214_400].map(sizeLabel)).toEqual(["1 KB", "2.1 MB", "15 KB", "25 MB"]);
  });
  it("its address, started or not", () => {
    const [started] = shapeRows([row]);
    if (started === undefined) throw new Error("no row");
    expect(conversationPath("portal", started)).toBe(`/portal/messages/${ID}`);
    expect(conversationPath("portal", { ...started, id: null })).toBe(`/portal/messages/new?kind=homeowner&job=${JOB}`);
    expect(conversationPath("sub", { ...started, id: null, kind: "company" })).toBe(`/sub/messages/new?kind=company&job=${JOB}`);
    expect(conversationPath("field", { ...started, id: null, kind: "direct", job: null })).toBe("/field/messages/new?kind=direct");
  });
});

describe("what a send may hold", () => {
  const ok = { id: ID, to: { conversation: ID }, body: " Hi\r\nthere ", files: [], forOwner: null };
  it("words or files, trimmed, up to 4,000 characters with an emoji counted once", () => {
    expect(sendMessageSchema.parse(ok).body).toBe("Hi\nthere");
    expect(sendMessageSchema.safeParse({ ...ok, body: "  " }).success).toBe(false);
    expect(sendMessageSchema.parse({ ...ok, body: "  ", files: [ID] }).body).toBeNull();
    expect(sendMessageSchema.safeParse({ ...ok, body: "😀".repeat(4000) }).success).toBe(true);
    expect(sendMessageSchema.safeParse({ ...ok, body: "😀".repeat(4001) }).success).toBe(false);
  });
  it("no more than 10 files, and none twice", () => {
    const files = Array.from({ length: 10 }, () => crypto.randomUUID());
    expect(sendMessageSchema.safeParse({ ...ok, files }).success).toBe(true);
    expect(sendMessageSchema.safeParse({ ...ok, files: [...files, crypto.randomUUID()] }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ ...ok, files: [ID, ID] }).success).toBe(false);
  });
  it("says what is wrong in plain words, and never a schema's own", () => {
    const words = (input: unknown) => {
      const parsed = sendMessageSchema.safeParse(input);
      return parsed.success ? null : invalidMessage(parsed.error);
    };
    expect(words({ ...ok, body: "" })).toEqual({ ok: false, reason: "invalid", message: "Write something or add a file." });
    expect(words({ ...ok, body: "x".repeat(4001) })?.message).toBe("A message can be up to 4,000 characters.");
    expect(words({ ...ok, files: Array.from({ length: 11 }, () => crypto.randomUUID()) })?.message).toBe("A message can have up to 10 files.");
    for (const broken of [null, { ...ok, id: "x" }, { ...ok, body: 4 }]) expect(words(broken)?.message).toBe("That message couldn’t be read. Please try again.");
  });
  it("goes to one place, described whole", () => {
    for (const to of [{ conversation: ID }, { kind: "team", job: JOB }, { kind: "homeowner", job: JOB }, { kind: "company", job: JOB, company: ID }, { kind: "direct", person: ID }]) expect(messageTargetSchema.safeParse(to).success).toBe(true);
    for (const to of [{}, { kind: "private", job: JOB }, { kind: "company", job: JOB }, { kind: "team", job: JOB, person: ID }, { conversation: ID, kind: "team", job: JOB }]) expect(messageTargetSchema.safeParse(to).success).toBe(false);
  });
});

const state = (rpc: FakeSupabase["rpc"]): FakeSupabase => ({ tables: { files: [{ id: ID, byte_size: 2_201_000 }] }, rpc, storage: {} });
const ctx = (fake: FakeSupabase) => ({ supabase: fakeSupabase(fake), user: { id: DANA.id, email: "", role: "homeowner" as const, displayName: "Dana Miller", subCompanyId: null } });
const refuse = (code: string) => () => {
  throw new PostgresRefusal(code, "refused in words nobody should see");
};

describe("the server's answers", () => {
  it("a conversation: its page with each PDF's size, nothing new, or gone", async () => {
    expect(await readConversation(ctx(state({ conversation_page: () => page })), ID, {})).toMatchObject({ kind: "page", page: { messages: [{ files: [{ bytes: 2_201_000 }] }] } });
    expect(await readConversation(ctx(state({ conversation_page: () => ({ unchanged: true }) })), ID, { known: 3 })).toEqual({ kind: "same" });
    expect(await readConversation(ctx(state({ conversation_page: refuse("42501") })), ID, {})).toEqual({ kind: "gone" });
    await expect(readConversation(ctx(state({ conversation_page: refuse("57014") })), ID, {})).rejects.toThrow();
  });
  it("a refused send says why in plain words, and one that isn't theirs is gone", async () => {
    const input = sendMessageSchema.parse({ id: ID, to: { conversation: ID }, body: "Hi", files: [], forOwner: null });
    expect(await sendMessage(ctx(state({ send_message: () => ({ ok: true, conversation: ID, seq: 5 }) })), input)).toEqual({ ok: true, conversation: ID, seq: 5 });
    for (const reason of ["too_fast", "closed", "nobody", "files"] as const) {
      expect(await sendMessage(ctx(state({ send_message: () => ({ ok: false, reason }) })), input)).toEqual({ ok: false, reason, message: SEND_REFUSALS[reason] });
    }
    expect(await sendMessage(ctx(state({ send_message: refuse("42501") })), input)).toMatchObject({ ok: false, reason: "gone" });
    expect(await editMessage(ctx(state({ edit_message: () => ({ ok: false, reason: "too_late" }) })), { id: ID, body: "x" })).toMatchObject({ ok: false, reason: "too_late" });
  });
  it("is JSON, never kept by the browser, even signed out or broken, and a failure's details are not logged", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const signedOut = await answerInJson(new Request("https://app.test/api/messages/unread"), "test", () => Promise.resolve({ body: 1 }), () => {
      throw redirect("/auth/sign-in", { headers: { "Set-Cookie": "a=1" } });
    });
    expect(signedOut.init?.status).toBe(401);
    expect(new Headers(signedOut.init?.headers).get("Cache-Control")).toBe("private, no-store");
    expect(new Headers(signedOut.init?.headers).get("Set-Cookie")).toBe("a=1");
    const session = { ...ctx(state({})), headers: new Headers() };
    const broken = await answerInJson(new Request("https://app.test/"), "test", () => Promise.reject(new PostgresRefusal("57014", "secret words")), () => Promise.resolve(session));
    expect(broken.init?.status).toBe(500);
    expect(JSON.stringify(broken.data) + JSON.stringify(logged.mock.calls)).not.toContain("secret words");
    logged.mockRestore();
  });
});

describe("a private channel", () => {
  const ben = { id: "b", name: "Ben Kowalski", role: "crew_lead", company: null, active: true, removable: true };
  it("people are checked field by field", () => {
    expect(shapeChannelPeople([ben])).toEqual([ben]);
    expect(() => shapeChannelPeople([{ ...ben, email: "ben@example.test" }])).toThrow(/email/);
  });
  it("needs a name, counted in characters, and each person once", () => {
    const id = crypto.randomUUID();
    expect(channelSchema.parse({ name: " Leadership ", people: [id, id] })).toEqual({ name: "Leadership", people: [id] });
    expect(channelSchema.safeParse({ name: "\u{1F600}".repeat(60), people: [] }).success).toBe(true);
    for (const name of ["", "   ", "x".repeat(61)]) expect(channelSchema.safeParse({ name, people: [] }).error?.issues[0]?.message).toBe("Give the channel a name, up to 60 characters.");
  });
});
