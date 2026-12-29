// 0053 on a throwaway Postgres: invoices without a contract. A quick job's total is received, refunded, disputed and
// reported like any other invoice, and contract invoices are untouched (their own tests still pass as they were).
// Plan docs/superpowers/plans/2026-12-29-phase-5b-quick-jobs.md Task 1.
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { moneyPage, shapeMoneyList } from "~/lib/money-list";
import { contractSteps, type ExecutedContract } from "./support/contracts";
import { fixtures, sqlState } from "./support/fixtures";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";
import { proposalSteps } from "./support/proposals";
import { quickJobSteps } from "./support/quick-jobs";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
const fx = fixtures(database);
const admin = () => database().admin;
const sessions = new Map<string, Promise<Client>>();
function as(userId: string): Promise<Client> {
  const session = sessions.get(userId) ?? fx.as(userId);
  sessions.set(userId, session);
  return session;
}
const p = proposalSteps(database, as);
const c = contractSteps(database, fx, p, as);
const q = quickJobSteps(database);

type Start = { ok: boolean; reason?: string; payment?: string; amount_cents?: number; session_url?: string | null; close?: string };
type View = { state: string; name: string; day: string; amount_cents: number; balance_cents: number; number: number; paid_at: string | null; paid_on: string | null; method: string | null; refunded_cents: number };
let k: ExecutedContract;
let owner = "";
let office = "";

const start = async (key: string | null): Promise<Start | undefined> => (await c.asServer<{ r: Start }>("select public.start_quick_payment($1) as r", [key]))[0]?.r;
const view = async (key: string): Promise<View | null | undefined> => (await c.asServer<{ r: View | null }>("select public.quick_pay_view($1) as r", [key]))[0]?.r;
const record = async (payment: string | undefined, status: string, intent: string | null = null) =>
  c.asServer("select public.record_payment_state($1, $2, false, $3, null, 567)", [payment, status, intent]);
const money = async (invoice: string) => p.one(admin().query<{ balance_cents: string; overpaid_cents: string }>("select balance_cents, overpaid_cents from public.invoice_totals($1)", [invoice]));
const jobStatus = async (job: string) => (await p.one(admin().query<{ status: string }>("select status from public.jobs where id = $1", [job]))).status;
const messages = (on: boolean) => admin().query("update public.company_lead_settings set homeowner_messages_enabled = $1", [on]);
const emails = async (like: string) =>
  (await admin().query<{ recipient: string; template: string; payload: Record<string, unknown>; operation_key: string }>("select recipient, template, payload, operation_key from public.outbound_operations where operation_key like $1", [like])).rows;
const told = async (kind: string, invoice: string) =>
  (await admin().query<{ recipient_id: string }>("select recipient_id from public.notifications where kind = $1 and entity_id = $2 and recipient_id = any($3)", [kind, invoice, [owner, office]])).rows.map((r) => r.recipient_id).sort();
const check = async (invoice: string, cents: number, reference: string) =>
  (await p.one((await as(office)).query<{ id: string }>("select public.record_offline_payment($1, 'check', $2, public.company_today(), $3) as id", [invoice, cents, reference]))).id;
async function paidByCard(invoice: { key: string }): Promise<string> {
  const s = await start(invoice.key);
  if (s?.payment === undefined) throw new Error(`not started: ${JSON.stringify(s)}`);
  await record(s.payment, "succeeded", `pi_${s.payment}`);
  return s.payment;
}

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await c.company();
  k = await c.executedContract();
  owner = k.owner;
  office = k.office;
}, 120_000);
afterAll(async () => {
  await started?.stop();
});

describe("an invoice without a contract", () => {
  it("has all of its contract or none of it", async () => {
    const { job } = await q.quickJob();
    const insert = (columns: string, values: string) =>
      sqlState(admin().query(`insert into public.invoices (number, job_id, name, amount_cents, send_when_ready, ${columns}) values (90001, '${job}', 'Sink', 18500, false, ${values})`));
    const open = "'open', public.company_today(), clock_timestamp()";
    expect(await insert("status, due_on, sent_at", open)).toBe("23514");
    expect(await insert("status, due_on, sent_at, link_key", `${open}, 'short'`)).toBe("23514");
    expect(await insert("status, due_on, sent_at, link_key, contract_id", `${open}, '${"b".repeat(64)}', '${k.contract}'`)).toBe("23514");
    expect(await insert("contract_id, revision_id", `'${k.contract}', '${k.revision}'`)).toBe("23514");
    // Nothing to review: whoever sets the total shows it at once.
    expect(await insert("status, link_key", `'review', '${"b".repeat(64)}'`)).toBe("23514");
  });

  it("needs a quick job, and there is one live total per job", async () => {
    const plain = await fx.job("Not quick");
    expect(await sqlState(q.total(plain))).toBe("22023");
    const { job } = await q.quickJob();
    await q.total(job);
    expect(await sqlState(q.total(job))).toBe("23505");
  });

  it("keeps its key, amount and job", async () => {
    const { job } = await q.quickJob();
    const total = await q.total(job);
    expect(await sqlState(admin().query("update public.invoices set link_key = $2 where id = $1", [total.id, "c".repeat(64)]))).toBe("42501");
    expect(await sqlState(admin().query("update public.invoices set amount_cents = 1 where id = $1", [total.id]))).toBe("42501");
  });

  it("the link key is in no audit entry, and signed-in people can't read it", async () => {
    const { job } = await q.quickJob();
    const total = await q.total(job);
    const { n } = await p.one(admin().query<{ n: string }>("select count(*) as n from public.audit_log where coalesce(before::text, '') || coalesce(after::text, '') like '%' || $1 || '%'", [total.key]));
    expect(n).toBe("0");
    for (const person of [owner, office]) {
      const client = await as(person);
      expect(await sqlState(client.query("select link_key from public.invoices"))).toBe("42501");
      expect((await client.query("select number from public.invoices where id = $1", [total.id])).rows).toHaveLength(1);
    }
  });

  it("a contract's invoice has no key and still needs its PDF", async () => {
    const invoice = await c.bill(k.office, k.contract, 1);
    expect(await sqlState(admin().query("update public.invoices set status = 'open', due_on = public.company_today(), sent_at = now() where id = $1", [invoice]))).toBe("23514");
    await c.sendInvoice(k.office, invoice);
    expect((await p.one(admin().query<{ link_key: string | null }>("select link_key from public.invoices where id = $1", [invoice]))).link_key).toBeNull();
  });

  it("can't be voided on its own", async () => {
    const { job } = await q.quickJob();
    const total = await q.total(job);
    await expect((await as(office)).query("select public.void_invoice($1, 'Wrong')", [total.id])).rejects.toThrow("Change the total or call the job off instead.");
  });
});

describe("paying by link", () => {
  it("a card payment is received, the job is Complete, and owners and office are told", async () => {
    const { job } = await q.quickJob();
    const total = await q.total(job);
    expect(await view(total.key)).toMatchObject({ state: "open", name: "Leaking kitchen sink", amount_cents: 18500, balance_cents: 18500, number: total.number, paid_at: null, paid_on: null, method: null, refunded_cents: 0 });
    const s = await start(total.key);
    expect(s).toMatchObject({ ok: true, amount_cents: 18500, session_url: null });
    expect(await jobStatus(job)).toBe("scheduled");
    await record(s?.payment, "succeeded", "pi_first");
    expect(await money(total.id)).toMatchObject({ balance_cents: "0", overpaid_cents: "0" });
    expect(await jobStatus(job)).toBe("complete");
    const after = await view(total.key);
    expect(after).toMatchObject({ state: "paid", balance_cents: 0, method: "card" });
    expect(after?.paid_at).not.toBeNull();
    expect(after?.paid_on).toBe(after?.day);
    expect(await told("payment_received", total.id)).toEqual([owner, office].sort());
    expect(await start(total.key)).toMatchObject({ ok: false, reason: "paid" });
  });

  it("the view holds nothing about the customer, fees or Stripe", async () => {
    const { job } = await q.quickJob();
    const total = await q.total(job);
    await paidByCard(total);
    expect(Object.keys((await view(total.key)) ?? {}).sort()).toEqual(["amount_cents", "balance_cents", "day", "declined", "live_payment", "method", "name", "number", "paid_at", "paid_on", "refunded_cents", "state"]);
    expect(JSON.stringify(await view(total.key))).not.toMatch(/Rosa|Alvarez|7175550148|example\.test|pi_/);
  });

  it("a part payment by check leaves the job open and the rest due", async () => {
    const { job } = await q.quickJob();
    const total = await q.total(job);
    await check(total.id, 10000, "PART");
    expect(await jobStatus(job)).toBe("scheduled");
    expect(await view(total.key)).toMatchObject({ state: "open", balance_cents: 8500, amount_cents: 18500 });
    expect(await start(total.key)).toMatchObject({ ok: true, amount_cents: 8500 });
  });

  it("a check for all of it completes the job", async () => {
    const { job } = await q.quickJob();
    const total = await q.total(job);
    await check(total.id, 18500, "2214");
    expect(await jobStatus(job)).toBe("complete");
    expect(await view(total.key)).toMatchObject({ state: "paid", method: "check", paid_at: null });
  });

  it("two starts by link share one payment", async () => {
    const { job } = await q.quickJob();
    const total = await q.total(job);
    const [one, two] = await Promise.all([database().connectAs(owner), database().connectAs(owner)]);
    for (const client of [one, two]) await client.query("reset role; set role service_role");
    await one.query("begin");
    const first = (await p.one(one.query<{ r: Start }>("select public.start_quick_payment($1) as r", [total.key]))).r;
    const waiting = p.one(two.query<{ r: Start }>("select public.start_quick_payment($1) as r", [total.key]));
    await new Promise((resolve) => setTimeout(resolve, 150));
    await one.query("commit");
    expect((await waiting).r).toMatchObject({ ok: true, payment: first.payment });
  });

  it("the eleventh payment in ten minutes is refused, and an open page given back isn't counted", async () => {
    const { job } = await q.quickJob();
    const total = await q.total(job);
    for (let i = 0; i < 10; i += 1) {
      const s = await start(total.key);
      expect(s, `try ${String(i + 1)}`).toMatchObject({ ok: true });
      expect((await start(total.key))?.payment).toBe(s?.payment);
      await record(s?.payment, "expired");
    }
    expect(await start(total.key)).toMatchObject({ ok: false, reason: "too_many" });
  });

  it("a page past its hour is closed before another is opened", async () => {
    const { job } = await q.quickJob();
    const total = await q.total(job);
    const s = await start(total.key);
    await c.asServer("select public.attach_checkout_session($1, 'cs_old', 'https://checkout.example.test/cs_old', now() - interval '1 minute')", [s?.payment]);
    expect(await start(total.key)).toEqual({ ok: false, close: s?.payment });
  });

  it("John's card limit, or none set, doesn't stop a quick job", async () => {
    const { job } = await q.quickJob();
    const total = await q.total(job);
    await admin().query("update public.company_payment_settings set card_limit_cents = null");
    expect(await start(total.key)).toMatchObject({ ok: true });
    await admin().query("update public.company_payment_settings set card_limit_cents = 100");
    expect(await start(total.key)).toMatchObject({ ok: true });
    await admin().query("update public.company_payment_settings set card_limit_cents = null");
  });

  it("a wrong key, a missing one and a contract's invoice get the same answer", async () => {
    for (const key of ["d".repeat(64), "", "not a key", null]) {
      expect(await start(key)).toEqual({ ok: false, reason: "not_billable" });
      expect(await view(key ?? "")).toBeNull();
    }
  });

  it("a replaced total says so and can't be paid; one voided for good says nothing", async () => {
    const { job } = await q.quickJob();
    const old = await q.total(job);
    await admin().query("update public.invoices set status = 'void', voided_at = now(), void_reason = 'Total changed' where id = $1", [old.id]);
    expect(await view(old.key)).toBeNull();
    const now = await q.total(job, 22000);
    expect(await view(old.key)).toMatchObject({ state: "replaced" });
    expect(await start(old.key)).toEqual({ ok: false, reason: "not_billable" });
    expect(await view(now.key)).toMatchObject({ state: "open", amount_cents: 22000 });
  });

  it("money that lands on a replaced total is reported to the owner and still shows as paid to whoever paid it", async () => {
    const { job } = await q.quickJob();
    const old = await q.total(job);
    const s = await start(old.key);
    await admin().query("update public.invoices set status = 'void', voided_at = now(), void_reason = 'Total changed' where id = $1", [old.id]);
    const now = await q.total(job, 22000);
    await record(s?.payment, "succeeded", "pi_late");
    expect(await told("payment_overpaid", old.id)).toEqual([owner]);
    expect(await view(old.key)).toMatchObject({ state: "paid" });
    // The live total is still to pay, so the job isn't done.
    expect(await jobStatus(job)).toBe("scheduled");
    expect(await money(now.id)).toMatchObject({ balance_cents: "22000" });
  });
});

describe("money going back", () => {
  it("a refund, a dispute and a check taken back leave the job Complete with the right balance", async () => {
    const refunded = await q.quickJob();
    const a = await q.total(refunded.job);
    const payment = await paidByCard(a);
    const r = await p.one((await as(owner)).query<{ r: { refund: string } }>("select public.start_refund($1, 8500, 'Goodwill') as r", [payment]));
    await c.asServer("select public.record_refund_state($1, 8500, 'succeeded', 're_quick', $2)", [payment, r.r.refund]);
    expect(await money(a.id)).toMatchObject({ balance_cents: "0" });
    expect(await view(a.key)).toMatchObject({ state: "paid", refunded_cents: 8500 });
    expect(await jobStatus(refunded.job)).toBe("complete");

    const disputed = await q.quickJob();
    const b = await q.total(disputed.job);
    await c.asServer("select public.record_dispute($1, 'du_quick', 18500, 'taken')", [await paidByCard(b)]);
    expect(await money(b.id)).toMatchObject({ balance_cents: "18500" });
    expect(await jobStatus(disputed.job)).toBe("complete");

    const checked = await q.quickJob();
    const d = await q.total(checked.job);
    await (await as(office)).query("select public.take_back_payment($1, 'Bounced')", [await check(d.id, 18500, "9")]);
    expect(await money(d.id)).toMatchObject({ balance_cents: "18500" });
    expect(await jobStatus(checked.job)).toBe("complete");
  });
});

describe("telling people", () => {
  it("the receipt and the refund go to the customer's email only while homeowner emails are on, and to nobody without one", async () => {
    await messages(false);
    const quiet = await q.quickJob();
    expect(await emails(`payment_received:${await paidByCard(await q.total(quiet.job))}:%`)).toEqual([]);
    await messages(true);
    const none = await q.quickJob({ email: null });
    expect(await emails(`payment_received:${await paidByCard(await q.total(none.job))}:%`)).toEqual([]);
    const some = await q.quickJob();
    const total = await q.total(some.job);
    const payment = await paidByCard(total);
    const [receipt, ...more] = await emails(`payment_received:${payment}:%`);
    expect(more).toEqual([]);
    expect(receipt).toMatchObject({ recipient: some.email, template: "payment_received", payload: { invoice: total.id, signerName: "Rosa Alvarez", amountCents: 18500, balanceCents: 0, method: "card" } });
    expect(receipt?.operation_key.endsWith(some.customer)).toBe(true);
    expect(JSON.stringify(receipt)).not.toContain(total.key);
    expect((await p.one(admin().query<{ due: boolean }>("select public.homeowner_message_still_due($1) as due", [receipt?.operation_key]))).due).toBe(true);
    const r = await p.one((await as(owner)).query<{ r: { refund: string } }>("select public.start_refund($1, 500, 'Goodwill') as r", [payment]));
    await c.asServer("select public.record_refund_state($1, 500, 'succeeded', 're_mail', $2)", [payment, r.r.refund]);
    const refunds = await emails(`refund:${r.r.refund}:%`);
    expect(refunds.map((e) => e.recipient)).toEqual([some.email]);
    expect(JSON.stringify(refunds)).not.toMatch(/Goodwill/);
    await messages(false);
  });

  it("a card that fails for good emails no one: the customer saw it on the page", async () => {
    await messages(true);
    const { job } = await q.quickJob();
    const s = await start((await q.total(job)).key);
    await record(s?.payment, "failed");
    expect(await emails(`payment_failed:${s?.payment ?? ""}:%`)).toEqual([]);
    await messages(false);
  });

  it("unpaid tells owners and office once, not before 7 the next morning", async () => {
    const { job } = await q.quickJob();
    const total = await q.total(job);
    const paid = await q.total((await q.quickJob()).job);
    await paidByCard(paid);
    const zone = async (hour: number) =>
      (await p.one(admin().query<{ name: string }>("select name from pg_timezone_names where extract(hour from now() at time zone name) = $1 and name like 'Etc/%' order by name limit 1", [hour]))).name;
    const at = async (hour: number) => {
      await admin().query("update public.company_settings set timezone = $1", [await zone(hour)]);
      // The day before, whatever the zone: only a fixture may move a due day.
      await admin().query("alter table public.invoices disable trigger refuse_invoice_change");
      await admin().query("update public.invoices set due_on = public.company_today() - 1 where id = any($1)", [[total.id, paid.id]]);
      await admin().query("alter table public.invoices enable trigger refuse_invoice_change");
      await c.asServer("select public.raise_overdue_invoices()");
    };
    await at(6);
    expect(await told("quick_job_unpaid", total.id)).toEqual([]);
    await at(7);
    await at(8);
    expect(await told("quick_job_unpaid", total.id)).toEqual([owner, office].sort());
    expect(await told("invoice_overdue", total.id)).toEqual([]);
    expect(await told("quick_job_unpaid", paid.id)).toEqual([]);
    await admin().query("update public.company_settings set timezone = 'America/New_York'");
  });
});

describe("Money", () => {
  it("lists both kinds", async () => {
    const { job } = await q.quickJob({ name: "Gutter repair" });
    const total = await q.total(job, 24000);
    const raw = (await p.one((await as(office)).query<{ r: { invoices: { id: string; quick: boolean; homeowners: string[] }[] } }>("select public.money_list() as r"))).r;
    expect(raw.invoices.find((i) => i.id === total.id)).toMatchObject({ quick: true, homeowners: ["Rosa Alvarez"], name: "Gutter repair" });
    const contract = raw.invoices.filter((i) => !i.quick);
    expect(contract.length).toBeGreaterThan(0);
    expect(contract[0]?.homeowners).toEqual(["Dana Miller"]);
    expect(moneyPage(shapeMoneyList(raw), "open", 1).rows.find((r) => r.id === total.id)).toMatchObject({ balanceCents: 24000, tag: { label: "Due today" } });
  });

  it("nobody signed in starts or reads a payment by its key", async () => {
    const total = await q.total((await q.quickJob()).job);
    for (const person of [owner, office, await fx.person("crew"), await fx.person("homeowner")]) {
      const client = await as(person);
      expect(await sqlState(client.query("select public.start_quick_payment($1)", [total.key]))).toBe("42501");
      expect(await sqlState(client.query("select public.quick_pay_view($1)", [total.key]))).toBe("42501");
    }
  });

  it("only owner and office read quick jobs, and nobody signed in writes one", async () => {
    const { job } = await q.quickJob();
    for (const person of [owner, office]) expect((await (await as(person)).query("select job_id from public.quick_jobs where job_id = $1", [job])).rows).toHaveLength(1);
    for (const role of ["crew_lead", "crew", "sub", "homeowner"] as const) {
      const id = await fx.person(role);
      await fx.member(job, id);
      expect((await (await as(id)).query("select job_id from public.quick_jobs")).rows, role).toEqual([]);
    }
    expect(await sqlState((await as(owner)).query("update public.quick_jobs set scheduled_at = now()"))).toBe("42501");
  });
});
