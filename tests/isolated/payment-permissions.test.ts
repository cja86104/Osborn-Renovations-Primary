// Who may do what with invoices and payments (0049–0054), on a throwaway Postgres: every function and table those
// migrations made, so a new one can't arrive open. The permission proof repeats it against Osborn Testing as real
// signed-in people (tests/integration/permission-proof.test.ts).
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractSteps, SHA, type ExecutedContract } from "./support/contracts";
import { fixtures, sqlState } from "./support/fixtures";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";
import { proposalSteps } from "./support/proposals";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
const fx = fixtures(database);
const sessions = new Map<string, Promise<Client>>();
function as(userId: string): Promise<Client> {
  const session = sessions.get(userId) ?? fx.as(userId);
  sessions.set(userId, session);
  return session;
}
const p = proposalSteps(database, as);
const c = contractSteps(database, fx, p, as);

let k: ExecutedContract;
let other: ExecutedContract;
let invoice = "";
let target = "";
let check = "";
const people: Record<string, Client> = {};

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await c.company();
  k = await c.executedContract({ signers: 2 });
  other = await c.executedContract();
  invoice = await c.bill(k.office, k.contract, 1);
  await c.sendInvoice(k.office, invoice);
  target = await c.bill(other.office, other.contract, 1);
  await c.sendInvoice(other.office, target);
  check = (await p.one((await as(k.office)).query<{ id: string }>("select public.record_offline_payment($1, 'check', 100000, public.company_today(), 'CHECK-1') as id", [invoice]))).id;
  for (const role of ["crew_lead", "crew", "sub", "homeowner"] as const) {
    const id = await fx.person(role);
    await fx.member(k.job, id);
    people[role] = await as(id);
  }
  people.owner = await as(k.owner);
  people.office = await as(k.office);
  for (const [name, h] of [["dana", k.homeowners[0]], ["sam", k.homeowners[1]], ["other signer", other.homeowners[0]]] as const) {
    if (h === undefined) throw new Error("no signer");
    people[name] = h.client;
  }
}, 120_000);
afterAll(async () => {
  await started?.stop();
});
const who = (name: string): Client => {
  const client = people[name];
  if (client === undefined) throw new Error(`no ${name}`);
  return client;
};
const refused = async (names: string[], calls: Record<string, string>) => {
  for (const name of names) for (const [what, sql] of Object.entries(calls)) expect(await sqlState(who(name).query(sql)), `${name}: ${what}`).toBe("42501");
};

describe("what 0049 to 0054 made", () => {
  // Anything else these migrations made is internal: only other functions run it.
  const SIGNED_IN = [
    "bill_payment", "call_off_quick_job", "create_quick_job", "finish_invoice_send", "invoice_for_homeowner", "money_list", "move_quick_job", "my_payments", "my_quick_jobs", "payments_card", "prepare_invoice_send", "quick_job_card", "quick_job_for_taker", "quick_live_payment", "record_offline_payment",
    "save_payment_settings", "send_invoice_email", "set_quick_total", "start_payment", "start_refund", "take_back_payment", "void_invoice",
  ];
  const TABLES = ["company_payment_settings", "invoices", "payment_reversals", "payments", "quick_jobs", "quick_payment_checks", "refunds", "stripe_events"];

  it("visitors run none of it, and signed-in people only the functions that check who they are", async () => {
    const { rows } = await database().admin.query<{ name: string; anon: boolean; signed_in: boolean; fixed_path: boolean }>(
      `select p.proname as name, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
              coalesce(p.proconfig::text, '') like '%search_path=%' as fixed_path
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname ~ '(invoice|payment|quick|refund|dispute|stripe|checkout|money_list|billing_actor|contract_paid|contract_cancelled)' and p.proname <> 'contract_billing_open'`,
    );
    expect(rows.length).toBeGreaterThan(SIGNED_IN.length);
    expect(rows.filter((r) => r.anon).map((r) => r.name)).toEqual([]);
    expect(rows.filter((r) => !r.fixed_path).map((r) => r.name)).toEqual([]);
    expect([...new Set(rows.filter((r) => r.signed_in).map((r) => r.name))].sort()).toEqual(SIGNED_IN);
  });

  it("nobody signed in writes a table, visitors read none, and row rules are forced on each", async () => {
    const { rows } = await database().admin.query<{ name: string; writes: boolean; visitors: boolean; forced: boolean }>(
      `select c.relname as name, has_table_privilege('authenticated', c.oid, 'insert,update,delete,truncate') or has_any_column_privilege('authenticated', c.oid, 'insert,update') as writes,
              has_any_column_privilege('anon', c.oid, 'select,insert,update') as visitors, c.relrowsecurity and c.relforcerowsecurity as forced
       from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = any($1) order by 1`,
      [TABLES],
    );
    expect(rows).toEqual(TABLES.map((name) => ({ name, writes: false, visitors: false, forced: true })));
  });
});

describe("each person", () => {
  const FIELD_AND_HOMEOWNERS = ["crew_lead", "crew", "sub", "homeowner", "dana", "sam", "other signer"];

  it("everyone but owner and office is refused by the office's functions, and reads no table", async () => {
    await refused(FIELD_AND_HOMEOWNERS, {
      bill: `select public.bill_payment('${other.contract}', 2::smallint)`,
      prepare: `select public.prepare_invoice_send('${target}')`,
      finish: `select public.finish_invoice_send('${target}', current_date, gen_random_uuid(), '${SHA}')`,
      email: `select public.send_invoice_email('${target}')`,
      void: `select public.void_invoice('${target}', 'Refused')`,
      record: `select public.record_offline_payment('${target}', 'cash', 1000, current_date)`,
      "take back": `select public.take_back_payment('${check}', 'Refused')`,
      refund: `select public.start_refund('${check}', 1000, 'Refused', 'Refused')`,
      settings: "select public.save_payment_settings(true)",
      card: `select public.payments_card('${k.job}')`,
      money: "select public.money_list()",
    });
    for (const name of FIELD_AND_HOMEOWNERS) {
      for (const table of ["invoices", "payments", "payment_reversals", "refunds", "company_payment_settings"]) {
        expect((await who(name).query(`select id from public.${table}`)).rows, `${name}: ${table}`).toEqual([]);
      }
    }
  });

  it("only an owner refunds or changes the settings", async () => {
    await refused(["office"], { refund: `select public.start_refund('${check}', 1000, 'Refused', 'Refused')`, settings: "select public.save_payment_settings(true)" });
  });

  it("nobody signed in speaks for Stripe or runs the clock's work, or reads a payment page's address", async () => {
    await refused(["owner", "office", "dana"], {
      state: `select public.record_payment_state('${check}', 'succeeded', false)`,
      refund: `select public.record_refund_state('${check}', 1, 'succeeded')`,
      dispute: `select public.record_dispute('${check}', 'du_1', 1, 'taken')`,
      attach: `select public.attach_checkout_session('${check}', 'cs_1', 'https://x.example.test', now())`,
      event: "select public.begin_stripe_event('evt_1', 'x')",
      check: "select public.payments_to_check(1)",
      due: "select public.raise_due_invoices()",
      overdue: "select public.raise_overdue_invoices()",
      waiting: "select public.invoices_awaiting_send()",
      totals: `select * from public.invoice_totals('${invoice}')`,
      address: "select stripe_session_url from public.payments",
      messages: "select * from public.stripe_events",
    });
  });

  it("a homeowner who signed and was later disabled, or signed in some other way than an email link, reads and pays nothing", async () => {
    const sam = other.homeowners[0];
    if (sam === undefined) throw new Error("no signer");
    const byPassword = await database().connectAs(sam.id, [{ method: "password", timestamp: 1 }]);
    const calls = [`select public.invoice_for_homeowner('${target}')`, `select public.start_payment('${target}', 'bank')`];
    for (const sql of calls) expect(await sqlState(byPassword.query(sql)), `password: ${sql}`).toBe("42501");
    await database().admin.query("update public.profiles set status = 'disabled' where id = $1", [sam.id]);
    for (const sql of calls) expect(await sqlState(sam.client.query(sql)), `disabled: ${sql}`).toBe("42501");
    await database().admin.query("update public.profiles set status = 'active' where id = $1", [sam.id]);
    expect(await sqlState(sam.client.query(calls[0] ?? ""))).toBeNull();
  });

  it("only the homeowners who signed read an invoice or pay it: not one on the same job, another signer or the staff", async () => {
    await refused(["crew_lead", "crew", "sub", "homeowner", "other signer", "owner", "office"], {
      read: `select public.invoice_for_homeowner('${invoice}')`,
      pay: `select public.start_payment('${invoice}', 'bank')`,
    });
    for (const name of ["dana", "sam"]) {
      const view = await p.one(who(name).query<{ r: unknown }>("select public.invoice_for_homeowner($1) as r", [invoice]));
      expect(JSON.stringify(view.r)).not.toMatch(/"[a-z_]*(fee|stripe|reason|reference|email)[a-z_]*":|CHECK-1/);
      const mine = await p.one(who(name).query<{ r: { contract_id: string }[] }>("select public.my_payments() as r"));
      expect(mine.r.map((x) => x.contract_id)).toEqual([k.contract]);
    }
  });
});
