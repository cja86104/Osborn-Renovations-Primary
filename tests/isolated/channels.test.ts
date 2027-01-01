// Private channels (0057) on a throwaway Postgres: made and run by an owner in them, and unknown to everyone else.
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

const make = (owner: string, people: string[], name = "Leadership") => m.ask<string>(owner, "create_channel($1, $2)", [name, people]);
const add = (who: string, channel: string, person: string) => m.ask(who, "add_to_channel($1, $2)", [channel, person]);
const remove = (who: string, channel: string, person: string) => m.ask(who, "remove_from_channel($1, $2)", [channel, person]);
const close = (who: string, channel: string) => m.ask(who, "close_channel($1)", [channel]);
const people = (who: string, channel: string) => m.ask<{ id: string; name: string; role: string; company: string | null; removable: boolean }[]>(who, "channel_people($1)", [channel]);

describe("making one", () => {
  it("an owner makes it with the people picked, whatever their role, and is in it", async () => {
    const k = await m.jobPeople();
    const channel = await make(k.owner, [k.crew_lead, k.office, k.sub, k.crew_lead, k.owner], "  Leadership ");
    expect((await m.page(k.owner, channel)).name).toBe("Leadership");
    expect((await people(k.owner, channel)).map((x) => x.id).sort()).toEqual([k.owner, k.crew_lead, k.office, k.sub].sort());
    for (const who of [k.owner, k.crew_lead, k.office, k.sub]) expect(await m.canRead(who, channel)).toBe(true);
    expect(await m.canRead(k.crew, channel)).toBe(false);
    expect((await m.mine(k.crew_lead)).find((r) => r.id === channel)).toMatchObject({ kind: "private", name: "Leadership" });
  });

  it("one for the owner alone is fine", async () => {
    const owner = await fx.person("owner");
    const channel = await make(owner, [], "Owner notes");
    expect((await m.trySend(owner, { conversation: channel }, { body: "Look at a second van" })).ok).toBe(true);
  });

  it("office, crew and the rest can't make one; a name is needed; nobody gone can be picked", async () => {
    const k = await m.jobPeople();
    for (const who of [k.office, k.crew_lead, k.crew, k.sub, k.homeowner]) expect(await sqlState(make(who, []))).toBe("42501");
    for (const name of ["", " \u00a0", "a".repeat(61)]) expect(await sqlState(make(k.owner, [], name))).toBe("22023");
    const gone = await fx.person("crew", { status: "disabled" });
    for (const person of [gone, randomUUID()]) expect(await sqlState(make(k.owner, [person]))).toBe("22023");
    expect((await database().admin.query("select 1 from public.conversations where created_by = $1", [k.owner])).rows).toEqual([]);
  });
});

describe("who knows about it", () => {
  it("office and a second owner see no name, count or row, in any function or table", async () => {
    const k = await m.jobPeople();
    const secondOwner = await fx.person("owner");
    const channel = await make(k.owner, [k.crew], "Zebra plans");
    const file = await m.upload(k.crew, "walrus.pdf", "application/pdf");
    await m.send(k.crew, { conversation: channel }, { body: "Ostrich at noon", files: [file.id] });
    for (const who of [secondOwner, k.office]) {
      const client = await m.as(who);
      const seen = JSON.stringify([
        await m.inbox(who),
        await m.ask(who, "job_conversations($1)", [k.job]),
        (await client.query("select * from public.files")).rows,
        (await client.query("select * from public.notifications")).rows,
      ]);
      for (const secret of [channel, file.id, "Zebra", "walrus", "Ostrich"]) expect(seen).not.toContain(secret);
      expect(await m.unread(who)).toBe(false);
      for (const table of ["conversations", "conversation_members", "messages", "message_files", "conversation_reads"]) {
        expect(await sqlState(client.query(`select * from public.${table}`))).toBe("42501");
      }
    }
    // The log every owner reads: that a message was sent, and nothing it said or where it was said by name.
    const log = JSON.stringify((await (await m.as(secondOwner)).query("select * from public.audit_log")).rows);
    expect(log).not.toMatch(/zebra|walrus|ostrich/i);
  });

  it("another owner's guess at its address gets the same answer as one that isn't there", async () => {
    const k = await m.jobPeople();
    const secondOwner = await fx.person("owner");
    const channel = await make(k.owner, [k.crew]);
    const answer = async (run: Promise<unknown>) => {
      try {
        await run;
        return "done";
      } catch (error) {
        return error instanceof Error ? error.message : "";
      }
    };
    for (const who of [secondOwner, k.office, k.crew_lead]) {
      for (const call of [(c: string) => m.page(who, c), (c: string) => people(who, c), (c: string) => add(who, c, who), (c: string) => remove(who, c, k.crew), (c: string) => close(who, c), (c: string) => m.markRead(who, c, 1), (c: string) => m.trySend(who, { conversation: c })]) {
        const real = await answer(call(channel));
        expect(real).not.toBe("done");
        expect(real).toBe(await answer(call(randomUUID())));
      }
    }
  });
});

describe("running one", () => {
  it("someone added sees what was said before; someone removed loses it at once; added back, they see it again", async () => {
    const k = await m.jobPeople();
    const channel = await make(k.owner, [k.crew_lead]);
    await m.send(k.owner, { conversation: channel }, { body: "Before Marcus" });
    await add(k.owner, channel, k.crew);
    await add(k.owner, channel, k.crew);
    expect((await m.page(k.crew, channel)).messages.map((t) => t.body)).toEqual(["Before Marcus"]);
    await remove(k.owner, channel, k.crew);
    await remove(k.owner, channel, k.crew);
    expect(await m.canRead(k.crew, channel)).toBe(false);
    await add(k.owner, channel, k.crew);
    expect(await m.canRead(k.crew, channel)).toBe(true);
    const { rows } = await database().admin.query("select added_by, removed_by from public.conversation_members where conversation_id = $1 and user_id = $2 order by added_at", [channel, k.crew]);
    expect(rows).toEqual([{ added_by: k.owner, removed_by: k.owner }, { added_by: k.owner, removed_by: null }]);
  });

  it("only an owner in it runs it, not the office or crew who are in it", async () => {
    const k = await m.jobPeople();
    const channel = await make(k.owner, [k.office, k.crew]);
    for (const who of [k.office, k.crew]) {
      expect(await sqlState(add(who, channel, k.crew_lead))).toBe("42501");
      expect(await sqlState(remove(who, channel, k.crew))).toBe("42501");
      expect(await sqlState(close(who, channel))).toBe("42501");
      expect(await sqlState(people(who, channel))).toBe("42501");
    }
  });

  it("the last owner can't be removed, and with a second one either can go", async () => {
    const k = await m.jobPeople();
    const secondOwner = await fx.person("owner");
    const channel = await make(k.owner, [k.crew]);
    expect((await people(k.owner, channel)).map((x) => [x.id, x.removable])).toEqual([[k.owner, false], [k.crew, true]]);
    expect(await sqlState(remove(k.owner, channel, k.owner))).toBe("22023");
    await add(k.owner, channel, secondOwner);
    expect((await people(k.owner, channel)).every((x) => x.removable)).toBe(true);
    // Each takes the other out at the same moment: one of them stays.
    const results = await Promise.all([sqlState(remove(k.owner, channel, secondOwner)), sqlState(remove(secondOwner, channel, k.owner))]);
    expect(results.filter((r) => r === null)).toHaveLength(1);
    const { rows } = await database().admin.query("select 1 from public.conversation_members m join public.profiles p on p.id = m.user_id where m.conversation_id = $1 and m.removed_at is null and p.role = 'owner'", [channel]);
    expect(rows).toHaveLength(1);
  });

  it("with its owner disabled or demoted it can be read and not written, and nobody else takes it over", async () => {
    const k = await m.jobPeople();
    await fx.person("owner");
    for (const change of ["status = 'disabled'", "role = 'office'"]) {
      const owner = await fx.person("owner");
      const channel = await make(owner, [k.crew, k.office]);
      await m.send(k.crew, { conversation: channel });
      await database().admin.query(`update public.profiles set ${change} where id = $1`, [owner]);
      expect(await m.page(k.crew, channel)).toMatchObject({ can_write: false, closed: true });
      expect(await sqlState(add(k.office, channel, k.crew_lead))).toBe("42501");
      if (change.startsWith("role")) expect(await sqlState(add(owner, channel, k.crew_lead))).toBe("42501");
    }
  });

  it("closed: read, not written, and people can still be taken out but not let in", async () => {
    const k = await m.jobPeople();
    const channel = await make(k.owner, [k.crew, k.crew_lead]);
    await m.send(k.crew, { conversation: channel });
    await close(k.owner, channel);
    await close(k.owner, channel);
    expect(await m.page(k.crew, channel)).toMatchObject({ closed: true, can_write: false });
    expect(await m.trySend(k.owner, { conversation: channel })).toEqual({ ok: false, reason: "closed" });
    expect(await sqlState(add(k.owner, channel, k.sub))).toBe("22023");
    await remove(k.owner, channel, k.crew);
    expect(await m.canRead(k.crew, channel)).toBe(false);
  });
});
