// 0049 on a throwaway Postgres: payment settings and invoices. Each payment in an executed contract becomes one invoice
// (at signing, on its date, or when someone taps Stage reached), waits for review or is sent, and is due the day it is
// sent (plan docs/superpowers/plans/2026-12-28-phase-5a-payments.md Task 1; spec §5, §7, §8).
import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { contractSteps, SCHEDULE, SHA, type ScheduleItem } from "./support/contracts";
import { fixtures, sqlState } from "./support/fixtures";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";
import { proposalSteps } from "./support/proposals";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
const fx = fixtures(database);
const admin = () => database().admin;
const sessions = new Map<string, Promise<Client>>();
function as(userId: string): Promise<Client> {
  let session = sessions.get(userId);
  if (session === undefined) {
    session = fx.as(userId);
    sessions.set(userId, session);
  }
  return session;
}
const p = proposalSteps(database, as);
const c = contractSteps(database, fx, p, as);

type InvoiceRow = {
  id: string; number: number; sort: number; name: string; amount_cents: string; status: string; due_on: string | null;
  send_when_ready: boolean; email_held_at: Date | null; email_queued_at: Date | null; void_reason: string | null; created_by: string | null;
};
async function invoicesOf(contract: string): Promise<InvoiceRow[]> {
  const { rows } = await admin().query<InvoiceRow>("select *, due_on::text as due_on from public.invoices where contract_id = $1 order by number", [contract]);
  return rows;
}
async function invoice(id: string): Promise<InvoiceRow> {
  return p.one(admin().query<InvoiceRow>("select *, due_on::text as due_on from public.invoices where id = $1", [id]));
}
const today = async () => (await p.one(admin().query<{ d: string }>("select public.company_today()::text as d"))).d;
const clock = () => c.asServer("select public.raise_due_invoices()");
const dated = (dueOn: string): ScheduleItem[] => [
  { name: "Deposit", amount_cents: 1000000, due_kind: "on_signing", due_on: null, stage: null },
  { name: "Progress", amount_cents: 340000, due_kind: "on_date", due_on: dueOn, stage: null },
];

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await c.company();
});
afterAll(async () => {
  await started?.stop();
});
beforeEach(async () => {
  await admin().query("update public.company_lead_settings set homeowner_messages_enabled = false");
  await admin().query("update public.company_payment_settings set send_automatically = false, card_limit_cents = null");
  await admin().query("update public.company_settings set timezone = 'America/New_York'");
});

describe("making invoices", () => {
  it("a double tap on Stage reached makes one invoice, from the contract's own payment", async () => {
    const k = await c.executedContract();
    const [first, second] = await Promise.all([
      (await fx.as(k.office)).query<{ id: string }>("select public.bill_payment($1, 1::smallint) as id", [k.contract]),
      (await fx.as(k.owner)).query<{ id: string }>("select public.bill_payment($1, 1::smallint) as id", [k.contract]),
    ]);
    expect(first.rows[0]?.id).toBe(second.rows[0]?.id);
    const rows = await invoicesOf(k.contract);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ sort: 1, name: "Cabinets installed", amount_cents: "446667", status: "review", due_on: null, send_when_ready: false });
  });

  it("two bills at once never share a number, and numbers start at 1001", async () => {
    const [a, b] = [await c.executedContract(), await c.executedContract()];
    const both = await Promise.all([a, b].map(async (k) => (await fx.as(k.office)).query<{ id: string }>("select public.bill_payment($1, 1::smallint) as id", [k.contract])));
    const numbers = new Set<number>();
    for (const r of both) numbers.add((await invoice(r.rows[0]?.id ?? "")).number);
    expect(numbers.size).toBe(2);
    const { low } = await p.one(admin().query<{ low: number }>("select min(number) as low from public.invoices"));
    expect(low).toBe(1001);
  });

  it("nothing is billed on a draft, sent, signed, withdrawn or cancelled contract", async () => {
    const sent = await c.sentContract();
    const office = await as(sent.office);
    const tryBill = () => sqlState(office.query("select public.bill_payment($1, 0::smallint)", [sent.contract]));
    expect(await tryBill()).toBe("22023");
    await clock();
    await c.sign(sent);
    expect(await tryBill()).toBe("22023");
    await clock();
    expect(await invoicesOf(sent.contract)).toHaveLength(0);
    await c.execute(sent);
    await (await as(sent.owner)).query("select public.cancel_contract($1, 'Dana', 'Selling the house')", [sent.contract]);
    expect(await tryBill()).toBe("22023");
    await clock();
    expect(await invoicesOf(sent.contract)).toHaveLength(0);

    const draft = await c.sentContract();
    await (await as(draft.office)).query("select public.withdraw_contract($1, 'Changed their mind')", [draft.contract]);
    expect(await sqlState((await as(draft.office)).query("select public.bill_payment($1, 0::smallint)", [draft.contract]))).toBe("22023");
  });

  it("a payment the contract doesn't have can't be billed", async () => {
    const k = await c.executedContract();
    expect(await sqlState((await as(k.office)).query("select public.bill_payment($1, 9::smallint)", [k.contract]))).toBe("P0002");
  });

  it("the clock makes a missing signing invoice once, and never a stage payment", async () => {
    const k = await c.executedContract();
    await clock();
    await clock();
    const rows = await invoicesOf(k.contract);
    expect(rows.map((r) => r.sort)).toEqual([0]);
    expect(rows[0]?.created_by).toBeNull();
  });

  it("raise_due_invoices can be asked about one contract", async () => {
    const [a, b] = [await c.executedContract(), await c.executedContract()];
    await c.asServer("select public.raise_due_invoices($1)", [a.contract]);
    expect(await invoicesOf(a.contract)).toHaveLength(1);
    expect(await invoicesOf(b.contract)).toHaveLength(0);
  });

  it("a dated payment is made on its date in the company timezone, not UTC", async () => {
    // Kiritimati and Etc/GMT+12 are 26 hours apart, so today in one is never today in the other.
    const { d } = await p.one(admin().query<{ d: string }>("select (now() at time zone 'Pacific/Kiritimati')::date::text as d"));
    const k = await c.executedContract({ schedule: dated(d) });
    await admin().query("update public.company_settings set timezone = 'Etc/GMT+12'");
    await clock();
    expect((await invoicesOf(k.contract)).map((r) => r.name)).toEqual(["Deposit"]);
    await admin().query("update public.company_settings set timezone = 'Pacific/Kiritimati'");
    await clock();
    expect((await invoicesOf(k.contract)).map((r) => r.name)).toEqual(["Deposit", "Progress"]);
  });

  it("the clock leaves a voided payment alone, and Bill now can bill it again under a new number", async () => {
    const k = await c.executedContract();
    await clock();
    const [deposit] = await invoicesOf(k.contract);
    await (await as(k.office)).query("select public.void_invoice($1, 'Billed too early')", [deposit?.id]);
    await clock();
    expect(await invoicesOf(k.contract)).toHaveLength(1);
    // Voided between the clock's list and its turn at the lock: it still makes nothing.
    const late = await p.one(admin().query<{ id: string | null }>("select public.create_invoice($1, 0::smallint, true) as id", [k.contract]));
    expect(late.id).toBeNull();
    const again = await invoice(await c.bill(k.office, k.contract, 0));
    expect(again.status).toBe("review");
    expect(again.number).toBeGreaterThan(deposit?.number ?? 0);
  });

  it("review tells owners and office, but not the person who billed it; automatic sending asks nobody", async () => {
    const k = await c.executedContract();
    const id = await c.bill(k.office, k.contract, 1);
    const told = async (entity: string) =>
      (await admin().query<{ recipient_id: string; link_path: string }>("select recipient_id, link_path from public.notifications where kind = 'invoice_to_review' and entity_id = $1", [entity])).rows;
    const first = await told(id);
    expect(first.map((r) => r.recipient_id)).toContain(k.owner);
    expect(first.map((r) => r.recipient_id)).not.toContain(k.office);
    expect(first[0]?.link_path).toBe(`/office/jobs/${k.job}`);

    await (await as(k.owner)).query("select public.save_payment_settings(true, 1000000)");
    const auto = await c.bill(k.office, k.contract, 2);
    expect((await invoice(auto)).send_when_ready).toBe(true);
    expect(await told(auto)).toHaveLength(0);
    const waiting = await c.asServer<{ id: string }>("select public.invoices_awaiting_send() as id");
    expect(waiting.map((r) => r.id)).toContain(auto);
    expect(waiting.map((r) => r.id)).not.toContain(id);
  });
});

describe("sending", () => {
  it("an invoice is due the day it is sent, and what is drawn on the PDF comes from the contract", async () => {
    const k = await c.executedContract({ signers: 2 });
    const id = await c.bill(k.office, k.contract, 1);
    const { view, file } = await c.sendInvoice(k.office, id);
    const row = await invoice(id);
    expect(view).toMatchObject({
      id, number: row.number, place: 2, of: 3, name: "Cabinets installed", stage: "Cabinets set and level", job_name: "Miller Kitchen",
      address: "418 Walnut St, Carlisle, PA", homeowners: ["Dana Miller", "Sam Miller"], amount_cents: 446667, contract_total_cents: 1340000,
      revision: 1, day: await today(),
    });
    // Names only: an invoice's random id can contain "fee".
    expect(Object.keys(view).join(" ")).not.toMatch(/cost|markup|margin|overhead|fee/i);
    expect(row).toMatchObject({ status: "open", due_on: await today() });
    const grants = await admin().query<{ user_id: string }>("select user_id from public.file_grants where file_id = $1", [file]);
    expect(grants.rows.map((g) => g.user_id).sort()).toEqual(k.homeowners.map((h) => h.id).sort());
    const told = await admin().query<{ recipient_id: string; link_path: string }>("select recipient_id, link_path from public.notifications where kind = 'invoice_sent' and entity_id = $1", [id]);
    expect(told.rows.map((r) => r.recipient_id).sort()).toEqual(k.homeowners.map((h) => h.id).sort());
    expect(told.rows[0]?.link_path).toBe(`/portal/invoices/${id}`);
    // The invoice email is the email: the in-app notice queues none of its own.
    expect((await admin().query("select 1 from public.outbound_operations where template = 'notification' and payload ->> 'linkPath' = $1", [`/portal/invoices/${id}`])).rows).toHaveLength(0);
  });

  it("a payment held past its date is due the day it is sent, never overdue on arrival", async () => {
    const k = await c.executedContract({ schedule: dated("2026-01-05") });
    await clock();
    const progress = (await invoicesOf(k.contract)).find((r) => r.name === "Progress");
    await c.sendInvoice(k.office, progress?.id ?? "");
    expect((await invoice(progress?.id ?? "")).due_on).toBe(await today());
    await c.asServer("select public.raise_overdue_invoices()");
    expect((await admin().query("select 1 from public.notifications where kind = 'invoice_overdue' and entity_id = $1", [progress?.id])).rows).toHaveLength(0);
  });

  it("sending twice answers false and keeps the first PDF", async () => {
    const k = await c.executedContract();
    const id = await c.bill(k.office, k.contract, 1);
    const { view, file } = await c.sendInvoice(k.office, id);
    const office = await as(k.office);
    const again = await p.one(office.query<{ done: boolean }>("select public.finish_invoice_send($1, $2::date, $3, $4) as done", [id, view.day, await c.storedPdf("invoice"), SHA]));
    expect(again.done).toBe(false);
    expect((await p.one(admin().query<{ f: string }>("select pdf_file_id as f from public.invoices where id = $1", [id]))).f).toBe(file);
    expect(await sqlState(office.query("select public.prepare_invoice_send($1)", [id]))).toBe("22023");
  });

  it("the server key can send an automatic one", async () => {
    const k = await c.executedContract();
    const id = await c.bill(k.office, k.contract, 1);
    const [row] = await c.asServer<{ view: { day: string } }>("select public.prepare_invoice_send($1) as view", [id]);
    const file = await c.storedPdf("invoice");
    await c.asServer("select public.finish_invoice_send($1, $2::date, $3, $4)", [id, row?.view.day, file, SHA]);
    expect((await invoice(id)).status).toBe("open");
  });

  it("a day other than today or yesterday, or a PDF that isn't an invoice's, is refused", async () => {
    const k = await c.executedContract();
    const id = await c.bill(k.office, k.contract, 1);
    const office = await as(k.office);
    const finish = async (day: string, file: string) => sqlState(office.query("select public.finish_invoice_send($1, $2::date, $3, $4)", [id, day, file, SHA]));
    expect(await finish("2026-01-01", await c.storedPdf("invoice"))).toBe("22023");
    expect(await finish("2999-01-01", await c.storedPdf("invoice"))).toBe("22023");
    expect(await finish(await today(), await c.storedPdf("contract"))).toBe("22023");
    expect((await invoice(id)).status).toBe("review");
  });

  it("the email is held while homeowner messages are off, then one goes to each signer", async () => {
    const k = await c.executedContract({ signers: 2 });
    const id = await c.bill(k.office, k.contract, 1);
    await c.sendInvoice(k.office, id);
    expect((await invoice(id)).email_held_at).not.toBeNull();
    const office = await as(k.office);
    expect(await sqlState(office.query("select public.send_invoice_email($1)", [id]))).toBe("22023");
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = true");
    await office.query("select public.send_invoice_email($1)", [id]);
    const queued = await admin().query<{ operation_key: string; recipient: string; payload: Record<string, unknown> }>(
      "select operation_key, recipient, payload from public.outbound_operations where template = 'invoice' and operation_key like $1", [`invoice:${id}:%`]);
    expect(queued.rows.map((r) => r.recipient).sort()).toEqual(k.homeowners.map((h) => h.email).sort());
    expect(JSON.stringify(queued.rows)).not.toMatch(/https?:/);
    expect(queued.rows[0]?.payload).toMatchObject({ invoice: id, name: "Cabinets installed", amountCents: 446667, companyName: "Test Renovations" });
    const row = await invoice(id);
    expect(row.email_held_at).toBeNull();
    expect(row.email_queued_at).not.toBeNull();
    expect(await sqlState(office.query("select public.send_invoice_email($1)", [id]))).toBe("22023"); // still on its way
  });

  it("a queued invoice email is withdrawn once the invoice is void or messages are off", async () => {
    const k = await c.executedContract();
    const id = await c.bill(k.office, k.contract, 1);
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = true");
    await c.sendInvoice(k.office, id);
    const { key } = await p.one(admin().query<{ key: string }>("select operation_key as key from public.outbound_operations where operation_key like $1", [`invoice:${id}:%`]));
    const due = async () => (await p.one(admin().query<{ due: boolean }>("select public.homeowner_message_still_due($1) as due", [key]))).due;
    expect(await due()).toBe(true);
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = false");
    expect(await due()).toBe(false);
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = true");
    await (await as(k.office)).query("select public.void_invoice($1, 'Wrong stage')", [id]);
    expect(await due()).toBe(false);
  });
});

describe("after sending", () => {
  it("amount, name, number, due date and PDF can't change, and a void invoice stays void", async () => {
    const k = await c.executedContract();
    const id = await c.bill(k.office, k.contract, 1);
    await c.sendInvoice(k.office, id);
    for (const change of ["amount_cents = 1", "name = 'Other'", "number = 5", "sort = 0", "due_on = '2030-01-01'", `pdf_sha256 = '${"d".repeat(64)}'`, "status = 'review'"]) {
      expect(await sqlState(admin().query(`update public.invoices set ${change} where id = $1`, [id])), change).toBe("42501");
    }
    await (await as(k.owner)).query("select public.void_invoice($1, '  Wrong stage  ')", [id]);
    expect(await invoice(id)).toMatchObject({ status: "void", void_reason: "Wrong stage" });
    expect(await sqlState(admin().query("update public.invoices set status = 'open' where id = $1", [id]))).toBe("42501");
    expect(await sqlState((await as(k.owner)).query("select public.void_invoice($1, 'Again')", [id]))).toBe("22023");
  });

  it("voiding needs a reason", async () => {
    const k = await c.executedContract();
    const id = await c.bill(k.office, k.contract, 1);
    for (const reason of ["", "   ", "x".repeat(501)]) expect(await sqlState((await as(k.office)).query("select public.void_invoice($1, $2)", [id, reason]))).toBe("22023");
  });

  it("the person who made it can go to null (a deleted login), never to someone else", async () => {
    const k = await c.executedContract();
    const id = await c.bill(k.office, k.contract, 1);
    expect(await sqlState(admin().query("update public.invoices set created_by = $2 where id = $1", [id, k.owner]))).toBe("42501");
    await admin().query("update public.invoices set created_by = null where id = $1", [id]);
    expect((await invoice(id)).created_by).toBeNull();
  });

  it("cancelling the contract voids unpaid invoices", async () => {
    const k = await c.executedContract();
    const sentId = await c.bill(k.office, k.contract, 0);
    await c.sendInvoice(k.office, sentId);
    await c.bill(k.office, k.contract, 1);
    await (await as(k.owner)).query("select public.cancel_contract($1, 'Dana Miller', 'Selling the house', null)", [k.contract]);
    const rows = await invoicesOf(k.contract);
    expect(rows.map((r) => [r.status, r.void_reason])).toEqual([["void", "Contract cancelled"], ["void", "Contract cancelled"]]);
  });

  it("an overdue invoice is reported once, the day after it was due", async () => {
    const k = await c.executedContract();
    const id = await c.bill(k.office, k.contract, 1);
    // Sent while the company's day was the earliest on Earth, then read where it is already the day after.
    await admin().query("update public.company_settings set timezone = 'Etc/GMT+12'");
    await c.sendInvoice(k.office, id);
    const told = async () => (await admin().query<{ recipient_id: string }>("select recipient_id from public.notifications where kind = 'invoice_overdue' and entity_id = $1", [id])).rows.map((r) => r.recipient_id);
    await c.asServer("select public.raise_overdue_invoices()");
    expect(await told()).toHaveLength(0);
    await admin().query("update public.company_settings set timezone = 'Pacific/Kiritimati'");
    await c.asServer("select public.raise_overdue_invoices()");
    await c.asServer("select public.raise_overdue_invoices()");
    const people = await told();
    expect(people).toEqual(expect.arrayContaining([k.owner, k.office]));
    expect(new Set(people).size).toBe(people.length);
  });
});

describe("who can do what", () => {
  it("office reads payment settings and can't save them; an owner can, within limits", async () => {
    const owner = await as(await fx.person("owner"));
    const office = await as(await fx.person("office"));
    expect(await sqlState(office.query("select public.save_payment_settings(true, 1000000)"))).toBe("42501");
    await owner.query("select public.save_payment_settings(true, 1000000)");
    expect((await office.query("select send_automatically, card_limit_cents from public.company_payment_settings")).rows).toEqual([{ send_automatically: true, card_limit_cents: "1000000" }]);
    for (const bad of [0, -5, 100000000]) expect(await sqlState(owner.query("select public.save_payment_settings(false, $1)", [bad]))).toBe("22023");
    await owner.query("select public.save_payment_settings(false)");
    expect((await office.query("select card_limit_cents from public.company_payment_settings")).rows).toEqual([{ card_limit_cents: null }]);
    expect(await sqlState(owner.query("update public.company_payment_settings set card_limit_cents = 5"))).toBe("42501");
  });

  it("crew lead, crew, sub and homeowner read nothing and call none", async () => {
    const k = await c.executedContract();
    const id = await c.bill(k.office, k.contract, 1);
    const calls: [string, unknown[]][] = [
      ["select public.bill_payment($1, 0::smallint)", [k.contract]],
      ["select public.prepare_invoice_send($1)", [id]],
      ["select public.finish_invoice_send($1, current_date, $1, 'x')", [id]],
      ["select public.send_invoice_email($1)", [id]],
      ["select public.void_invoice($1, 'No')", [id]],
      ["select public.save_payment_settings(true, 5)", []],
    ];
    const people = [...(await Promise.all((["crew_lead", "crew", "sub", "homeowner"] as const).map(async (r) => as(await fx.person(r))))), k.homeowners[0]?.client];
    for (const client of people) {
      if (client === undefined) throw new Error("no homeowner");
      expect((await client.query("select 1 from public.invoices")).rows).toHaveLength(0);
      expect((await client.query("select 1 from public.company_payment_settings")).rows).toHaveLength(0);
      for (const [sql, values] of calls) expect(await sqlState(client.query(sql, values)), sql).toBe("42501");
    }
  });

  it("the clock's functions belong to the server key, and nobody writes invoices directly", async () => {
    const k = await c.executedContract();
    const id = await c.bill(k.office, k.contract, 1);
    const owner = await as(k.owner);
    for (const sql of ["select public.raise_due_invoices()", "select public.raise_overdue_invoices()", "select public.invoices_awaiting_send()"]) expect(await sqlState(owner.query(sql)), sql).toBe("42501");
    expect(await sqlState(owner.query("select public.create_invoice($1, 0::smallint)", [k.contract]))).toBe("42501");
    expect(await sqlState(owner.query("update public.invoices set status = 'void' where id = $1", [id]))).toBe("42501");
    expect(await sqlState(owner.query("delete from public.invoices where id = $1", [id]))).toBe("42501");
    const { rows } = await admin().query<{ priv: string }>("select priv from unnest(array['insert', 'update', 'truncate']) as priv where has_table_privilege('service_role', 'public.invoices', priv)");
    expect(rows).toEqual([]);
  });
});

it("a contract goes only after its invoices, the order the test clean-up removes them in", async () => {
  const k = await c.executedContract();
  await c.sendInvoice(k.office, await c.bill(k.office, k.contract, 1));
  const ofContract = "document_kind = 'contract' and document_id in (select id from public.contract_revisions where contract_id = $1)";
  await admin().query(`delete from public.document_deliveries where ${ofContract}`, [k.contract]);
  await admin().query(`delete from public.signing_requests where ${ofContract}`, [k.contract]);
  // The clean-up goes round again on this code: the cron billed the contract in between.
  expect(await sqlState(admin().query("delete from public.contracts where id = $1", [k.contract]))).toBe("23503");
  await admin().query("delete from public.invoices where contract_id = $1", [k.contract]);
  expect((await admin().query("delete from public.contracts where id = $1", [k.contract])).rowCount).toBe(1);
});

it("the fixture's schedule adds up", () => {
  expect(SCHEDULE.reduce((sum, r) => sum + r.amount_cents, 0)).toBe(1340000);
});
