// Who may run and read what for messages (0055 on), on a throwaway Postgres: every function and table those migrations
// made, so a new one can't arrive open. The permission proof repeats it against Osborn Testing (Phase 6A Task 8).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
beforeAll(async () => {
  started = await startIsolatedDatabase();
});
afterAll(async () => {
  await started?.stop();
});

/** Signed-in people run these; each checks who they are. */
const SIGNED_IN = [
  "add_to_channel", "can_read_conversation", "channel_people", "clear_needs_answer", "close_channel", "conversation_for", "conversation_page", "create_channel", "edit_message", "inbox_list",
  "job_conversations", "mark_conversation_read", "message_targets", "my_conversations", "remove_from_channel", "send_message", "start_message_upload", "unsend_message",
];
/** Only other functions run these. */
const INTERNAL = ["conversation_answered_to", "conversation_candidates", "conversation_closed", "conversation_head", "conversation_needs_answer", "conversation_reader", "conversation_readers", "conversation_rights", "conversation_row", "lock_my_message", "drop_message_notices", "drop_notices_off_job", "drop_notices_out_of_channel", "message_alert_address", "message_alert_due", "message_alert_since", "message_alert_stands", "message_alert_still_due", "message_body", "message_link", "message_news", "notify_conversation", "queue_message_alerts", "refuse_message_change", "require_channel_owner", "unread_messages"];
const TABLES = ["conversation_members", "conversation_reads", "conversations", "message_alerts", "message_files", "messages"];

describe("what the message migrations made", () => {
  it("every function is listed, visitors run none, and signed-in people only the ones that check who they are", async () => {
    const { rows } = await database().admin.query<{ name: string; anon: boolean; signed_in: boolean; fixed_path: boolean }>(
      `select p.proname as name, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
              coalesce(p.proconfig::text, '') like '%search_path=%' as fixed_path
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname ~ '(message|conversation|channel|needs_answer|inbox|notices)'
         and p.proname not in ('homeowner_message_still_due', 'notification_channel_enabled', 'queue_homeowner_message', 'visit_message_details')
       order by 1`,
    );
    expect(rows.map((r) => r.name)).toEqual([...SIGNED_IN, ...INTERNAL].sort());
    expect(rows.filter((r) => r.anon).map((r) => r.name)).toEqual([]);
    expect(rows.filter((r) => !r.fixed_path).map((r) => r.name)).toEqual([]);
    expect(rows.filter((r) => r.signed_in).map((r) => r.name)).toEqual(SIGNED_IN);
  });

  it("nobody signed in reads or writes a table, and row rules are forced on each", async () => {
    const { rows } = await database().admin.query<{ name: string; open: boolean; forced: boolean }>(
      `select c.relname as name, bool_or(has_any_column_privilege(r.role, c.oid, 'select,insert,update') or has_table_privilege(r.role, c.oid, 'delete,truncate')) as open,
              c.relrowsecurity and c.relforcerowsecurity as forced
       from pg_class c join pg_namespace n on n.oid = c.relnamespace cross join (values ('anon'), ('authenticated')) as r (role)
       where n.nspname = 'public' and c.relkind = 'r' and c.relname ~ '(message|conversation)' group by c.relname, c.relrowsecurity, c.relforcerowsecurity order by 1`,
    );
    expect(rows).toEqual(TABLES.map((name) => ({ name, open: false, forced: true })));
  });
});
