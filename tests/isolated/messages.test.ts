// Conversations and messages (0056) on a throwaway Postgres: who is in each, sending, editing, unsending and answering.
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

const ROLES = ["owner", "office", "crew_lead", "crew", "sub", "homeowner"] as const;

describe("who is in a conversation", () => {
  it("starts with its first message and there is only one", async () => {
    const k = await m.jobPeople();
    const first = await m.send(k.crew, { kind: "team", job: k.job });
    const second = await m.send(k.office, { kind: "team", job: k.job });
    expect(second.conversation).toBe(first.conversation);
    expect([first.seq, second.seq]).toEqual([1, 2]);
    const other = await m.send(k.homeowner, { kind: "homeowner", job: k.job });
    expect(other.conversation).not.toBe(first.conversation);
  });

  it("two first messages at once make one conversation", async () => {
    const k = await m.jobPeople();
    const answers = await Promise.all([m.send(k.crew, { kind: "team", job: k.job }), m.send(k.crew_lead, { kind: "team", job: k.job }), m.send(k.office, { kind: "team", job: k.job })]);
    expect(new Set(answers.map((a) => a.conversation)).size).toBe(1);
    expect(answers.map((a) => a.seq).sort()).toEqual([1, 2, 3]);
  });

  it("each kind is read and written by exactly who the spec says", async () => {
    const k = await m.jobPeople();
    const elsewhere = await m.jobPeople("Another job");
    const to = {
      team: { kind: "team", job: k.job },
      company: { kind: "company", job: k.job, company: k.company },
      homeowner: { kind: "homeowner", job: k.job },
      direct: { kind: "direct", person: k.crew },
    };
    const allowed: Record<keyof typeof to, readonly string[]> = {
      team: ["owner", "office", "crew_lead", "crew"],
      company: ["owner", "office", "sub"],
      homeowner: ["owner", "office", "homeowner"],
      direct: ["owner", "office", "crew"],
    };
    for (const kind of ["team", "company", "homeowner", "direct"] as const) {
      const { conversation } = await m.send(k.office, to[kind]);
      for (const role of ROLES) {
        const yes = allowed[kind].includes(role);
        expect(await m.canRead(k[role], conversation), `${role} reads ${kind}`).toBe(yes);
        for (const target of [to[kind], { conversation }]) {
          expect(await sqlState(m.trySend(k[role], target)), `${role} writes ${kind}`).toBe(yes ? null : "42501");
        }
        if (role !== "owner" && role !== "office") {
          expect(await m.canRead(elsewhere[role], conversation), `another job's ${role} reads ${kind}`).toBe(false);
          expect(await sqlState(m.trySend(elsewhere[role], { conversation })), `another job's ${role} writes ${kind}`).toBe("42501");
        }
      }
    }
  });

  it("a private channel is its members' alone: owner and office aren't in it unless invited", async () => {
    const k = await m.jobPeople();
    const secondOwner = await fx.person("owner");
    const conversation = await m.channel(k.owner, [k.crew_lead, k.sub]);
    for (const inside of [k.owner, k.crew_lead, k.sub]) {
      expect(await m.canRead(inside, conversation)).toBe(true);
      expect((await m.trySend(inside, { conversation })).ok).toBe(true);
    }
    for (const outside of [secondOwner, k.office, k.crew, k.homeowner]) {
      expect(await m.canRead(outside, conversation)).toBe(false);
      expect(await sqlState(m.trySend(outside, { conversation }))).toBe("42501");
    }
  });

  it("nobody can start a private channel by writing to one", async () => {
    expect(await sqlState(m.trySend(await fx.person("owner"), { kind: "private" }))).toBe("22023");
  });

  it("everyone in a company reads its conversation, and no other company does", async () => {
    const k = await m.jobPeople();
    const rival = await fx.person("sub");
    await fx.member(k.job, rival);
    const colleague = await fx.person("sub");
    await database().admin.query("update public.profiles set sub_company_id = $1 where id = $2", [k.company, colleague]);
    const { conversation } = await m.send(k.sub, { kind: "company", job: k.job, company: k.company });
    expect(await m.canRead(colleague, conversation)).toBe(true);
    expect(await m.canRead(rival, conversation)).toBe(false);
    expect(await sqlState(m.trySend(rival, { kind: "company", job: k.job, company: k.company }))).toBe("42501");
  });

  it("taken off the job loses the words and the files at once; put back, they see it again", async () => {
    const k = await m.jobPeople();
    const photo = await m.upload(k.office);
    const { conversation } = await m.send(k.office, { kind: "team", job: k.job }, { files: [photo.id] });
    expect(await m.canOpen(k.crew, photo.id)).toBe(true);
    await m.leaveJob(k.job, k.crew);
    expect(await m.canRead(k.crew, conversation)).toBe(false);
    expect(await m.canOpen(k.crew, photo.id)).toBe(false);
    expect(await sqlState(m.trySend(k.crew, { conversation }))).toBe("42501");
    await fx.member(k.job, k.crew);
    expect(await m.canRead(k.crew, conversation)).toBe(true);
    expect(await m.canOpen(k.crew, photo.id)).toBe(true);
  });

  it("their own message and photo go with it: a writer taken off the job can't change or open them", async () => {
    const k = await m.jobPeople();
    const photo = await m.upload(k.crew);
    const sent = await m.send(k.crew, { kind: "team", job: k.job }, { files: [photo.id] });
    await m.leaveJob(k.job, k.crew);
    expect(await m.canOpen(k.crew, photo.id)).toBe(false);
    const crew = await m.as(k.crew);
    expect((await crew.query("select id from public.files where id = $1", [photo.id])).rows).toEqual([]);
    expect(await sqlState(crew.query("select public.edit_message($1, 'Changed')", [sent.id]))).toBe("42501");
    expect(await sqlState(crew.query("select public.unsend_message($1)", [sent.id]))).toBe("42501");
  });

  it("a company taken off the job or removed loses it", async () => {
    const k = await m.jobPeople();
    const { conversation } = await m.send(k.sub, { kind: "company", job: k.job, company: k.company });
    await database().admin.query("update public.sub_companies set status = 'removed' where id = $1", [k.company]);
    expect(await m.canRead(k.sub, conversation)).toBe(false);
    await database().admin.query("update public.sub_companies set status = 'active' where id = $1", [k.company]);
    expect(await m.canRead(k.sub, conversation)).toBe(true);
    await m.leaveJob(k.job, k.sub);
    expect(await m.canRead(k.sub, conversation)).toBe(false);
  });

  it("a disabled person gets no, never null, and so does anyone asking about a conversation that isn't there", async () => {
    const k = await m.jobPeople();
    const { conversation } = await m.send(k.office, { kind: "team", job: k.job });
    expect(await m.canRead(k.crew, randomUUID())).toBe(false);
    await database().admin.query("update public.profiles set status = 'disabled' where id = any($1)", [[k.crew, k.office]]);
    for (const person of [k.crew, k.office]) {
      expect(await m.canRead(person, conversation)).toBe(false);
      expect(await sqlState(m.trySend(person, { conversation }))).toBe("42501");
    }
  });

  it("a homeowner signed in some other way than an email link reads nothing", async () => {
    const k = await m.jobPeople();
    const { conversation } = await m.send(k.homeowner, { kind: "homeowner", job: k.job });
    const byPassword = await database().connectAs(k.homeowner);
    expect((await byPassword.query<{ ok: boolean }>("select public.can_read_conversation($1) as ok", [conversation])).rows[0]?.ok).toBe(false);
  });
});

describe("sending", () => {
  it("the same id twice is one message", async () => {
    const k = await m.jobPeople();
    const id = randomUUID();
    const first = await m.send(k.crew, { kind: "team", job: k.job }, { id, body: "Once" });
    const again = await m.send(k.crew, { kind: "team", job: k.job }, { id, body: "Once" });
    expect(again).toEqual(first);
    const { rows } = await database().admin.query<{ n: number }>("select count(*)::int as n from public.messages where conversation_id = $1", [first.conversation]);
    expect(rows[0]?.n).toBe(1);
  });

  it("the same id sent twice at the same moment is one message", async () => {
    const k = await m.jobPeople();
    const id = randomUUID();
    const second = await fx.as(k.crew);
    const call = (client: typeof second) => client.query<{ r: { ok: boolean; seq: number } }>("select public.send_message($1, $2, 'Once') as r", [id, JSON.stringify({ kind: "team", job: k.job })]);
    const [a, b] = await Promise.all([call(await m.as(k.crew)), call(second)]);
    expect([a.rows[0]?.r.ok, b.rows[0]?.r.ok]).toEqual([true, true]);
    expect(a.rows[0]?.r.seq).toBe(b.rows[0]?.r.seq);
  });

  it("someone else's id is refused", async () => {
    const k = await m.jobPeople();
    const { id } = await m.send(k.crew, { kind: "team", job: k.job });
    expect(await sqlState(m.trySend(k.crew_lead, { kind: "team", job: k.job }, { id }))).toBe("42501");
  });

  it("two sends at once are numbered in the order they can be seen", async () => {
    const k = await m.jobPeople();
    const { conversation } = await m.send(k.office, { kind: "team", job: k.job });
    const slow = await m.as(k.crew);
    await slow.query("begin");
    const first = await m.trySend(k.crew, { conversation }, { body: "First" });
    let secondDone = false;
    const second = m.trySend(k.crew_lead, { conversation }, { body: "Second" }).then((answer) => {
      secondDone = true;
      return answer;
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    // The second waits: were it seen first, a screen that had read up to it would never ask for the first.
    expect(secondDone).toBe(false);
    await slow.query("commit");
    expect([first.seq, (await second).seq]).toEqual([2, 3]);
  });

  it("4,000 characters fit and 4,001 don't, an emoji counted once, and spaces around it not at all", async () => {
    const k = await m.jobPeople();
    const to = { kind: "team", job: k.job };
    const { id } = await m.send(k.crew, to, { body: `  ${"🔨".repeat(4000)}\u00a0\n` });
    expect((await m.words(id)).body).toBe("🔨".repeat(4000));
    expect(await sqlState(m.trySend(k.crew, to, { body: "a".repeat(4001) }))).toBe("22023");
  });

  it("a message has words, files or both", async () => {
    const k = await m.jobPeople();
    const to = { kind: "team", job: k.job };
    for (const body of [null, "", " \n\u00a0"]) expect(await sqlState(m.trySend(k.crew, to, { body }))).toBe("22023");
    const photo = await m.upload(k.crew);
    const { id } = await m.send(k.crew, to, { body: " ", files: [photo.id] });
    expect((await m.words(id)).body).toBeNull();
  });

  it("the 31st message in a minute is refused, and the limit is each person's own", async () => {
    const k = await m.jobPeople();
    const to = { kind: "team", job: k.job };
    for (let n = 0; n < 30; n += 1) await m.send(k.crew, to);
    expect(await m.trySend(k.crew, to)).toEqual({ ok: false, reason: "too_fast" });
    expect((await m.trySend(k.crew_lead, to)).ok).toBe(true);
  });

  it("For John must be an active owner, and only where the office answers", async () => {
    const k = await m.jobPeople();
    const gone = await fx.person("owner", { status: "disabled" });
    const direct = { kind: "direct", person: k.crew };
    const { id } = await m.send(k.crew, direct, { forOwner: k.owner });
    const { rows } = await database().admin.query<{ for_owner: string }>("select for_owner from public.messages where id = $1", [id]);
    expect(rows[0]?.for_owner).toBe(k.owner);
    for (const forOwner of [k.office, gone, k.crew]) expect(await sqlState(m.trySend(k.crew, direct, { forOwner }))).toBe("22023");
    expect(await sqlState(m.trySend(k.crew, { kind: "team", job: k.job }, { forOwner: k.owner }))).toBe("22023");
    expect(await sqlState(m.trySend(k.office, direct, { forOwner: k.owner }))).toBe("22023");
  });

  it("office can't write where nobody is left to read it, and starts nothing by trying", async () => {
    const k = await m.jobPeople();
    const empty = await fx.job("Nobody on it");
    const refusedTargets = [
      { kind: "team", job: empty },
      { kind: "homeowner", job: empty },
      { kind: "company", job: empty, company: k.company },
      { kind: "direct", person: k.homeowner },
      { kind: "team", job: randomUUID() },
    ];
    for (const to of refusedTargets) expect(await m.trySend(k.office, to), JSON.stringify(to)).toEqual({ ok: false, reason: "nobody" });
    const { rows } = await database().admin.query("select id from public.conversations where job_id = $1", [empty]);
    expect(rows).toEqual([]);
    const { conversation } = await m.send(k.homeowner, { kind: "homeowner", job: k.job });
    await m.leaveJob(k.job, k.homeowner);
    expect(await m.trySend(k.office, { conversation })).toEqual({ ok: false, reason: "nobody" });
    expect(await m.canRead(k.office, conversation)).toBe(true);
  });

  it("a closed channel, or one with no active owner in it, can be read and not written", async () => {
    const k = await m.jobPeople();
    const closed = await m.channel(k.owner, [k.crew]);
    await database().admin.query("update public.conversations set closed_at = now(), closed_by = $2 where id = $1", [closed, k.owner]);
    expect(await m.trySend(k.crew, { conversation: closed })).toEqual({ ok: false, reason: "closed" });
    expect(await m.canRead(k.crew, closed)).toBe(true);
    const ownerless = await m.channel(k.owner, [k.crew]);
    expect((await m.trySend(k.crew, { conversation: ownerless })).ok).toBe(true);
    await fx.person("owner");
    await database().admin.query("update public.profiles set status = 'disabled' where id = $1", [k.owner]);
    expect(await m.trySend(k.crew, { conversation: ownerless })).toEqual({ ok: false, reason: "closed" });
    expect(await m.canRead(k.crew, ownerless)).toBe(true);
  });
});

describe("edit and unsend", () => {
  const act = async (who: string, sql: string, values: unknown[]) => (await (await m.as(who)).query<{ r: { ok: boolean; reason?: string } }>(`select ${sql} as r`, values)).rows[0]?.r;

  it("work at 55 seconds and not at 61", async () => {
    const k = await m.jobPeople();
    const to = { kind: "team", job: k.job };
    const a = await m.send(k.crew, to, { body: "Before" });
    const b = await m.send(k.crew, to, { body: "Before" });
    await m.sentSecondsAgo(a.id, 55);
    expect(await act(k.crew, "public.edit_message($1, ' After ')", [a.id])).toEqual({ ok: true });
    expect(await m.words(a.id)).toEqual({ body: "After", edited: true, unsent: false });
    expect(await act(k.crew, "public.unsend_message($1)", [a.id])).toEqual({ ok: true });
    expect(await m.words(a.id)).toEqual({ body: null, edited: true, unsent: true });
    await m.sentSecondsAgo(b.id, 61);
    expect(await act(k.crew, "public.edit_message($1, 'After')", [b.id])).toEqual({ ok: false, reason: "too_late" });
    expect(await act(k.crew, "public.unsend_message($1)", [b.id])).toEqual({ ok: false, reason: "too_late" });
    expect((await m.words(b.id)).body).toBe("Before");
  });

  it("only the writer can, owners included", async () => {
    const k = await m.jobPeople();
    const { id } = await m.send(k.crew, { kind: "team", job: k.job });
    for (const other of [k.owner, k.office, k.crew_lead, k.homeowner]) {
      const client = await m.as(other);
      expect(await sqlState(client.query("select public.edit_message($1, 'Changed')", [id]))).toBe("42501");
      expect(await sqlState(client.query("select public.unsend_message($1)", [id]))).toBe("42501");
    }
  });

  it("an unsent message stays unsent, and unsending twice is fine", async () => {
    const k = await m.jobPeople();
    const { id } = await m.send(k.crew, { kind: "team", job: k.job });
    expect(await act(k.crew, "public.unsend_message($1)", [id])).toEqual({ ok: true });
    expect(await act(k.crew, "public.unsend_message($1)", [id])).toEqual({ ok: true });
    expect(await act(k.crew, "public.edit_message($1, 'Back')", [id])).toEqual({ ok: false, reason: "too_late" });
  });

  it("the words can only be taken away whole when files are left", async () => {
    const k = await m.jobPeople();
    const plain = await m.send(k.crew, { kind: "team", job: k.job });
    expect(await sqlState((await m.as(k.crew)).query("select public.edit_message($1, ' ')", [plain.id]))).toBe("22023");
    const photo = await m.upload(k.crew);
    const withPhoto = await m.send(k.crew, { kind: "team", job: k.job }, { files: [photo.id] });
    expect(await act(k.crew, "public.edit_message($1, ' ')", [withPhoto.id])).toEqual({ ok: true });
    expect((await m.words(withPhoto.id)).body).toBeNull();
  });

  it("nobody changes a message any other way, not even with the server's key", async () => {
    const k = await m.jobPeople();
    const { id } = await m.send(k.crew, { kind: "team", job: k.job });
    await m.sentSecondsAgo(id, 120);
    for (const change of ["body = 'Changed', edited_at = now()", "body = null, unsent_at = now()", "author_name = 'Someone'", "seq = 99", "sent_at = now()"]) {
      expect(await sqlState(database().admin.query(`update public.messages set ${change} where id = $1`, [id])), change).not.toBeNull();
    }
    const { rows } = await database().admin.query<{ writes: boolean }>("select has_table_privilege('service_role', 'public.messages', 'insert,update,truncate') as writes");
    expect(rows[0]?.writes).toBe(false);
  });
});

describe("answered and read", () => {
  it("a reply from the office answers it; so does No reply needed; a newer message asks again", async () => {
    const k = await m.jobPeople();
    const to = { kind: "homeowner", job: k.job };
    const clear = async (conversation: string, seq: number) => (await m.as(k.office)).query("select public.clear_needs_answer($1, $2)", [conversation, seq]);
    const { conversation, seq } = await m.send(k.homeowner, to);
    expect(await m.needsAnswer(conversation)).toBe(true);
    await m.send(k.office, to);
    expect(await m.needsAnswer(conversation)).toBe(false);
    const thanks = await m.send(k.homeowner, to, { body: "Thanks" });
    // Cleared up to what was on the screen, not what came since.
    await clear(conversation, seq);
    expect(await m.needsAnswer(conversation)).toBe(true);
    await clear(conversation, thanks.seq);
    expect(await m.needsAnswer(conversation)).toBe(false);
    await m.send(k.homeowner, to);
    expect(await m.needsAnswer(conversation)).toBe(true);
  });

  it("an unsent question needs no answer, and an unsent answer answers nothing", async () => {
    const k = await m.jobPeople();
    const to = { kind: "homeowner", job: k.job };
    const question = await m.send(k.homeowner, to);
    const answer = await m.send(k.office, to);
    await (await m.as(k.office)).query("select public.unsend_message($1)", [answer.id]);
    expect(await m.needsAnswer(question.conversation)).toBe(true);
    await (await m.as(k.homeowner)).query("select public.unsend_message($1)", [question.id]);
    expect(await m.needsAnswer(question.conversation)).toBe(false);
  });

  it("only owner and office clear it, and a private channel has nothing to clear", async () => {
    const k = await m.jobPeople();
    const { conversation } = await m.send(k.crew, { kind: "team", job: k.job });
    for (const other of [k.crew, k.homeowner, k.sub]) expect(await sqlState((await m.as(other)).query("select public.clear_needs_answer($1, 1)", [conversation]))).toBe("42501");
    const channel = await m.channel(k.owner, [k.crew]);
    await m.send(k.crew, { conversation: channel });
    expect(await m.needsAnswer(channel)).toBe(false);
    for (const person of [k.owner, k.office]) expect(await sqlState((await m.as(person)).query("select public.clear_needs_answer($1, 1)", [channel]))).toBe("42501");
  });

  it("reading only moves forward, never past the last message, and only for who is in it", async () => {
    const k = await m.jobPeople();
    const { conversation } = await m.send(k.office, { kind: "team", job: k.job });
    await m.send(k.office, { conversation });
    const mark = async (who: string, seq: number) => (await m.as(who)).query("select public.mark_conversation_read($1, $2)", [conversation, seq]);
    const readTo = async (who: string) => (await database().admin.query<{ n: number }>("select read_seq::int as n from public.conversation_reads where conversation_id = $1 and user_id = $2", [conversation, who])).rows[0]?.n;
    expect(await readTo(k.office)).toBe(2);
    await mark(k.crew, 2);
    await mark(k.crew, 1);
    expect(await readTo(k.crew)).toBe(2);
    await mark(k.crew_lead, 999);
    expect(await readTo(k.crew_lead)).toBe(2);
    expect(await sqlState(mark(k.homeowner, 1))).toBe("42501");
  });
});

describe("the record", () => {
  it("a job with messages can't be deleted", async () => {
    const owner = await fx.person("owner");
    const job = await fx.job();
    await database().admin.query("update public.jobs set status = 'pre_construction' where id = $1", [job]);
    await database().admin.query("insert into public.conversations (kind, job_id) values ('team', $1)", [job]);
    const attempt = (await m.as(owner)).query("select public.delete_job($1)", [job]);
    await expect(attempt).rejects.toThrow("This job has messages. Keep it.");
  });

  it("a deleted login leaves its messages and their files, with the name they were sent under", async () => {
    const k = await m.jobPeople();
    const photo = await m.upload(k.crew);
    const { id } = await m.send(k.crew, { kind: "team", job: k.job }, { files: [photo.id] });
    await database().admin.query("delete from public.profiles where id = $1", [k.crew]);
    const { rows } = await database().admin.query("select author_id, author_name, body from public.messages where id = $1", [id]);
    expect(rows).toEqual([{ author_id: null, author_name: "crew person", body: "Hello" }]);
    expect(await m.canOpen(k.crew_lead, photo.id)).toBe(true);
  });

  it("no words, file name, channel name or kind in the audit log, and one entry for each thing done", async () => {
    const k = await m.jobPeople();
    const channel = await m.channel(k.owner, [k.crew], "Zebra plans");
    const file = await m.upload(k.crew, "walrus-invoice.pdf", "application/pdf");
    const sent = await m.send(k.crew, { conversation: channel }, { body: "Ostrich at noon", files: [file.id] });
    await (await m.as(k.crew)).query("select public.edit_message($1, 'Pelican at noon')", [sent.id]);
    await (await m.as(k.crew)).query("select public.unsend_message($1)", [sent.id]);
    const { rows } = await database().admin.query<{ table_name: string; action: string; before: unknown; after: unknown }>(
      "select table_name, action, before, after from public.audit_log where row_id = any($1) order by occurred_at",
      [[channel, sent.id, file.id]],
    );
    const all = JSON.stringify(rows);
    expect(all).not.toMatch(/zebra|walrus|ostrich|pelican|private"/i);
    expect(rows.filter((r) => r.table_name === "messages").map((r) => r.action)).toEqual(["insert", "update", "update"]);
    expect(rows.filter((r) => r.table_name === "conversations").map((r) => r.action)).toEqual(["insert"]);
  });
});

describe("opening a conversation and sending straight away", () => {
  const waiting = async (count: number) => {
    await expect
      .poll(async () => (await database().admin.query<{ n: number }>("select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'")).rows[0]?.n, { timeout: 10_000 })
      .toBe(count);
  };
  /** A connection that can hold any row still, to stop the others exactly where the test needs them. */
  const holderFor = async (who: string) => {
    const client = await fx.as(who);
    await client.query("reset role");
    return client;
  };
  const stands = async (who: string, conversation: string) =>
    (
      await database().admin.query<{ read_seq: number; unread: number }>(
        "select r.read_seq::int, (select count(*)::int from public.notifications n where n.recipient_id = r.user_id and n.entity_id = r.conversation_id and n.read_at is null) as unread from public.conversation_reads r where r.conversation_id = $1 and r.user_id = $2",
        [conversation, who],
      )
    ).rows;

  it("marking read and sending at once both go through (0059)", async () => {
    const k = await m.jobPeople();
    const { conversation } = await m.send(k.crew_lead, { kind: "team", job: k.job });
    const holder = await holderFor(k.office);
    const reader = await fx.as(k.crew);
    // The send stops halfway, at somebody else's notification, holding the writer's own; then the writer's screen marks
    // what it shows as read.
    await holder.query("begin");
    await holder.query("select 1 from public.notifications where recipient_id = $1 and entity_id = $2 for update", [k.office, conversation]);
    const sent = m.send(k.crew, { conversation }, { body: "Got it." });
    await waiting(1);
    const marked = reader.query("select public.mark_conversation_read($1, 1)", [conversation]);
    await waiting(2);
    await holder.query("commit");
    const outcome = await Promise.allSettled([sent, marked]);
    expect(outcome.map((o) => (o.status === "fulfilled" ? "done" : String(o.reason)))).toEqual(["done", "done"]);
    expect(await stands(k.crew, conversation)).toEqual([{ read_seq: 2, unread: 0 }]);
  });

  it("a message that arrives while an older one is being marked read still says New (0059)", async () => {
    const k = await m.jobPeople();
    const { conversation } = await m.send(k.crew_lead, { kind: "team", job: k.job });
    await m.markRead(k.crew, conversation, 0);
    const holder = await holderFor(k.office);
    await holder.query("begin");
    await holder.query("select 1 from public.conversation_reads where user_id = $1 and conversation_id = $2 for update", [k.crew, conversation]);
    // Marking stops after it has looked at what the newest message is; another one comes before it goes on.
    const marked = m.markRead(k.crew, conversation, 1);
    await waiting(1);
    const sent = m.send(k.crew_lead, { conversation });
    await Promise.race([sent, new Promise((resolve) => setTimeout(resolve, 500))]);
    await holder.query("commit");
    await Promise.all([marked, sent]);
    expect(await stands(k.crew, conversation)).toEqual([{ read_seq: 1, unread: 1 }]);
  });
});
