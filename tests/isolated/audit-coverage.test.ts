// Every table and column has an explicit audit decision. A migration that adds a table or a column without
// listing it in audit_field_policy (or here, with a reason) fails this test instead of going silently unaudited.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

/** Public tables deliberately not audited, and why. */
const NOT_AUDITED: Record<string, string> = {
  audit_log: "the log itself",
  audit_field_policy: "changed only by migrations",
  notifications: "system-written alerts; the change that raised each one is audited at its source",
  outbound_operations: "holds one-time links; the invitation that queued each email is audited",
  estimate_sections: "draft replaced whole on each save; frozen versions are the record",
  estimate_options: "draft replaced whole on each save; frozen versions are the record",
  estimate_lines: "draft replaced whole on each save; frozen versions are the record",
  estimate_version_sections: "immutable copies; the version row records who and when",
  estimate_version_options: "immutable copies; the version row records who and when",
  estimate_version_lines: "immutable copies; the version row records who and when",
  conversation_members: "its rows are kept and say who let whom in and when; every owner reads the log, and a private channel is for the people in it",
  conversation_reads: "how far each person has read; not a change to anything",
  message_alerts: "which email was about which conversation; would tell every owner who is in a private channel",
  message_files: "file names, which every owner would read in the log; the message's own entry says it was sent",
  quick_payment_checks: "when Stripe was last asked about an open page and whether a card was declined on it; the payment is the record",
  stripe_events: "message ids for handling each once; what a message changed is audited on the payment",
};

/** Columns of audited tables deliberately not captured, and why. */
const NOT_CAPTURED: Record<string, string> = {
  "invitations.token_hash": "a secret: whoever has it can accept the invitation",
  "proposals.link_key": "the proposal's address: with it someone can ask for a sign-in link to the recipient",
  "signing_requests.link_key": "a signer's address: with it someone can ask for a sign-in link to the signer",
  "signatures.drawing": "a drawn signature's stroke data (up to 20,000 characters); the executed PDF keeps it",
  "invoices.link_key": "a quick job's payment address: whoever has it can open the page",
  "payments.stripe_session_url": "the payment page's address: whoever has it can open the homeowner's page",
  "conversations.kind": "would tell every owner that a private channel exists",
  "conversations.name": "a private channel's name, for the people in it",
  "conversations.version": "a counter for open screens",
  "conversations.last_seq": "a counter; each message is its own entry",
  "conversations.considered_seq": "how far the cron has looked for emails to send",
  "conversations.cleared_seq": "No reply needed; tidies the inbox and changes no message",
  "messages.body": "the message's words, for the people in the conversation; every owner reads the log",
  "payments.checked_at": "when the cron last asked Stripe; not a change to the payment",
};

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

describe("audit coverage", () => {
  it("every public table is audited or deliberately left out", async () => {
    const { rows } = await database().admin.query<{ table_name: string; audited: boolean }>(`
      select t.table_name, exists (
        select 1 from information_schema.triggers g
        where g.event_object_schema = 'public' and g.event_object_table = t.table_name and g.trigger_name = 'audit_capture'
      ) as audited
      from information_schema.tables t
      where t.table_schema = 'public' and t.table_type = 'BASE TABLE'`);
    const undecided = rows.filter((r) => !r.audited && !(r.table_name in NOT_AUDITED)).map((r) => r.table_name);
    expect(undecided).toEqual([]);
    const auditedAnyway = rows.filter((r) => r.audited && r.table_name in NOT_AUDITED).map((r) => r.table_name);
    expect(auditedAnyway).toEqual([]);
  });

  it("every audited table has a field policy, and every column is captured or deliberately left out", async () => {
    const { rows } = await database().admin.query<{ column: string; captured: boolean | null }>(`
      select c.table_name || '.' || c.column_name as column, c.column_name = any (p.columns) as captured
      from information_schema.columns c
      join information_schema.triggers g
        on g.event_object_schema = 'public' and g.event_object_table = c.table_name and g.trigger_name = 'audit_capture'
       and g.event_manipulation = 'INSERT'
      left join public.audit_field_policy p on p.table_name = c.table_name
      where c.table_schema = 'public'`);
    const undecided = rows.filter((r) => r.captured !== true && !(r.column in NOT_CAPTURED)).map((r) => r.column);
    expect(undecided).toEqual([]);
  });

  it("every policy's key columns exist, so each entry gets a real row id", async () => {
    const { rows } = await database().admin.query<{ key: string }>(`
      select p.table_name || '.' || k as key
      from public.audit_field_policy p, unnest(p.key_columns) as k
      where not exists (
        select 1 from information_schema.columns c
        where c.table_schema = 'public' and c.table_name = p.table_name and c.column_name = k)`);
    expect(rows).toEqual([]);
  });

  it("credential changes in Supabase Auth are captured", async () => {
    const { rows } = await database().admin.query(
      "select 1 from information_schema.triggers where event_object_schema = 'auth' and event_object_table = 'users' and trigger_name = 'audit_credential_change'",
    );
    expect(rows.length).toBeGreaterThan(0);
  });
});
