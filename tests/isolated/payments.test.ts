// 0050 on a throwaway Postgres: the payment ledger. One live online payment per invoice, a balance that stays right
// through repeats, delays, returns and take-backs, and what each person may read (plan
// docs/superpowers/plans/2026-12-28-phase-5a-payments.md Task 4; spec §7, §8).
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { moneyPage, shapeMoneyList } from "~/lib/money-list";
import { paymentLine, shapePaymentsCard } from "~/lib/payments";
import { homeownerSchedule, invoiceFace, shapeHomeownerInvoice, shapeMyPayments } from "~/lib/homeowner-payments";
import { contractSteps, type ExecutedContract, type Homeowner, type ScheduleItem } from "./support/contracts";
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

type Start = { ok: boolean; reason?: string; payment?: string; amount_cents?: number; session_url?: string | null; close?: string };
type Totals = { received: number; reversed: number; refunded: number; processing: number; balance: number; overpaid: number };
type Status = "started" | "processing" | "succeeded" | "failed" | "expired";
const AMOUNT = 446667;

const money = async (invoice: string): Promise<Totals> => {
  const r = await p.one(admin().query<Record<string, string>>("select * from public.invoice_totals($1)", [invoice]));
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace("_cents", ""), Number(v)])) as Totals;
};
const start = async (who: Homeowner, invoice: string, method = "bank"): Promise<Start> =>
  (await p.one(who.client.query<{ r: Start }>("select public.start_payment($1, $2) as r", [invoice, method]))).r;
const record = async (payment: string | undefined, status: Status, o: { check?: boolean; intent?: string; charge?: string; fee?: number } = {}): Promise<boolean> =>
  (await c.asServer<{ r: boolean }>("select public.record_payment_state($1, $2, $3, $4, $5, $6) as r", [payment, status, o.check ?? false, o.intent ?? null, o.charge ?? null, o.fee ?? null]))[0]?.r ?? false;
const attach = (payment: string | undefined, session: string, when = "1 hour") =>
  c.asServer("select public.attach_checkout_session($1, $2, $3, now() + $4::interval)", [payment, session, `https://checkout.example.test/${session}`, when]);
const today = async () => (await p.one(admin().query<{ d: string }>("select public.company_today()::text as d"))).d;
async function offline(actor: string, invoice: string, cents: number, o: { method?: string; day?: string; reference?: string | null; file?: string | null } = {}): Promise<string> {
  const client = await as(actor);
  const r = await client.query<{ id: string }>("select public.record_offline_payment($1, $2, $3, $4::date, $5, $6) as id", [
    invoice, o.method ?? "check", cents, o.day ?? (await today()), o.reference === undefined ? `check ${randomUUID().slice(0, 6)}` : o.reference, o.file ?? null,
  ]);
  return r.rows[0]?.id ?? "";
}
const takeBack = async (actor: string, payment: string, reason = "Typed on the wrong job") => (await as(actor)).query("select public.take_back_payment($1, $2)", [payment, reason]);
const cancel = async (k: ExecutedContract) => (await as(k.owner)).query("select public.cancel_contract($1, 'Dana', 'Selling the house')", [k.contract]);
const statusOf = async (invoice: string) => (await p.one(admin().query<{ status: string }>("select status from public.invoices where id = $1", [invoice]))).status;
const told = async (kind: string, invoice: string) =>
  (await admin().query<{ recipient_id: string; link_path: string }>("select recipient_id, link_path from public.notifications where kind = $1 and entity_id = $2", [kind, invoice])).rows;
const emails = async (payment: string | undefined, template: string) =>
  (await admin().query<{ recipient: string; operation_key: string; payload: Record<string, unknown> }>("select recipient, operation_key, payload from public.outbound_operations where template = $1 and operation_key like $2", [template, `${template}:${payment ?? "none"}:%`])).rows;

/** An executed contract with its second payment (4,466.67) sent. */
async function sentInvoice(o: { signers?: number; schedule?: ScheduleItem[] } = {}): Promise<{ k: ExecutedContract; invoice: string; dana: Homeowner }> {
  const k = await c.executedContract(o);
  const invoice = await c.bill(k.office, k.contract, 1);
  await c.sendInvoice(k.office, invoice);
  const dana = k.homeowners[0];
  if (dana === undefined) throw new Error("no homeowner");
  return { k, invoice, dana };
}
const setting = (limit: number | null) => admin().query("update public.company_payment_settings set card_limit_cents = $1", [limit]);
const messages = (on: boolean) => admin().query("update public.company_lead_settings set homeowner_messages_enabled = $1", [on]);

/** Every key at any depth. */
function keys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keys);
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([k, v]) => [k, ...keys(v)]);
}

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await c.company();
});
afterAll(async () => {
  await started?.stop();
});
beforeEach(async () => {
  await messages(false);
  await setting(null);
});

describe("starting an online payment", () => {
  it("two starts at once share one payment", async () => {
    const { k, invoice } = await sentInvoice({ signers: 2 });
    const [a, b] = await Promise.all(k.homeowners.map((h) => start(h, invoice)));
    expect(a?.ok).toBe(true);
    expect(a?.payment).toBe(b?.payment);
    expect(a?.amount_cents).toBe(AMOUNT);
    expect((await admin().query("select 1 from public.payments where invoice_id = $1", [invoice])).rows).toHaveLength(1);
  });

  it("tapping Pay again gives the open page back, for either homeowner", async () => {
    const { k, invoice, dana } = await sentInvoice({ signers: 2 });
    const first = await start(dana, invoice);
    await attach(first.payment, "cs_again");
    const sam = k.homeowners[1];
    if (sam === undefined) throw new Error("no second homeowner");
    expect(await start(sam, invoice)).toMatchObject({ ok: true, payment: first.payment, session_url: "https://checkout.example.test/cs_again" });
  });

  it("a different method asks for the first page to be closed", async () => {
    await setting(1000000);
    const { invoice, dana } = await sentInvoice();
    const bank = await start(dana, invoice);
    expect(await start(dana, invoice, "card")).toMatchObject({ ok: false, close: bank.payment });
    await record(bank.payment, "expired");
    const card = await start(dana, invoice, "card");
    expect(card.ok).toBe(true);
    expect(card.payment).not.toBe(bank.payment);
  });

  it("a page past its hour, or for an old amount, is closed before a new one opens", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const paid = await offline(k.office, invoice, 100000);
    const first = await start(dana, invoice);
    expect(first.amount_cents).toBe(AMOUNT - 100000);
    await takeBack(k.office, paid);
    expect(await start(dana, invoice)).toMatchObject({ ok: false, close: first.payment });
    await record(first.payment, "expired");
    const second = await start(dana, invoice);
    await attach(second.payment, "cs_old", "-1 minute");
    expect(await start(dana, invoice)).toMatchObject({ ok: false, close: second.payment });
  });

  it("the card limit is exact, and no limit takes no cards", async () => {
    const schedule: ScheduleItem[] = [
      { name: "Deposit", amount_cents: 1000000, due_kind: "on_signing", due_on: null, stage: null },
      { name: "Rest", amount_cents: 340000, due_kind: "at_stage", due_on: null, stage: "Done" },
    ];
    const k = await c.executedContract({ schedule });
    const invoice = await c.bill(k.office, k.contract, 0);
    await c.sendInvoice(k.office, invoice);
    const dana = k.homeowners[0];
    if (dana === undefined) throw new Error("no homeowner");
    expect((await start(dana, invoice, "card")).reason).toBe("cards_off");
    await setting(999999);
    expect((await start(dana, invoice, "card")).reason).toBe("card_limit");
    await setting(1000000);
    expect((await start(dana, invoice, "card")).ok).toBe(true);
  });

  it("the eleventh start in ten minutes is refused", async () => {
    const { invoice, dana } = await sentInvoice();
    for (let i = 0; i < 10; i += 1) {
      const s = await start(dana, invoice);
      expect(s.ok, String(i)).toBe(true);
      await record(s.payment, "expired");
    }
    expect((await start(dana, invoice)).reason).toBe("too_many");
    await admin().query("alter table public.payments disable trigger user");
    await admin().query("update public.payments set created_at = created_at - interval '11 minutes' where invoice_id = $1", [invoice]);
    await admin().query("alter table public.payments enable trigger user");
    expect((await start(dana, invoice)).ok).toBe(true);
  });

  it("refuses an invoice that is paid, on its way, void, or on a cancelled contract", async () => {
    const { invoice, dana } = await sentInvoice();
    const s = await start(dana, invoice);
    await record(s.payment, "processing");
    expect((await start(dana, invoice)).reason).toBe("processing");
    await record(s.payment, "succeeded");
    expect((await start(dana, invoice)).reason).toBe("paid");
    const v = await sentInvoice();
    await (await as(v.k.office)).query("select public.void_invoice($1, 'Wrong')", [v.invoice]);
    expect((await start(v.dana, v.invoice)).reason).toBe("not_billable");
    const x = await sentInvoice();
    await cancel(x.k);
    expect((await start(x.dana, x.invoice)).reason).toBe("not_billable");
  });

  it("an amount Stripe can't take is left to a check", async () => {
    const { k, invoice, dana } = await sentInvoice();
    await offline(k.office, invoice, AMOUNT - 49);
    expect((await start(dana, invoice)).reason).toBe("not_online");
  });

  it("someone who didn't sign can't read or pay, whether or not the invoice exists", async () => {
    const { k, invoice } = await sentInvoice();
    const other = (await sentInvoice()).dana;
    for (const client of [other.client, await as(k.office), await as(await fx.person("crew"))]) {
      for (const id of [invoice, randomUUID()]) {
        expect(await sqlState(client.query("select public.start_payment($1, 'bank')", [id]))).toBe("42501");
        expect(await sqlState(client.query("select public.invoice_for_homeowner($1)", [id]))).toBe("42501");
      }
    }
    const member = await fx.person("homeowner");
    await fx.member(k.job, member);
    expect(await sqlState((await as(member)).query("select public.invoice_for_homeowner($1)", [invoice]))).toBe("42501");
    expect((await p.one((await as(member)).query<{ r: unknown[] }>("select public.my_payments() as r"))).r).toEqual([]);
  });
});

describe("what Stripe says", () => {
  it("processing after succeeded changes nothing, and a repeat answers false", async () => {
    const { invoice, dana } = await sentInvoice();
    const s = await start(dana, invoice);
    expect(await record(s.payment, "succeeded", { intent: "pi_1", charge: "ch_1" })).toBe(true);
    expect(await record(s.payment, "succeeded", { intent: "pi_1", charge: "ch_1" })).toBe(false);
    expect(await record(s.payment, "processing")).toBe(false);
    expect(await money(invoice)).toMatchObject({ received: AMOUNT, processing: 0, balance: 0, overpaid: 0 });
    // The fee can come later; what is already known isn't replaced.
    await record(s.payment, "succeeded", { charge: "ch_other", fee: 500 });
    const row = await p.one(admin().query<{ fee_cents: string; stripe_charge_id: string; received_on: string }>("select fee_cents, stripe_charge_id, received_on::text from public.payments where id = $1", [s.payment]));
    expect(row).toEqual({ fee_cents: "500", stripe_charge_id: "ch_1", received_on: await today() });
  });

  it("every order of started, processing, succeeded and failed ends in the same balance", async () => {
    const orders = (list: Status[]): Status[][] => (list.length < 2 ? [list] : list.flatMap((x, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest])));
    const { invoice, dana } = await sentInvoice();
    const s = await start(dana, invoice);
    for (const order of orders(["started", "processing", "succeeded", "failed"])) {
      await admin().query("alter table public.payments disable trigger user");
      await admin().query("update public.payments set status = 'started', received_on = null, succeeded_at = null where id = $1", [s.payment]);
      await admin().query("alter table public.payments enable trigger user");
      for (const status of order) await record(s.payment, status);
      expect(await money(invoice), order.join()).toMatchObject({ received: AMOUNT, processing: 0, balance: 0 });
    }
  });

  it("a stale processing never reopens a failed payment, and Pay comes back", async () => {
    const { invoice, dana } = await sentInvoice();
    const s = await start(dana, invoice);
    await record(s.payment, "processing", { check: true });
    await record(s.payment, "failed");
    expect(await record(s.payment, "processing")).toBe(false);
    expect(await money(invoice)).toMatchObject({ processing: 0, balance: AMOUNT });
    const again = await start(dana, invoice);
    expect(again.ok).toBe(true);
    expect(again.payment).not.toBe(s.payment);
  });

  it("a second success is kept and shows overpaid, and owners are told", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const first = await start(dana, invoice);
    await record(first.payment, "expired");
    const second = await start(dana, invoice);
    await record(second.payment, "succeeded");
    await record(first.payment, "succeeded");
    expect(await money(invoice)).toMatchObject({ received: 2 * AMOUNT, balance: 0, overpaid: AMOUNT });
    const who = (await told("payment_overpaid", invoice)).map((r) => r.recipient_id);
    expect(who).toContain(k.owner);
    expect(who).not.toContain(k.office);
  });

  it("an unknown payment is ignored", async () => {
    expect(await record(randomUUID(), "succeeded")).toBe(false);
  });

  it("keeps the page's address from everyone but the server, and one page per payment", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const s = await start(dana, invoice);
    await attach(s.payment, "cs_one");
    await attach(s.payment, "cs_one");
    expect(await sqlState(attach(s.payment, "cs_two"))).toBe("22023");
    expect(await sqlState((await as(k.owner)).query("select stripe_session_url from public.payments"))).toBe("42501");
    expect((await (await as(k.owner)).query("select id, status, amount_cents from public.payments where id = $1", [s.payment])).rows).toHaveLength(1);
  });

  it("the cron is asked only about payments past their time, at most as many as it asks for", async () => {
    await admin().query("alter table public.payments disable trigger user");
    await admin().query("update public.payments set checked_at = now(), created_at = now(), session_expires_at = case when stripe_session_id is not null then now() + interval '1 day' end");
    await admin().query("alter table public.payments enable trigger user");
    const due = async (n = 20) => (await c.asServer<{ id: string }>("select public.payments_to_check($1) as id", [n])).map((r) => r.id);
    const [a, b] = [await sentInvoice(), await sentInvoice()];
    const page = await start(a.dana, a.invoice);
    await attach(page.payment, "cs_due");
    const clearing = await start(b.dana, b.invoice);
    await record(clearing.payment, "processing");
    expect(await due()).toEqual([]);
    await admin().query("alter table public.payments disable trigger user");
    await admin().query("update public.payments set session_expires_at = now() - interval '1 minute' where id = $1", [page.payment]);
    await admin().query("update public.payments set checked_at = now() - interval '7 hours' where id = $1", [clearing.payment]);
    await admin().query("alter table public.payments enable trigger user");
    const before = (await p.one(admin().query<{ n: string }>("select count(*) as n from public.audit_log where table_name = 'payments'"))).n;
    expect(await due(1)).toEqual([clearing.payment]);
    expect(await due()).toEqual([page.payment]);
    // Asking isn't history: it writes nothing to the audit log.
    expect((await p.one(admin().query<{ n: string }>("select count(*) as n from public.audit_log where table_name = 'payments'"))).n).toBe(before);
  });

  it("a message is worked on until it is finished", async () => {
    const id = `evt_${randomUUID()}`;
    const begin = async () => (await c.asServer<{ r: boolean }>("select public.begin_stripe_event($1, 'checkout.session.completed') as r", [id]))[0]?.r;
    expect(await begin()).toBe(true);
    await c.asServer("select public.finish_stripe_event($1, 'no answer')", [id]);
    expect(await begin()).toBe(true);
    await c.asServer("select public.finish_stripe_event($1)", [id]);
    expect(await begin()).toBe(false);
  });
});

describe("checks and cash", () => {
  it("part-payments by check add up and the last one closes the invoice", async () => {
    const { k, invoice, dana } = await sentInvoice();
    await offline(k.office, invoice, 200000);
    expect(await money(invoice)).toMatchObject({ received: 200000, balance: AMOUNT - 200000 });
    await offline(k.owner, invoice, AMOUNT - 200000, { method: "cash", reference: null });
    expect(await money(invoice)).toMatchObject({ balance: 0, overpaid: 0 });
    expect((await start(dana, invoice)).reason).toBe("paid");
  });

  it("a check is refused while a payment is started or processing", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const s = await start(dana, invoice);
    expect(await sqlState(offline(k.office, invoice, 100))).toBe("22023");
    await record(s.payment, "processing");
    expect(await sqlState(offline(k.office, invoice, 100))).toBe("22023");
    await record(s.payment, "failed");
    expect(await sqlState(offline(k.office, invoice, 100))).toBeNull();
  });

  it("a check over the balance is refused, two at once included", async () => {
    const { k, invoice } = await sentInvoice();
    expect(await sqlState(offline(k.office, invoice, AMOUNT + 1))).toBe("22023");
    const [a, b] = [await fx.as(k.office), await fx.as(k.owner)];
    const day = await today();
    const both = await Promise.all([a, b].map((x, i) => sqlState(x.query("select public.record_offline_payment($1, 'check', $2, $3::date, $4)", [invoice, AMOUNT, day, `10${String(i)}`]))));
    expect(both.sort()).toEqual(["22023", null]);
    expect(await money(invoice)).toMatchObject({ received: AMOUNT, overpaid: 0 });
  });

  it("needs an amount, a day that has come, a check's number, and never the same check twice", async () => {
    const { k, invoice } = await sentInvoice();
    const { tomorrow } = await p.one(admin().query<{ tomorrow: string }>("select (public.company_today() + 1)::text as tomorrow"));
    const bad: Parameters<typeof offline>[3][] = [{ day: tomorrow }, { reference: "  " }, { reference: null }, { method: "card" }, { reference: "x".repeat(101) }];
    for (const o of bad) expect(await sqlState(offline(k.office, invoice, 100, o)), JSON.stringify(o)).toBe("22023");
    for (const cents of [0, -5]) expect(await sqlState(offline(k.office, invoice, cents))).toBe("22023");
    const first = await offline(k.office, invoice, 100, { reference: "1042" });
    expect(await sqlState(offline(k.office, invoice, 100, { reference: " 1042 " }))).toBe("22023");
    await takeBack(k.office, first);
    expect(await sqlState(offline(k.office, invoice, 100, { reference: "1042" }))).toBeNull();
  });

  it("takes a photo only from this job's office files", async () => {
    const { k, invoice } = await sentInvoice();
    const file = async (audience: string, job: string | null) => {
      const id = randomUUID();
      await admin().query("insert into public.files (id, bucket, path, audience, status, mime_type, byte_size, sha256, job_id) values ($1, 'private-files', $2, $3, 'ready', 'image/jpeg', 10, $4, $5)", [id, `${id}/a`, audience, "a".repeat(64), job]);
      return id;
    };
    const elsewhere = (await sentInvoice()).k.job;
    for (const id of [await file("job_team", k.job), await file("office", elsewhere), randomUUID()]) expect(await sqlState(offline(k.office, invoice, 100, { file: id }))).toBe("22023");
    expect(await sqlState(offline(k.office, invoice, 100, { file: await file("office", k.job) }))).toBeNull();
  });

  it("taking back a check reopens the balance, keeps the entry and tells the owners", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const id = await offline(k.office, invoice, AMOUNT);
    expect(await sqlState(takeBack(k.office, id, "  "))).toBe("22023");
    await takeBack(k.office, id);
    expect(await money(invoice)).toMatchObject({ received: AMOUNT, reversed: AMOUNT, balance: AMOUNT, overpaid: 0 });
    expect(await sqlState(takeBack(k.office, id))).toBe("22023");
    expect((await told("payment_taken_back", invoice)).map((r) => r.recipient_id)).toContain(k.owner);
    const online = await start(dana, invoice);
    await record(online.payment, "succeeded");
    expect(await sqlState(takeBack(k.owner, online.payment ?? ""))).toBe("22023");
  });

  it("only owner and office record or take back", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const id = await offline(k.office, invoice, 100);
    for (const client of [dana.client, await as(await fx.person("crew_lead"))]) {
      expect(await sqlState(client.query("select public.record_offline_payment($1, 'cash', 100, public.company_today())", [invoice]))).toBe("42501");
      expect(await sqlState(client.query("select public.take_back_payment($1, 'x')", [id]))).toBe("42501");
    }
  });
});

describe("void, cancel and overdue", () => {
  it("an invoice with money on it can't be voided until it is taken back", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const office = await as(k.office);
    const tryVoid = () => sqlState(office.query("select public.void_invoice($1, 'Wrong')", [invoice]));
    const id = await offline(k.office, invoice, 100);
    expect(await tryVoid()).toBe("22023");
    await takeBack(k.office, id);
    const s = await start(dana, invoice);
    expect(await tryVoid()).toBe("22023");
    await record(s.payment, "processing");
    expect(await tryVoid()).toBe("22023");
    await record(s.payment, "failed");
    expect(await tryVoid()).toBeNull();
  });

  it("cancelling voids unpaid invoices, keeps paid ones and one on its way", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const paid = await c.bill(k.office, k.contract, 0);
    await c.sendInvoice(k.office, paid);
    await offline(k.office, paid, AMOUNT);
    const review = await c.bill(k.office, k.contract, 2);
    const s = await start(dana, invoice);
    await record(s.payment, "processing");
    await cancel(k);
    expect([await statusOf(paid), await statusOf(invoice), await statusOf(review)]).toEqual(["open", "open", "void"]);
    // Still on its way: the whole amount stays on the invoice until the transfer lands or fails.
    expect(await money(invoice)).toMatchObject({ processing: AMOUNT, balance: AMOUNT });
    await record(s.payment, "succeeded");
    expect(await money(invoice)).toMatchObject({ received: AMOUNT, balance: 0 });
  });

  it("an invoice part paid before its contract was cancelled owes nothing more, for everyone", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const check = await offline(k.office, invoice, 100000, { reference: "1042" });
    await cancel(k);
    expect(await money(invoice)).toEqual({ received: 100000, reversed: 0, refunded: 0, processing: 0, balance: 0, overpaid: 0 });
    const office = await as(k.office);
    const read = async () => {
      const card = shapePaymentsCard((await p.one(office.query<{ r: unknown }>("select public.payments_card($1) as r", [k.job]))).r);
      const row = card.rows[1];
      if (row === undefined) throw new Error("no row");
      const list = moneyPage(shapeMoneyList((await p.one(office.query<{ r: unknown }>("select public.money_list() as r"))).r), null, 1).rows.find((r) => r.id === invoice);
      const page = shapeHomeownerInvoice((await p.one(dana.client.query<{ r: unknown }>("select public.invoice_for_homeowner($1) as r", [invoice]))).r);
      return { card, row, line: paymentLine(row, card.today, card.cancelled), list, page, face: invoiceFace(page, { back: false }) };
    };
    const part = await read();
    expect(part.card).toMatchObject({ paidCents: 100000, stillToPayCents: 0 });
    expect(part.row).toMatchObject({ state: "part_paid", invoice: { balanceCents: 0 } });
    expect(part.line).toContain("part paid before the contract was cancelled");
    expect(part.list).toMatchObject({ balanceCents: 0, tag: { label: "Part paid" } });
    expect(part.page).toMatchObject({ paidCents: 100000, balanceCents: 0, payable: false, contract: { paidCents: 100000 } });
    expect(part.face).toMatchObject({ kind: "closed", pay: false });
    // Never reported as overdue, and no email asks for the rest.
    await admin().query("alter table public.invoices disable trigger refuse_invoice_change");
    await admin().query("update public.invoices set due_on = due_on - 5 where id = $1", [invoice]);
    await admin().query("alter table public.invoices enable trigger refuse_invoice_change");
    await c.asServer("select public.raise_overdue_invoices()");
    expect((await p.one(admin().query<{ at: string | null }>("select overdue_noticed_at as at from public.invoices where id = $1", [invoice]))).at).toBeNull();
    expect((await read()).row.state).toBe("part_paid");
    expect(await sqlState(office.query("select public.send_invoice_email($1)", [invoice]))).toBe("22023");
    // Given back whole: refunded, though it was never paid in full.
    await (await as(k.owner)).query("select public.start_refund($1, 100000, 'Contract cancelled', 'Check 12')", [check]);
    const back = await read();
    expect(back.row.state).toBe("refunded");
    expect(back.face.kind).toBe("refunded");
    expect(back.list?.tag.label).toBe("Refunded");
  });

  it("a transfer that fails after the contract was cancelled leaves nothing due", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const s = await start(dana, invoice);
    await record(s.payment, "processing");
    await cancel(k);
    await record(s.payment, "failed");
    expect(await statusOf(invoice)).toBe("void");
    expect((await money(invoice)).balance).toBe(0);
  });

  it("money that lands on a void invoice is all owed back", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const s = await start(dana, invoice);
    await cancel(k);
    expect(await statusOf(invoice)).toBe("void");
    await record(s.payment, "succeeded");
    expect(await money(invoice)).toMatchObject({ received: AMOUNT, balance: 0, overpaid: AMOUNT });
    expect(await told("payment_overpaid", invoice)).not.toHaveLength(0);
  });

  it("a paid invoice, or one on its way, is never called overdue", async () => {
    const late = async (o: { pay?: boolean; clearing?: boolean }) => {
      const { k, invoice, dana } = await sentInvoice();
      if (o.pay === true) await offline(k.office, invoice, AMOUNT);
      if (o.clearing === true) await record((await start(dana, invoice)).payment, "processing");
      await admin().query("alter table public.invoices disable trigger user");
      await admin().query("update public.invoices set due_on = due_on - 3 where id = $1", [invoice]);
      await admin().query("alter table public.invoices enable trigger user");
      return invoice;
    };
    const [owed, paid, clearing] = [await late({}), await late({ pay: true }), await late({ clearing: true })];
    await c.asServer("select public.raise_overdue_invoices()");
    expect(await told("invoice_overdue", owed)).not.toHaveLength(0);
    for (const id of [paid, clearing]) expect(await told("invoice_overdue", id)).toHaveLength(0);
  });
});

describe("who is told", () => {
  it("a payment tells the office and every homeowner who signed, with a receipt only while homeowner emails are on", async () => {
    const quiet = await sentInvoice();
    const q = await start(quiet.dana, quiet.invoice);
    await record(q.payment, "succeeded");
    expect(await emails(q.payment, "payment_received")).toHaveLength(0);
    expect(await told("payment_confirmed", quiet.invoice)).toHaveLength(1);

    await messages(true);
    const { k, invoice, dana } = await sentInvoice({ signers: 2 });
    const s = await start(dana, invoice);
    await record(s.payment, "succeeded", { fee: 500, intent: "pi_x" });
    await record(s.payment, "succeeded", { fee: 500, intent: "pi_x" });
    const receipts = await emails(s.payment, "payment_received");
    expect(receipts.map((r) => r.recipient).sort()).toEqual(k.homeowners.map((h) => h.email).sort());
    expect(receipts[0]?.payload).toMatchObject({ invoice, number: expect.any(Number) as number, amountCents: AMOUNT, balanceCents: 0, method: "bank" });
    // Field names, and values no random id can hold.
    expect(keys(receipts.map((r) => r.payload)).filter((x) => /fee|stripe|session|intent|charge/i.test(x))).toEqual([]);
    expect(JSON.stringify(receipts)).not.toMatch(/pi_x|https?:/);
    const staff = (await told("payment_received", invoice)).map((r) => r.recipient_id);
    expect(staff).toEqual(expect.arrayContaining([k.owner, k.office]));
    expect((await told("payment_confirmed", invoice)).map((r) => r.link_path)).toEqual([`/portal/invoices/${invoice}`, `/portal/invoices/${invoice}`]);
  });

  it("a receipt is withdrawn when the payment was taken back, and a failure when it was paid after all", async () => {
    await messages(true);
    const due = async (key: string | undefined) => (await p.one(admin().query<{ due: boolean }>("select public.homeowner_message_still_due($1) as due", [key]))).due;
    const { k, invoice, dana } = await sentInvoice();
    const check = await offline(k.office, invoice, 100);
    const receipt = (await emails(check, "payment_received"))[0]?.operation_key;
    expect(await due(receipt)).toBe(true);
    await takeBack(k.office, check);
    expect(await due(receipt)).toBe(false);

    const s = await start(dana, invoice);
    await record(s.payment, "processing");
    await record(s.payment, "failed");
    const failure = (await emails(s.payment, "payment_failed"))[0]?.operation_key;
    expect(await due(failure)).toBe(true);
    expect(await told("payment_failed", invoice)).not.toHaveLength(0);
    await offline(k.office, invoice, AMOUNT);
    expect(await due(failure)).toBe(false);
    // The invoice's own email has nothing left to ask for either.
    expect(await due(`invoice:${invoice}:1:${dana.id}`)).toBe(false);
    expect(await sqlState((await as(k.office)).query("select public.send_invoice_email($1)", [invoice]))).toBe("22023");
  });

  it("a page that simply ran out tells nobody", async () => {
    await messages(true);
    const { invoice, dana } = await sentInvoice();
    const s = await start(dana, invoice);
    await record(s.payment, "expired");
    expect(await emails(s.payment, "payment_failed")).toHaveLength(0);
    expect(await told("payment_failed", invoice)).toHaveLength(0);
  });
});

describe("what each person reads", () => {
  type View = { state: string; balance_cents: number; payable: boolean; card: { offered: boolean; limit_cents: number | null }; payments: Record<string, unknown>[]; contract: { total_cents: number; paid_cents: number } };
  const view = async (who: Homeowner, invoice: string) => (await p.one(who.client.query<{ r: View }>("select public.invoice_for_homeowner($1) as r", [invoice]))).r;

  it("a homeowner's JSON has no fee, Stripe id, reason or email at any depth", async () => {
    await setting(1000000);
    const { k, invoice, dana } = await sentInvoice({ signers: 2 });
    const check = await offline(k.office, invoice, 100);
    await takeBack(k.office, check, "Secret reason");
    const s = await start(dana, invoice, "card");
    await attach(s.payment, "cs_secret");
    await record(s.payment, "succeeded", { fee: 777, intent: "pi_secret", charge: "ch_secret" });
    const mine = (await p.one(dana.client.query<{ r: unknown }>("select public.my_payments() as r"))).r;
    for (const json of [await view(dana, invoice), mine]) {
      expect(keys(json).filter((x) => /fee|stripe|session|intent|charge|reason|email|recorded|file/i.test(x) && x !== "pdf_file_id")).toEqual([]);
      expect(JSON.stringify(json)).not.toMatch(/_secret|Secret reason|@/);
    }
  });

  it("the invoice page follows the money", async () => {
    await setting(1000000);
    const { invoice, dana } = await sentInvoice();
    expect(await view(dana, invoice)).toMatchObject({ state: "sent", balance_cents: AMOUNT, payable: true, card: { offered: true, limit_cents: 1000000 }, payments: [] });
    const s = await start(dana, invoice);
    await record(s.payment, "processing", { check: true });
    const waiting = await view(dana, invoice);
    expect(waiting).toMatchObject({ state: "processing", payable: false });
    expect(waiting.payments).toMatchObject([{ status: "processing", bank_check_needed: true, mine: true, amount_cents: AMOUNT }]);
    await record(s.payment, "succeeded");
    expect(await view(dana, invoice)).toMatchObject({ state: "paid", balance_cents: 0, payable: false, contract: { total_cents: 1340000, paid_cents: AMOUNT } });
  });

  it("the homeowner's screens read exactly what Postgres answers, at every step", async () => {
    await setting(1000000);
    const { invoice, dana } = await sentInvoice();
    const look = async (back = false) => {
      const page = shapeHomeownerInvoice(await view(dana, invoice));
      const [mine] = shapeMyPayments((await p.one(dana.client.query<{ r: unknown }>("select public.my_payments() as r"))).r);
      if (mine === undefined) throw new Error("no schedule");
      const row = homeownerSchedule(mine, true).rows[1];
      // The schedule works out for itself what the invoice's own page is told.
      expect(mine.rows[1]?.invoice?.payable).toBe(page.payable);
      return [invoiceFace(page, { back }).kind, row?.tag.label];
    };
    expect(await look()).toEqual(["due", "Pay now"]);
    const first = await start(dana, invoice);
    expect(await look(true)).toEqual(["confirming", "Pay now"]);
    await record(first.payment, "failed");
    expect(await look()).toEqual(["failed", "Not paid"]);
    const second = await start(dana, invoice);
    await record(second.payment, "processing");
    expect(await look()).toEqual(["processing", "Processing"]);
    await record(second.payment, "succeeded");
    expect(await look()).toEqual(["paid", "Paid"]);
    const other = await sentInvoice();
    await (await as(other.k.office)).query("select public.void_invoice($1, 'Too early')", [other.invoice]);
    expect(invoiceFace(shapeHomeownerInvoice(await view(other.dana, other.invoice)), { back: false }).kind).toBe("void");
    const third = await sentInvoice();
    const check = await offline(third.k.office, third.invoice, 100000);
    expect(invoiceFace(shapeHomeownerInvoice(await view(third.dana, third.invoice)), { back: false }).kind).toBe("part_paid");
    await takeBack(third.k.office, check);
    expect(invoiceFace(shapeHomeownerInvoice(await view(third.dana, third.invoice)), { back: false }).kind).toBe("returned");
  });

  it("an invoice still in review is not found, and shows as coming up", async () => {
    const k = await c.executedContract();
    const invoice = await c.bill(k.office, k.contract, 1);
    const dana = k.homeowners[0];
    if (dana === undefined) throw new Error("no homeowner");
    expect(await sqlState(dana.client.query("select public.invoice_for_homeowner($1)", [invoice]))).toBe("42501");
    const mine = (await p.one(dana.client.query<{ r: { job_id: string; payments: { name: string; invoice: unknown }[] }[] }>("select public.my_payments($1) as r", [k.job]))).r;
    expect(mine).toHaveLength(1);
    expect(mine[0]?.payments.map((x) => [x.name, x.invoice])).toEqual([["Deposit", null], ["Cabinets installed", null], ["Completion", null]]);
  });

  it("owner and office read one card and one list with the same balances", async () => {
    const { k, invoice } = await sentInvoice();
    await offline(k.office, invoice, 200000, { reference: "1042" });
    const office = await as(k.office);
    type Row = { id: string; state: string; balance_cents: number; job_id: string };
    const card = (await p.one(office.query<{ r: { paid_cents: number; still_to_pay_cents: number; rows: { name: string; invoice: (Row & { payments: Record<string, unknown>[] }) | null }[] } }>("select public.payments_card($1) as r", [k.job]))).r;
    expect(card).toMatchObject({ paid_cents: 200000, still_to_pay_cents: 1340000 - 200000 });
    expect(card.rows.map((r) => r.invoice?.state ?? null)).toEqual([null, "part_paid", null]);
    expect(card.rows[1]?.invoice?.payments).toMatchObject([{ method: "check", reference: "1042", amount_cents: 200000, refundable_cents: 200000 }]);
    const list = (await p.one(office.query<{ r: { invoices: Row[] } }>("select public.money_list() as r"))).r;
    expect(list.invoices.find((i) => i.id === invoice)).toMatchObject({ state: "part_paid", balance_cents: AMOUNT - 200000, job_id: k.job });
    const shaped = shapeMoneyList((await p.one(office.query<{ r: unknown }>("select public.money_list() as r"))).r);
    const page = moneyPage(shaped, "open", 1);
    expect(page.rows.find((r) => r.id === invoice)).toMatchObject({ balanceCents: AMOUNT - 200000, tag: { label: "Part paid" }, jobId: k.job });
    // What the page adds up is what Postgres says of every invoice.
    const owed = await p.one(admin().query<{ n: string }>(`select coalesce(sum(t.balance_cents), 0) as n from public.invoices i cross join lateral public.invoice_totals(i.id) t
      where i.status = 'open' and t.processing_cents = 0`));
    expect(page.owed.cents).toBe(Number(owed.n));
    expect((await p.one(office.query<{ r: unknown }>("select public.payments_card($1) as r", [await fx.job()]))).r).toBeNull();
    const crew = await as(await fx.person("crew"));
    for (const sql of ["select public.money_list()", `select public.payments_card('${k.job}')`]) expect(await sqlState(crew.query(sql))).toBe("42501");
  });

  it("the card's invoice states agree with the balance through a refund", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const s = await start(dana, invoice);
    await record(s.payment, "succeeded");
    await admin().query("insert into public.refunds (payment_id, amount_cents, reason, status) values ($1, 50000, 'Goodwill', 'succeeded')", [s.payment]);
    // One that failed gave the money back to the company: it doesn't count.
    await admin().query("insert into public.refunds (payment_id, amount_cents, reason, status) values ($1, 70000, 'Bank closed', 'failed')", [s.payment]);
    // A refund never makes the amount due again.
    expect(await money(invoice)).toMatchObject({ refunded: 50000, balance: 0, overpaid: 0 });
    const card = (await p.one((await as(k.office)).query<{ r: { rows: { invoice: { state: string } | null }[] } }>("select public.payments_card($1) as r", [k.job]))).r;
    expect(card.rows[1]?.invoice?.state).toBe("refunded");
  });
});

describe("nothing is rewritten", () => {
  it("payments and reversals can't be edited or deleted", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const id = await offline(k.office, invoice, 100);
    await takeBack(k.office, id);
    for (const client of [await as(k.owner), await as(k.office), dana.client]) {
      for (const table of ["payments", "payment_reversals", "refunds", "stripe_events"]) {
        for (const sql of [`update public.${table} set ${table === "stripe_events" ? "error" : "amount_cents"} = null`, `delete from public.${table}`]) expect(await sqlState(client.query(sql)), sql).toBe("42501");
      }
      expect(await sqlState(client.query("insert into public.payments (invoice_id, method, amount_cents, status) values ($1, 'cash', 1, 'succeeded')", [invoice]))).toBe("42501");
    }
    for (const sql of ["update public.payments set amount_cents = 1 where id = $1", "update public.payments set method = 'cash' where id = $1", "update public.payments set status = 'failed' where id = $1", "update public.payment_reversals set amount_cents = 1 where payment_id = $1"]) {
      expect(await sqlState(admin().query(sql, [id])), sql).toBe("42501");
    }
    expect((await dana.client.query("select id from public.payments")).rows).toHaveLength(0);
  });

  it("Stripe's results are written by the server only", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const s = await start(dana, invoice);
    for (const client of [await as(k.owner), dana.client]) {
      for (const sql of [
        `select public.record_payment_state('${s.payment ?? ""}', 'succeeded', false, null, null, null)`,
        `select public.attach_checkout_session('${s.payment ?? ""}', 'cs', 'https://x', now())`,
        "select public.begin_stripe_event('evt', 'x')",
        "select public.finish_stripe_event('evt')",
        "select public.payments_to_check(5)",
        `select * from public.invoice_totals('${invoice}')`,
      ]) expect(await sqlState(client.query(sql)), sql).toBe("42501");
    }
  });
});
