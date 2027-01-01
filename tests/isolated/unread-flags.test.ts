// Phase 2 deep review (10 Dec 2026, migration 0030): the shell's "New" tags come from one question, not two.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtures } from "./support/fixtures";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
const fx = fixtures(database);

beforeAll(async () => {
  started = await startIsolatedDatabase();
});
afterAll(async () => {
  await started?.stop();
});

async function notice(recipient: string, kind: string, read = false): Promise<void> {
  await database().admin.query("insert into public.notifications (recipient_id, kind, title, read_at) values ($1, $2, 'Notice', $3)", [
    recipient,
    kind,
    read ? new Date().toISOString() : null,
  ]);
}

async function flags(userId: string): Promise<{ any_unread: boolean; lead_unread: boolean; message_unread: boolean } | undefined> {
  const { rows } = await (await fx.as(userId)).query<{ any_unread: boolean; lead_unread: boolean; message_unread: boolean }>("select * from public.my_unread_flags()");
  return rows[0];
}

describe("my_unread_flags (0030, 0057)", () => {
  it("nothing unread", async () => {
    const me = await fx.person("office");
    await notice(me, "lead_created", true);
    expect(await flags(me)).toEqual({ any_unread: false, lead_unread: false, message_unread: false });
  });

  it("something unread that isn't about leads", async () => {
    const me = await fx.person("office");
    await notice(me, "job_created");
    expect(await flags(me)).toEqual({ any_unread: true, lead_unread: false, message_unread: false });
  });

  it("unread lead news", async () => {
    const me = await fx.person("office");
    await notice(me, "lead_assigned");
    expect(await flags(me)).toEqual({ any_unread: true, lead_unread: true, message_unread: false });
  });

  it("only the person's own notifications count", async () => {
    const me = await fx.person("office");
    const other = await fx.person("office");
    await notice(other, "lead_created");
    expect(await flags(me)).toEqual({ any_unread: false, lead_unread: false, message_unread: false });
  });

  it("a kind that only starts like 'lead' is not lead news", async () => {
    const me = await fx.person("office");
    await notice(me, "leadership_note");
    expect(await flags(me)).toEqual({ any_unread: true, lead_unread: false, message_unread: false });
  });

  it("a disabled person gets nothing", async () => {
    const me = await fx.person("office", { status: "disabled" });
    await notice(me, "lead_created");
    expect(await flags(me)).toEqual({ any_unread: false, lead_unread: false, message_unread: false });
  });
});
