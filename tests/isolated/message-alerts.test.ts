// Alerts about messages (0058) on a throwaway Postgres: one notification for a conversation, and an email when nobody
// has read it after 10 minutes. The cron's function takes the time as an argument, so tests can move the clock.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
  await database().admin.query(
    "insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary) values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878')",
  );
});
// The office is everyone's: each test starts with nobody left from the one before, and an empty queue.
beforeEach(async () => {
  await database().admin.query("update public.profiles set status = 'disabled'");
  await database().admin.query("delete from public.outbound_operations");
  await homeownerEmails(false);
});
afterAll(async () => {
  await started?.stop();
});


type People = Awaited<ReturnType<typeof m.jobPeople>>;
type Payload = { companyName: string; recipientName: string; author: string | null; jobName: string | null; count: number; since: string; timezone: string; linkPath: string };

async function homeownerEmails(on: boolean): Promise<void> {
  await database().admin.query("insert into public.company_lead_settings (id, homeowner_messages_enabled) values (true, $1) on conflict (id) do update set homeowner_messages_enabled = $1", [on]);
}
async function withEmail(...people: string[]): Promise<void> {
  for (const id of people) await database().admin.query("insert into public.profile_contacts (profile_id, email) values ($1, $2) on conflict do nothing", [id, `${id}@example.test`]);
}
async function jobPeople(name?: string): Promise<People> {
  const k = await m.jobPeople(name);
  await withEmail(k.owner, k.office, k.crew_lead, k.crew, k.sub, k.homeowner);
  return k;
}
/** The cron, this many minutes from now; answers who it queued an email for. */
async function cron(minutes = 11): Promise<string[]> {
  const before = new Set((await queue()).map((q) => q.key));
  await database().admin.query("select public.queue_message_alerts(clock_timestamp() + make_interval(mins => $1))", [minutes]);
  return (await queue()).filter((q) => !before.has(q.key)).map((q) => q.to.replace("@example.test", "")).sort();
}
async function queue(): Promise<{ key: string; to: string; payload: Payload }[]> {
  const { rows } = await database().admin.query<{ key: string; to: string; payload: Payload }>(
    "select operation_key as key, recipient as to, payload from public.outbound_operations where template = 'message_alert' order by created_at, operation_key",
  );
  return rows;
}
async function stillDue(key: string): Promise<boolean> {
  const { rows } = await database().admin.query<{ r: boolean }>("select public.message_alert_still_due($1) as r", [key]);
  return rows[0]?.r === true;
}
async function notices(who: string): Promise<{ title: string; body: string | null; link_path: string; read: boolean }[]> {
  const { rows } = await database().admin.query<{ title: string; body: string | null; link_path: string; read: boolean }>(
    "select title, body, link_path, read_at is not null as read from public.notifications where recipient_id = $1 and kind = 'message' order by created_at",
    [who],
  );
  return rows;
}
const emailsOff = (who: string) => database().admin.query("insert into public.notification_prefs (user_id, kind, in_app, email) values ($1, 'message', true, false)", [who]);
const read = async (who: string, sent: { conversation: string; seq: number }) => m.markRead(who, sent.conversation, sent.seq);
const names = (k: People, who: string[]) => who.map((id) => Object.entries(k).find(([, v]) => v === id)?.[0] ?? id).sort();

describe("who is emailed", () => {
  it("to the office: each office person, and not the owner", async () => {
    const k = await jobPeople();
    const second = await fx.person("office");
    await withEmail(second);
    for (const [from, to] of [[k.crew, { kind: "direct", person: k.crew }], [k.sub, { kind: "company", job: k.job, company: k.company }], [k.homeowner, { kind: "homeowner", job: k.job }]] as const) {
      await m.send(from, to);
      expect(await cron()).toEqual([k.office, second].sort());
    }
  });

  it("marked For John: the office and John", async () => {
    const k = await jobPeople();
    const otherOwner = await fx.person("owner");
    await withEmail(otherOwner);
    await m.send(k.crew, { kind: "direct", person: k.crew }, { forOwner: k.owner });
    expect(names(k, await cron())).toEqual(["office", "owner"]);
  });

  it("no active office person, or none taking these emails: the owners", async () => {
    const k = await jobPeople();
    await emailsOff(k.office);
    await m.send(k.homeowner, { kind: "homeowner", job: k.job });
    expect(names(k, await cron())).toEqual(["owner"]);
    await database().admin.query("update public.profiles set status = 'disabled' where id = $1", [k.office]);
    await m.send(k.sub, { kind: "company", job: k.job, company: k.company });
    expect(names(k, await cron())).toEqual(["owner"]);
  });

  it("from the office: who it was written to, and nobody else in the office", async () => {
    const k = await jobPeople();
    await homeownerEmails(true);
    await m.send(k.office, { kind: "direct", person: k.crew });
    expect(names(k, await cron())).toEqual(["crew"]);
    await m.send(k.owner, { kind: "company", job: k.job, company: k.company });
    expect(names(k, await cron())).toEqual(["sub"]);
    await m.send(k.office, { kind: "homeowner", job: k.job });
    expect(names(k, await cron())).toEqual(["homeowner"]);
  });

  it("in a job's team: the other crew who haven't read it, and the office when it came from crew", async () => {
    const k = await jobPeople();
    await m.send(k.crew, { kind: "team", job: k.job });
    expect(names(k, await cron())).toEqual(["crew_lead", "office"]);
    const sent = await m.send(k.office, { kind: "team", job: k.job });
    await read(k.crew_lead, sent);
    expect(names(k, await cron())).toEqual(["crew"]);
  });

  it("in a private channel: its members who haven't read it, an owner included", async () => {
    const k = await jobPeople();
    const conversation = await m.channel(k.owner, [k.crew_lead, k.office]);
    await m.send(k.crew_lead, { conversation });
    expect(names(k, await cron())).toEqual(["office", "owner"]);
  });

  it("never the other homeowner, or someone else in the same company, about what one of them wrote", async () => {
    const k = await jobPeople();
    await homeownerEmails(true);
    const spouse = await fx.person("homeowner");
    await fx.member(k.job, spouse);
    const colleague = await fx.person("sub");
    await database().admin.query("update public.profiles set sub_company_id = $1 where id = $2", [k.company, colleague]);
    await withEmail(spouse, colleague);
    await m.send(k.homeowner, { kind: "homeowner", job: k.job });
    await m.send(k.sub, { kind: "company", job: k.job, company: k.company });
    expect(new Set(await cron())).toEqual(new Set([k.office]));
    // But each of them about what the office writes.
    await m.send(k.office, { kind: "homeowner", job: k.job });
    await m.send(k.office, { kind: "company", job: k.job, company: k.company });
    expect(await cron()).toEqual([k.homeowner, spouse, k.sub, colleague].sort());
  });
});

describe("when", () => {
  it("nothing before 10 minutes, and nothing once it is read", async () => {
    const k = await jobPeople();
    const a = await m.send(k.crew, { kind: "direct", person: k.crew });
    expect(await cron(9)).toEqual([]);
    await read(k.office, a);
    expect(await cron()).toEqual([]);
  });

  it("read by John, the office isn't emailed: someone has seen it", async () => {
    const k = await jobPeople();
    await read(k.owner, await m.send(k.homeowner, { kind: "homeowner", job: k.job }));
    expect(await cron()).toEqual([]);
  });

  it("For John: read by the office but not answered, John still is; answered or cleared, he isn't", async () => {
    const k = await jobPeople();
    const to = { kind: "homeowner", job: k.job };
    await read(k.office, await m.send(k.homeowner, to, { forOwner: k.owner }));
    expect(names(k, await cron())).toEqual(["owner"]);
    await read(k.owner, await m.send(k.homeowner, to, { forOwner: k.owner }));
    await m.send(k.homeowner, to, { forOwner: k.owner });
    await m.send(k.office, to);
    expect(await cron()).toEqual([]);
    const thanks = await m.send(k.homeowner, to, { forOwner: k.owner });
    await read(k.office, thanks);
    await m.ask(k.office, "clear_needs_answer($1, $2)", [thanks.conversation, thanks.seq]);
    expect(await cron()).toEqual([]);
  });

  it("one email until they read it, then one again", async () => {
    const k = await jobPeople();
    const to = { kind: "team", job: k.job };
    await m.send(k.office, to);
    expect(names(k, await cron())).toEqual(["crew", "crew_lead"]);
    expect(await cron(20)).toEqual([]);
    const more = await m.send(k.office, to);
    expect(await cron(30)).toEqual([]);
    await read(k.crew, more);
    await m.send(k.office, to);
    expect(names(k, await cron(40))).toEqual(["crew"]);
  });

  it("an email that came to nothing never holds back the next: unsent, or withdrawn before it went", async () => {
    const k = await jobPeople();
    const to = { kind: "homeowner", job: k.job };
    const oops = await m.send(k.homeowner, to);
    expect(names(k, await cron())).toEqual(["office"]);
    await m.ask(k.homeowner, "unsend_message($1)", [oops.id]);
    await m.send(k.homeowner, to);
    expect(names(k, await cron(30))).toEqual(["office"]);
    // Queued while homeowner emails were on, switched off before it went, and on again.
    await homeownerEmails(true);
    await m.send(k.office, to);
    expect(names(k, await cron(50))).toEqual(["homeowner"]);
    await database().admin.query("update public.outbound_operations set status = 'failed', payload = null where recipient = $1", [`${k.homeowner}@example.test`]);
    await m.send(k.office, to);
    expect(names(k, await cron(70))).toEqual(["homeowner"]);
  });

  it("an office person who never opens it is emailed again once a colleague has dealt with the last one", async () => {
    const k = await jobPeople();
    const colleague = await fx.person("office");
    await withEmail(colleague);
    const to = { kind: "homeowner", job: k.job };
    await m.send(k.homeowner, to);
    expect(await cron()).toEqual([k.office, colleague].sort());
    await m.send(colleague, to);
    await m.send(k.homeowner, to);
    expect(await cron(30)).toEqual([k.office, colleague].sort());
  });

  it("switching homeowner emails on sends nothing old", async () => {
    const k = await jobPeople();
    const to = { kind: "homeowner", job: k.job };
    await m.send(k.office, to);
    expect(await cron()).toEqual([]);
    await homeownerEmails(true);
    expect(await cron(60)).toEqual([]);
    await m.send(k.office, to);
    expect(names(k, await cron(80))).toEqual(["homeowner"]);
  });

  it("someone put on a job or in a channel isn't emailed about what was said before", async () => {
    const k = await jobPeople();
    await m.send(k.office, { kind: "team", job: k.job });
    const conversation = await m.channel(k.owner, [k.crew]);
    await m.send(k.owner, { conversation });
    const late = await fx.person("crew");
    await withEmail(late);
    await fx.member(k.job, late);
    await m.ask(k.owner, "add_to_channel($1, $2)", [conversation, late]);
    expect(await cron()).not.toContain(late);
    await m.send(k.office, { kind: "team", job: k.job });
    expect(await cron(30)).toContain(late);
  });

  it("not to someone who turned these emails off, has no address, or is disabled", async () => {
    const k = await jobPeople();
    await emailsOff(k.crew);
    const addressless = await fx.person("crew");
    await fx.member(k.job, addressless);
    await database().admin.query("update public.profiles set status = 'disabled' where id = $1", [k.crew_lead]);
    await m.send(k.office, { kind: "team", job: k.job });
    expect(await cron()).toEqual([]);
  });
});

describe("what is queued", () => {
  it("who wrote, how many, which job and since when, and the page to open", async () => {
    const k = await jobPeople("Kitchen remodel");
    const first = await m.send(k.sub, { kind: "company", job: k.job, company: k.company });
    await m.send(k.sub, { kind: "company", job: k.job, company: k.company });
    await cron();
    const [q] = await queue();
    expect(q?.payload).toEqual({
      companyName: "Test Renovations",
      recipientName: "office person",
      author: "sub person",
      jobName: "Kitchen remodel",
      count: 2,
      since: q?.payload.since,
      timezone: "America/New_York",
      linkPath: `/office/messages/${first.conversation}`,
    });
    const { rows } = await database().admin.query<{ same: boolean }>("select sent_at = $2::timestamptz as same from public.messages where id = $1", [first.id, q?.payload.since]);
    expect(rows[0]?.same).toBe(true);
  });

  it("holds no words, file name or channel name, and for a channel not which one or who wrote", async () => {
    const k = await jobPeople();
    const conversation = await m.channel(k.owner, [k.crew], "Zebra plans");
    const file = await m.upload(k.crew, "walrus.pdf", "application/pdf");
    await m.send(k.crew, { conversation }, { body: "Ostrich at noon", files: [file.id] });
    const open = await m.send(k.crew, { kind: "team", job: k.job }, { body: "Pelican at one" });
    await cron();
    const { rows } = await database().admin.query("select * from public.outbound_operations");
    const all = JSON.stringify(rows);
    expect(all).not.toMatch(/zebra|walrus|ostrich|pelican/i);
    // Every owner reads the queue: not the channel's id, its people's conversation, or who wrote in it.
    for (const secret of [conversation, file.id]) expect(all).not.toContain(secret);
    expect(all).toContain(open.conversation);
    const toOwner = (await queue()).find((q) => q.to.startsWith(k.owner));
    expect(toOwner?.payload).toMatchObject({ author: null, jobName: null, count: 1, linkPath: "/office/messages" });
  });

  it("each person's link is in their own area", async () => {
    const k = await jobPeople();
    await homeownerEmails(true);
    await m.send(k.office, { kind: "direct", person: k.crew });
    await m.send(k.office, { kind: "company", job: k.job, company: k.company });
    await m.send(k.office, { kind: "homeowner", job: k.job });
    await cron();
    const areas = Object.fromEntries((await queue()).map((q) => [q.to.replace("@example.test", ""), q.payload.linkPath.split("/")[1]]));
    expect(areas).toEqual({ [k.crew]: "field", [k.sub]: "sub", [k.homeowner]: "portal" });
  });

  it("unsent, read, switched off or off the job before it leaves: no longer due", async () => {
    const k = await jobPeople();
    await homeownerEmails(true);
    const due = async (send: () => Promise<{ id: string; conversation: string; seq: number }>, then: (sent: { id: string; conversation: string; seq: number }) => Promise<unknown>) => {
      await database().admin.query("delete from public.outbound_operations");
      const sent = await send();
      await cron();
      const [q] = await queue();
      if (q === undefined) throw new Error("nothing queued");
      expect(await stillDue(q.key)).toBe(true);
      await then(sent);
      return stillDue(q.key);
    };
    const toCrew = () => m.send(k.office, { kind: "direct", person: k.crew });
    const toHome = () => m.send(k.office, { kind: "homeowner", job: k.job });
    expect(await due(toCrew, (s) => m.ask(k.office, "unsend_message($1)", [s.id]))).toBe(false);
    expect(await due(toCrew, (s) => read(k.crew, s))).toBe(false);
    expect(await due(toCrew, () => emailsOff(k.crew))).toBe(false);
    expect(await due(toHome, () => homeownerEmails(false))).toBe(false);
    await homeownerEmails(true);
    await read(k.homeowner, await toHome());
    expect(await due(toHome, () => m.leaveJob(k.job, k.homeowner))).toBe(false);
    for (const key of ["message:00000000-0000-4000-8000-000000000000", "message:not-an-id", "other:1"]) expect(await stillDue(key)).toBe(false);
  });

  it("only the server runs the clock's work", async () => {
    const owner = await m.as(await fx.person("owner"));
    for (const sql of ["select public.queue_message_alerts()", "select public.message_alert_still_due('message:x')", "select * from public.message_alerts"]) expect(await sqlState(owner.query(sql))).toBe("42501");
  });
});

describe("in the app", () => {
  it("ten messages are one notification, and its count is right", async () => {
    const k = await jobPeople("Kitchen remodel");
    const to = { kind: "team", job: k.job };
    let last = await m.send(k.office, to);
    expect(await notices(k.crew)).toEqual([{ title: "New message from office person", body: "Kitchen remodel", link_path: `/field/messages/${last.conversation}`, read: false }]);
    for (let n = 2; n <= 10; n += 1) last = await m.send(k.office, to);
    expect((await notices(k.crew)).map((x) => x.title)).toEqual(["10 new messages from office person"]);
    await m.send(k.crew_lead, to);
    expect((await notices(k.crew)).map((x) => x.title)).toEqual(["11 new messages"]);
    expect(await notices(k.office)).toMatchObject([{ title: "New message from crew_lead person" }]);
    await read(k.crew, { conversation: last.conversation, seq: 11 });
    expect((await notices(k.crew)).map((x) => x.read)).toEqual([true]);
    await m.send(k.office, to);
    expect((await notices(k.crew)).map((x) => [x.title, x.read])).toEqual([["11 new messages", true], ["New message from office person", false]]);
  });

  it("the office sees a trade partner by company; everyone in a conversation is told but the writer", async () => {
    const k = await jobPeople("Boiling Springs bath");
    await m.send(k.sub, { kind: "company", job: k.job, company: k.company });
    for (const who of [k.owner, k.office]) expect((await notices(who)).map((x) => [x.title, x.body])).toEqual([["New message from Pipes & Co", "Boiling Springs bath"]]);
    for (const who of [k.sub, k.crew, k.homeowner]) expect(await notices(who)).toEqual([]);
  });

  it("a private channel's never names it", async () => {
    const k = await jobPeople();
    const conversation = await m.channel(k.owner, [k.crew], "Zebra plans");
    await m.send(k.owner, { conversation });
    expect((await notices(k.crew)).map((x) => [x.title, x.body])).toEqual([["New message from owner person", "Private channel"]]);
    expect(await notices(k.office)).toEqual([]);
  });

  it("unsending takes one off the count, and the last one takes the notification with it", async () => {
    const k = await jobPeople();
    const a = await m.send(k.office, { kind: "team", job: k.job });
    const b = await m.send(k.office, { kind: "team", job: k.job });
    await m.ask(k.office, "unsend_message($1)", [a.id]);
    expect((await notices(k.crew)).map((x) => x.title)).toEqual(["New message from office person"]);
    await m.ask(k.office, "unsend_message($1)", [b.id]);
    expect(await notices(k.crew)).toEqual([]);
  });

  it("losing access takes it away: off the job, out of the channel, or a company taken off", async () => {
    const k = await jobPeople();
    const conversation = await m.channel(k.owner, [k.crew]);
    await m.send(k.office, { kind: "team", job: k.job });
    await m.send(k.owner, { conversation });
    await m.send(k.office, { kind: "company", job: k.job, company: k.company });
    expect(await notices(k.crew)).toHaveLength(2);
    await m.ask(k.owner, "remove_from_channel($1, $2)", [conversation, k.crew]);
    expect(await notices(k.crew)).toHaveLength(1);
    await m.leaveJob(k.job, k.crew);
    expect(await notices(k.crew)).toEqual([]);
    expect(await notices(k.sub)).toHaveLength(1);
    await m.leaveJob(k.job, k.sub);
    expect(await notices(k.sub)).toEqual([]);
    expect(await notices(k.crew_lead)).toHaveLength(1);
  });

  it("not for someone who turned it off in the app, whose New tag still shows", async () => {
    const k = await jobPeople();
    await database().admin.query("insert into public.notification_prefs (user_id, kind, in_app, email) values ($1, 'message', false, true)", [k.crew]);
    await m.send(k.office, { kind: "team", job: k.job });
    expect(await notices(k.crew)).toEqual([]);
    expect(await m.unread(k.crew)).toBe(true);
    expect(await cron()).toContain(k.crew);
  });
});

describe("with years of messages", () => {
  it("the cron looks only at what is new", async () => {
    const k = await jobPeople();
    const db = database().admin;
    // No triggers while the past is written: each message would notify everyone.
    await db.query("set session_replication_role = replica");
    await db.query("insert into public.jobs (name) select 'Old job ' || n from generate_series(1, 600) n");
    await db.query("insert into public.conversations (kind, job_id, last_seq, considered_seq) select x, j.id, 20, 20 from public.jobs j, unnest(array['team', 'homeowner']) x where j.name like 'Old job %'");
    await db.query("insert into public.messages (id, conversation_id, seq, author_name, from_office, body, sent_at) select gen_random_uuid(), c.id, n, 'Someone', false, 'Words', now() - interval '1 year' from public.conversations c join public.jobs j on j.id = c.job_id, generate_series(1, 20) n where j.name like 'Old job %'");
    await db.query("delete from public.notifications");
    await db.query("set session_replication_role = origin");
    await db.query("analyze");
    await m.send(k.office, { kind: "team", job: k.job });
    const start = performance.now();
    expect(names(k, await cron())).toEqual(["crew", "crew_lead"]);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
