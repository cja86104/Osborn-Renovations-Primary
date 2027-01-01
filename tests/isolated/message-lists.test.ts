// The inbox, each person's own list, and a conversation's page (0057) on a throwaway Postgres.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtures, sqlState } from "./support/fixtures";
import { messageSteps } from "./support/messages";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
const fx = fixtures(database);
const m = messageSteps(database, fx);

beforeAll(async () => {
  started = await startIsolatedDatabase();
});
afterAll(async () => {
  await started?.stop();
});

const ids = (rows: { id: string | null }[]) => rows.map((r) => r.id);

describe("the office inbox", () => {
  it("the oldest unanswered comes first, then the newest", async () => {
    const a = await m.jobPeople("A");
    const b = await m.jobPeople("B");
    const answered = await m.send(a.office, { kind: "team", job: a.job });
    const first = await m.send(a.homeowner, { kind: "homeowner", job: a.job });
    const second = await m.send(b.sub, { kind: "company", job: b.job, company: b.company });
    // More from the one that waited longest doesn't send it to the back.
    await m.send(a.homeowner, { kind: "homeowner", job: a.job });
    const newest = await m.send(a.office, { kind: "team", job: b.job });
    const mineOnly = (await m.inbox(a.office)).filter((r) => [answered, first, second, newest].some((s) => s.conversation === r.id));
    expect(ids(mineOnly)).toEqual([first.conversation, second.conversation, newest.conversation, answered.conversation]);
    expect(mineOnly.map((r) => r.needs_answer)).toEqual([true, true, false, false]);
  });

  it("says who, which job, what was last said, and who it is for", async () => {
    const k = await m.jobPeople("Boiling Springs bath");
    const photo = await m.upload(k.sub);
    const pdf = await m.upload(k.sub, "Secret name.pdf", "application/pdf");
    const { conversation } = await m.send(k.sub, { kind: "company", job: k.job, company: k.company }, { body: "Rough-in is done.", files: [photo.id, pdf.id], forOwner: k.owner });
    const row = (await m.inbox(k.office)).find((r) => r.id === conversation);
    expect(row).toMatchObject({
      kind: "company",
      job: { id: k.job, name: "Boiling Springs bath" },
      company: { id: k.company, name: "Pipes & Co" },
      people: [{ id: k.sub, name: "sub person", role: "sub" }],
      last: { author: "sub person", mine: false, from_office: false, body: "Rough-in is done.", photos: 1, pdfs: 1, unsent: false },
      needs_answer: true,
      for_owners: [{ id: k.owner, name: "owner person" }],
      unread: 1,
      closed: false,
    });
    await m.send(k.office, { conversation });
    expect((await m.inbox(k.owner)).find((r) => r.id === conversation)).toMatchObject({ needs_answer: false, waiting_since: null, for_owners: [], last: { mine: false, from_office: true } });
  });

  it("finds by job, company, person or channel, in any case, and nothing hidden", async () => {
    const k = await m.jobPeople("Xylophone Lane kitchen");
    const named = await fx.person("homeowner", { name: "Quentin 100% Marsh" });
    await fx.member(k.job, named);
    const home = await m.send(k.homeowner, { kind: "homeowner", job: k.job });
    const trade = await m.send(k.sub, { kind: "company", job: k.job, company: k.company });
    const channel = await m.channel(k.owner, [], "Xylophone secrets");
    const find = async (who: string, words: string) => ids((await m.inboxPage(who, words)).rows);
    expect((await find(k.office, " xylophone ")).sort()).toEqual([home.conversation, trade.conversation].sort());
    expect((await find(k.owner, "XYLO")).sort()).toEqual([home.conversation, trade.conversation, channel].sort());
    expect(await find(k.office, "100% m")).toEqual([home.conversation]);
    expect(await find(k.office, "nobody by that name")).toEqual([]);
    // A channel's words aren't found either, and nothing says it is there.
    expect(await find(k.office, "secrets")).toEqual([]);
  });

  it("is for owner and office only, and holds no channel they aren't in", async () => {
    const k = await m.jobPeople();
    for (const who of [k.crew_lead, k.crew, k.sub, k.homeowner]) {
      expect(await sqlState(m.inbox(who))).toBe("42501");
      expect(await sqlState(m.ask(who, "job_conversations($1)", [k.job]))).toBe("42501");
      expect(await sqlState(m.ask(who, "message_targets($1)", [k.job]))).toBe("42501");
    }
    const channel = await m.channel(k.owner, [k.crew]);
    await m.send(k.crew, { conversation: channel });
    expect(ids(await m.inbox(k.owner))).toContain(channel);
    expect(ids(await m.inbox(k.office))).not.toContain(channel);
  });

  it("a job's card lists that job's conversations and no other", async () => {
    const k = await m.jobPeople();
    const other = await m.jobPeople();
    const team = await m.send(k.crew, { kind: "team", job: k.job });
    const home = await m.send(k.homeowner, { kind: "homeowner", job: k.job });
    await m.send(other.crew, { kind: "team", job: other.job });
    await m.send(k.crew, { kind: "direct", person: k.crew });
    expect(ids(await m.ask(k.office, "job_conversations($1)", [k.job]))).toEqual([team.conversation, home.conversation]);
  });

  it("message_targets leaves out who can't read it, and says which are already started", async () => {
    const k = await m.jobPeople();
    const started = await m.send(k.sub, { kind: "company", job: k.job, company: k.company });
    await m.leaveJob(k.job, k.homeowner);
    type Target = { kind: string; company: { id: string } | null; conversation: string | null; people: { name: string }[] };
    const targets = await m.ask<Target[]>(k.office, "message_targets($1)", [k.job]);
    expect(targets.map((t) => [t.kind, t.company?.id ?? null, t.conversation, t.people.length])).toEqual([
      ["team", null, null, 2],
      ["company", k.company, started.conversation, 1],
    ]);
    expect(await m.ask(k.office, "message_targets($1)", [await fx.job()])).toEqual([]);
  });
});

describe("everyone else's list", () => {
  const shape = (rows: Awaited<ReturnType<typeof m.mine>>) => rows.map((r) => [r.kind, r.job?.id ?? null, r.id]);

  it("holds what they have and what they can start, and nothing else", async () => {
    const k = await m.jobPeople();
    const second = await fx.job("Second job");
    await fx.member(second, k.crew);
    await fx.member(second, k.homeowner);
    const team = await m.send(k.office, { kind: "team", job: k.job });
    await m.send(k.homeowner, { kind: "homeowner", job: k.job });
    await m.send(k.sub, { kind: "company", job: k.job, company: k.company });
    expect(shape(await m.mine(k.crew))).toEqual([
      ["team", k.job, team.conversation],
      ["direct", null, null],
      ["team", second, null],
    ]);
    const home = await m.mine(k.homeowner);
    expect(home.map((r) => [r.kind, r.job?.id, r.id !== null])).toEqual([["homeowner", k.job, true], ["homeowner", second, false]]);
    expect((await m.mine(k.sub)).map((r) => [r.kind, r.job?.id, r.company?.id, r.id !== null])).toEqual([["company", k.job, k.company, true]]);
    for (const who of [k.owner, k.office]) expect(await sqlState(m.mine(who))).toBe("42501");
  });

  it("a finished job isn't offered to crew, and stays open to its homeowner and to what was already said", async () => {
    const k = await m.jobPeople();
    const quiet = await m.jobPeople();
    const team = await m.send(k.crew, { kind: "team", job: k.job });
    await database().admin.query("update public.jobs set status = 'complete' where id = any($1)", [[k.job, quiet.job]]);
    expect(shape(await m.mine(k.crew))).toEqual([["team", k.job, team.conversation], ["direct", null, null]]);
    expect(shape(await m.mine(quiet.crew))).toEqual([["direct", null, null]]);
    expect(shape(await m.mine(quiet.sub))).toEqual([]);
    expect(shape(await m.mine(quiet.homeowner))).toEqual([["homeowner", quiet.job, null]]);
  });

  it("a trade partner never learns another company has a conversation", async () => {
    const k = await m.jobPeople();
    const rival = await fx.person("sub");
    await fx.member(k.job, rival);
    const { conversation } = await m.send(k.sub, { kind: "company", job: k.job, company: k.company }, { body: "Our price is low" });
    const seen = JSON.stringify([await m.mine(rival), await m.ask(rival, "conversation_for($1)", [JSON.stringify({ kind: "company", job: k.job, company: await m.companyOf(rival) })])]);
    for (const secret of [conversation, k.company, k.sub, "Our price"]) expect(seen).not.toContain(secret);
    expect(await sqlState(m.page(rival, conversation))).toBe("42501");
    expect(await sqlState(m.ask(rival, "conversation_for($1)", [JSON.stringify({ kind: "company", job: k.job, company: k.company })]))).toBe("42501");
  });

  it("a disabled person gets a refusal, not an empty list", async () => {
    const k = await m.jobPeople();
    await database().admin.query("update public.profiles set status = 'disabled' where id = $1", [k.crew]);
    expect(await sqlState(m.mine(k.crew))).toBe("42501");
  });
});

describe("a conversation's page", () => {
  it("one not started yet answers who it is with, and goes to the real one once it is", async () => {
    const k = await m.jobPeople("Kitchen remodel");
    const to = JSON.stringify({ kind: "homeowner", job: k.job });
    const start = await m.ask<Record<string, unknown>>(k.homeowner, "conversation_for($1)", [to]);
    expect(start).toMatchObject({ id: null, kind: "homeowner", job: { name: "Kitchen remodel" }, can_write: true, messages: [], version: 0 });
    expect((await database().admin.query("select 1 from public.conversations where job_id = $1", [k.job])).rows).toEqual([]);
    const { conversation } = await m.send(k.homeowner, { kind: "homeowner", job: k.job });
    expect(await m.ask(k.office, "conversation_for($1)", [to])).toMatchObject({ id: conversation });
    for (const bad of [{ kind: "homeowner", job: randomUUID() }, { kind: "private" }, { kind: "team" }, {}]) {
      expect(await sqlState(m.ask(k.office, "conversation_for($1)", [JSON.stringify(bad)])), JSON.stringify(bad)).toBe("42501");
    }
  });

  it("an unchanged conversation answers only that, and a reading doesn't change it", async () => {
    const k = await m.jobPeople();
    const { conversation, seq } = await m.send(k.crew, { kind: "team", job: k.job });
    const { version } = await m.page(k.office, conversation);
    await m.markRead(k.office, conversation, seq);
    expect(await m.ask(k.office, "conversation_page($1, $2)", [conversation, version])).toEqual({ unchanged: true });
  });

  it("a message, an edit, an unsend, No reply needed, a removal and a closing each change the version", async () => {
    const k = await m.jobPeople();
    const { conversation, seq } = await m.send(k.crew, { kind: "team", job: k.job });
    let version = (await m.page(k.office, conversation)).version;
    const changed = async (what: string, who = k.office, where = conversation) => {
      const now = (await m.page(who, where)).version;
      expect(now, what).toBeGreaterThan(version);
      version = now;
    };
    await m.ask(k.office, "clear_needs_answer($1, $2)", [conversation, seq]);
    await changed("No reply needed");
    const { id } = await m.send(k.crew, { conversation });
    await changed("message");
    await m.ask(k.crew, "edit_message($1, 'New words')", [id]);
    await changed("edit");
    await m.ask(k.crew, "unsend_message($1)", [id]);
    await changed("unsend");
    const channel = await m.channel(k.owner, [k.crew]);
    version = (await m.page(k.owner, channel)).version;
    await m.ask(k.owner, "remove_from_channel($1, $2)", [channel, k.crew]);
    await changed("removal", k.owner, channel);
    await m.ask(k.owner, "add_to_channel($1, $2)", [channel, k.crew]);
    await changed("adding", k.owner, channel);
    await m.ask(k.owner, "close_channel($1)", [channel]);
    await changed("closing", k.owner, channel);
  });

  it("older messages come 50 at a time with none missed or repeated", async () => {
    const k = await m.jobPeople();
    const { conversation } = await m.send(k.office, { kind: "team", job: k.job });
    await database().admin.query(
      `insert into public.messages (id, conversation_id, seq, author_name, from_office, body) select gen_random_uuid(), $1, n, 'Someone', false, 'Number ' || n from generate_series(2, 120) n`,
      [conversation],
    );
    await database().admin.query("update public.conversations set last_seq = 120 where id = $1", [conversation]);
    const seen: number[] = [];
    let before: number | null = null;
    const older: boolean[] = [];
    for (let n = 0; n < 3; n += 1) {
      const part: Awaited<ReturnType<typeof m.page>> = await m.page(k.crew, conversation, before);
      seen.unshift(...part.messages.map((t) => t.seq));
      older.push(part.older);
      before = part.messages[0]?.seq ?? null;
    }
    expect(seen).toEqual(Array.from({ length: 120 }, (_, n) => n + 1));
    expect(older).toEqual([true, true, false]);
  });

  it("each message says whose it is, its files by their safe copies, and how long it can still change", async () => {
    const k = await m.jobPeople();
    const photo = await m.upload(k.crew, "Wall.jpg");
    const pdf = await m.upload(k.crew, "Plan.pdf", "application/pdf");
    const { conversation } = await m.send(k.crew, { kind: "direct", person: k.crew }, { files: [photo.id, pdf.id], forOwner: k.owner });
    const old = await m.send(k.office, { conversation });
    await m.sentSecondsAgo(old.id, 90);
    const [first, second] = (await m.page(k.crew, conversation)).messages;
    expect(first).toMatchObject({ mine: true, role: "crew", from_office: false, for_owner: "owner person", edited: false, unsent: false });
    expect(first?.files).toEqual([
      { id: photo.id, name: "Wall.jpg", mime: "image/jpeg", small: null, large: photo.copy },
      { id: pdf.id, name: "Plan.pdf", mime: "application/pdf", small: null, large: null },
    ]);
    expect(first?.seconds_left).toBeGreaterThan(50);
    expect(second).toMatchObject({ mine: false, author: "office person", role: "office", from_office: true, seconds_left: 0 });
    expect((await m.page(k.office, conversation)).messages.map((t) => [t.mine, t.seconds_left])).toEqual([[false, 0], [true, 0]]);
  });

  it("an unsent message shows no words and no files in the list or the page", async () => {
    const k = await m.jobPeople();
    const photo = await m.upload(k.crew);
    const { id, conversation } = await m.send(k.crew, { kind: "team", job: k.job }, { body: "Oops", files: [photo.id] });
    await m.ask(k.crew, "unsend_message($1)", [id]);
    expect((await m.page(k.crew_lead, conversation)).messages).toMatchObject([{ body: null, files: [], unsent: true, seconds_left: 0 }]);
    const row = (await m.inbox(k.office)).find((r) => r.id === conversation);
    expect(row).toMatchObject({ last: { body: null, photos: 0, unsent: true }, needs_answer: false, unread: 0 });
  });

  it("says who can be written to, and when nobody is there or homeowner emails are off", async () => {
    const k = await m.jobPeople();
    await fx.person("owner", { status: "disabled", name: "Gone owner" });
    const { conversation } = await m.send(k.homeowner, { kind: "homeowner", job: k.job });
    const home = await m.page(k.homeowner, conversation);
    expect(home.owners.map((o) => o.id)).toContain(k.owner);
    expect(home.owners.map((o) => o.name)).not.toContain("Gone owner");
    expect(home.homeowner_emails_off).toBe(false);
    const office = await m.page(k.office, conversation);
    expect(office).toMatchObject({ owners: [], homeowner_emails_off: true, can_write: true });
    await database().admin.query("insert into public.company_lead_settings (id, homeowner_messages_enabled) values (true, true) on conflict (id) do update set homeowner_messages_enabled = true");
    expect((await m.page(k.office, conversation)).homeowner_emails_off).toBe(false);
    await m.leaveJob(k.job, k.homeowner);
    expect(await m.page(k.office, conversation)).toMatchObject({ can_write: false, people: [] });
    const team = await m.send(k.crew, { kind: "team", job: k.job });
    expect((await m.page(k.crew, team.conversation)).owners).toEqual([]);
  });
});

describe("New", () => {
  it("reading on one device clears it everywhere, and it is each person's own", async () => {
    const k = await m.jobPeople();
    const { conversation, seq } = await m.send(k.office, { kind: "team", job: k.job });
    for (const who of [k.crew, k.crew_lead, k.owner]) expect(await m.unread(who)).toBe(true);
    expect(await m.unread(k.office)).toBe(false);
    expect(await m.unread(k.homeowner)).toBe(false);
    await m.markRead(k.crew, conversation, seq);
    expect(await m.unread(k.crew)).toBe(false);
    expect((await m.mine(k.crew))[0]?.unread).toBe(0);
    expect(await m.unread(k.crew_lead)).toBe(true);
    await m.leaveJob(k.job, k.crew_lead);
    expect(await m.unread(k.crew_lead)).toBe(false);
  });

  it("what was said before someone had a login isn't New to them", async () => {
    const k = await m.jobPeople();
    const before = await m.send(k.crew, { kind: "team", job: k.job });
    const hired = await fx.person("office");
    await database().admin.query("update public.profiles set created_at = clock_timestamp() where id = $1", [hired]);
    expect((await m.inbox(hired)).every((r) => r.unread === 0)).toBe(true);
    expect(await m.unread(hired)).toBe(false);
    await m.send(k.crew, { conversation: before.conversation });
    expect((await m.inbox(hired)).find((r) => r.id === before.conversation)?.unread).toBe(1);
    expect(await m.unread(hired)).toBe(true);
  });
});

// Last: it fills the database with years of conversations.
describe("with years of messages", () => {
  it("everything waiting is there, the rest come 100 at a time with none missed or repeated, and no list takes long", async () => {
    const k = await m.jobPeople();
    const db = database().admin;
    // No triggers while the past is written: each message would notify everyone.
    await db.query("set session_replication_role = replica");
    await db.query("insert into public.jobs (name) select 'Old job ' || n from generate_series(1, 600) n");
    await db.query("insert into public.conversations (kind, job_id, last_seq) select x, j.id, 20 from public.jobs j, unnest(array['team', 'homeowner']) x where j.name like 'Old job %'");
    await db.query(
      `insert into public.messages (id, conversation_id, seq, author_name, from_office, body, sent_at)
       select gen_random_uuid(), c.id, n, 'Someone', n % 2 = 0, 'Words', now() - make_interval(hours => (row_number() over (order by c.id))::int) + make_interval(secs => n)
       from public.conversations c join public.jobs j on j.id = c.job_id, generate_series(1, 20) n where j.name like 'Old job %'`,
    );
    // One from long ago that nobody answered.
    const old = (await db.query<{ id: string }>("select c.id from public.conversations c join public.jobs j on j.id = c.job_id where j.name = 'Old job 300' and c.kind = 'team'")).rows[0]?.id;
    await db.query("insert into public.messages (id, conversation_id, seq, author_name, from_office, body, sent_at) values (gen_random_uuid(), $1, 21, 'Someone', false, 'Hello?', now() - interval '3 years')", [old]);
    await db.query("update public.conversations set last_seq = 21 where id = $1", [old]);
    await db.query("set session_replication_role = origin");
    await db.query("analyze");

    const first = await m.inboxPage(k.office);
    expect(first.rows[0]?.id).toBe(old);
    expect(first.older).toBe(true);
    const seen = first.rows.map((r) => r.id);
    let part = first;
    while (part.older) {
      const last: string | null = part.rows.at(-1)?.last?.at ?? null;
      part = await m.inboxPage(k.office, null, last);
      expect(part.rows.length).toBeLessThanOrEqual(100);
      seen.push(...part.rows.map((r) => r.id));
    }
    expect(new Set(seen).size).toBe(seen.length);
    const { rows } = await db.query<{ n: number }>("select count(*)::int as n from public.conversations where kind <> 'private'");
    expect(seen.length).toBe(rows[0]?.n);

    // Without the cuts in 0057 these took 2 to 8 seconds.
    const timed = async (run: () => Promise<unknown>) => {
      await run();
      const start = performance.now();
      await run();
      return performance.now() - start;
    };
    expect(await timed(() => m.inbox(k.office))).toBeLessThan(1500);
    expect(await timed(() => m.unread(k.office))).toBeLessThan(500);
    expect(await timed(() => m.unread(k.homeowner))).toBeLessThan(500);
  });
});
