// 0051 on a throwaway Postgres: refunds, returned bank payments and disputes. Every one is recorded once however often
// Stripe says it, and the balance follows (plan docs/superpowers/plans/2026-12-28-phase-5a-payments.md Task 7; spec §7).
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cardTag, paymentLine, shapePaymentsCard } from "~/lib/payments";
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

/** An executed contract with its second payment (4,466.67) sent. */
async function sentInvoice(o: { signers?: number; schedule?: ScheduleItem[] } = {}): Promise<{ k: ExecutedContract; invoice: string; dana: Homeowner }> {
  const k = await c.executedContract(o);
  const invoice = await c.bill(k.office, k.contract, 1);
  await c.sendInvoice(k.office, invoice);
  const dana = k.homeowners[0];
  if (dana === undefined) throw new Error("no homeowner");
  return { k, invoice, dana };
}
const messages = (on: boolean) => admin().query("update public.company_lead_settings set homeowner_messages_enabled = $1", [on]);

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await c.company();
});
afterAll(async () => {
  await started?.stop();
});
beforeEach(async () => {
  await messages(false);
});

type Refund = { refund: string; online: boolean; amount_cents: number; intent: string | null };
const refund = async (actor: string, payment: string | undefined, cents: number, o: { reason?: string; reference?: string | null } = {}): Promise<Refund> =>
  (await p.one((await as(actor)).query<{ r: Refund }>("select public.start_refund($1, $2, $3, $4) as r", [payment, cents, o.reason ?? "Keeping their own range hood", o.reference ?? null]))).r;
const stripeRefund = async (payment: string | undefined, id: string | null, cents: number, status: string, own: string | null = null): Promise<boolean> =>
  (await c.asServer<{ r: boolean }>("select public.record_refund_state($1, $2, $3, $4, $5) as r", [payment, cents, status, id, own]))[0]?.r ?? false;
const dispute = async (payment: string | undefined, id: string, cents: number, outcome: "taken" | "won"): Promise<boolean> =>
  (await c.asServer<{ r: boolean }>("select public.record_dispute($1, $2, $3, $4) as r", [payment, id, cents, outcome]))[0]?.r ?? false;
const refunds = async (payment: string | undefined) =>
  (await admin().query<{ id: string; status: string; amount_cents: string; stripe_refund_id: string | null }>("select id, status, amount_cents, stripe_refund_id from public.refunds where payment_id = $1 order by created_at", [payment])).rows;
const refundEmails = async (id: string) =>
  (await admin().query<{ operation_key: string; payload: Record<string, unknown> }>("select operation_key, payload from public.outbound_operations where template = 'refund' and operation_key like $1", [`refund:${id}:%`])).rows;
const due = async (key: string) => (await p.one(admin().query<{ r: boolean }>("select public.homeowner_message_still_due($1) as r", [key]))).r;
const toCheck = async () => (await c.asServer<{ id: string }>("select * from public.payments_to_check(100) as id")).map((r) => r.id);

/** A sent invoice paid in full on Stripe's page. */
async function paidOnline(o: { signers?: number; method?: "bank" | "card" } = {}) {
  const s = await sentInvoice(o);
  if (o.method === "card") await admin().query("update public.company_payment_settings set card_limit_cents = 1000000");
  const { payment } = await start(s.dana, s.invoice, o.method ?? "bank");
  await record(payment, "succeeded", { intent: `pi_${randomUUID()}`, charge: `ch_${randomUUID()}`, fee: 500 });
  await admin().query("update public.company_payment_settings set card_limit_cents = null");
  return { ...s, payment };
}

describe("refunding", () => {
  it("only an owner can: office, crew and the homeowner are refused, and nobody but the server records Stripe's side", async () => {
    const { k, payment, dana } = await paidOnline();
    const crew = await as(await fx.person("crew"));
    for (const client of [await as(k.office), crew, dana.client]) expect(await sqlState(client.query("select public.start_refund($1, 100, 'x')", [payment]))).toBe("42501");
    for (const client of [await as(k.owner), await as(k.office), dana.client]) {
      expect(await sqlState(client.query("select public.record_refund_state($1, 100, 'succeeded', 're_x')", [payment]))).toBe("42501");
      expect(await sqlState(client.query("select public.record_dispute($1, 'du_x', 100, 'taken')", [payment]))).toBe("42501");
    }
    expect(await refunds(payment)).toEqual([]);
  });

  it("can't pass what was paid, two at once included", async () => {
    const { k, payment } = await paidOnline();
    expect(await sqlState(refund(k.owner, payment, AMOUNT + 1))).toBe("22023");
    expect(await sqlState(refund(k.owner, payment, 0))).toBe("22023");
    expect(await sqlState(refund(k.owner, payment, 100, { reason: "  " }))).toBe("22023");
    const second = await fx.as(k.owner);
    const both = await Promise.allSettled([refund(k.owner, payment, 300000), second.query("select public.start_refund($1, 300000, 'Again')", [payment])]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await refunds(payment)).toHaveLength(1);
    await refund(k.owner, payment, AMOUNT - 300000);
    expect(await sqlState(refund(k.owner, payment, 1))).toBe("22023");
  });

  it("doesn't make the amount due again, on its way or done", async () => {
    const { k, invoice, payment } = await paidOnline();
    const r = await refund(k.owner, payment, 50000);
    expect(r).toMatchObject({ online: true, amount_cents: 50000 });
    expect(r.intent).toMatch(/^pi_/);
    expect(await money(invoice)).toMatchObject({ balance: 0, refunded: 50000, overpaid: 0 });
    expect(await stripeRefund(payment, "re_done", 50000, "succeeded", r.refund)).toBe(true);
    expect(await money(invoice)).toMatchObject({ balance: 0, refunded: 50000 });
    expect(await refunds(payment)).toMatchObject([{ status: "succeeded", stripe_refund_id: "re_done" }]);
  });

  it("a check or cash needs a reference and is done at once; money not received can't be refunded", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const check = await offline(k.office, invoice, 200000);
    expect(await sqlState(refund(k.owner, check, 100))).toBe("22023");
    expect(await refund(k.owner, check, 100, { reference: " check 88 " })).toMatchObject({ online: false, intent: null });
    expect(await refunds(check)).toMatchObject([{ status: "succeeded", stripe_refund_id: null }]);
    expect(await sqlState(takeBack(k.office, check))).toBe("22023");
    const { payment } = await start(dana, invoice);
    expect(await sqlState(refund(k.owner, payment, 100))).toBe("22023");
    await record(payment, "processing");
    expect(await sqlState(refund(k.owner, payment, 100))).toBe("22023");
  });

  it("one made in Stripe is recorded once, and one of ours never twice", async () => {
    const { k, invoice, payment } = await paidOnline();
    expect(await stripeRefund(payment, "re_theirs", 10000, "pending")).toBe(true);
    expect(await stripeRefund(payment, "re_theirs", 10000, "pending")).toBe(false);
    expect(await stripeRefund(payment, "re_theirs", 10000, "succeeded")).toBe(true);
    expect(await stripeRefund(payment, "re_theirs", 10000, "pending")).toBe(false);
    const r = await refund(k.owner, payment, 20000);
    expect(await stripeRefund(payment, "re_ours", 20000, "pending", r.refund)).toBe(true);
    expect(await stripeRefund(payment, "re_ours", 20000, "succeeded", r.refund)).toBe(true);
    // A second Stripe refund naming ours is other money: it gets its own entry.
    expect(await stripeRefund(payment, "re_other", 20000, "succeeded", r.refund)).toBe(true);
    expect((await refunds(payment)).map((x) => [x.stripe_refund_id, x.status])).toEqual([["re_theirs", "succeeded"], ["re_ours", "succeeded"], ["re_other", "succeeded"]]);
    expect(await money(invoice)).toMatchObject({ refunded: 50000, balance: 0 });
    expect(await sqlState(stripeRefund(payment, "re_ours", 1, "succeeded"))).toBe("22023");
    expect(await stripeRefund(randomUUID(), "re_nobody", 1, "succeeded")).toBe(false);
  });

  it("one that fails gives the amount back to refund and tells the owners, even after Stripe had called it done", async () => {
    const { k, invoice, payment } = await paidOnline();
    const r = await refund(k.owner, payment, AMOUNT);
    await stripeRefund(payment, "re_fail", AMOUNT, "succeeded", r.refund);
    expect(await stripeRefund(payment, "re_fail", AMOUNT, "failed", r.refund)).toBe(true);
    expect(await stripeRefund(payment, "re_fail", AMOUNT, "succeeded", r.refund)).toBe(false);
    expect(await money(invoice)).toMatchObject({ refunded: 0, balance: 0 });
    const heard = (await told("refund_failed", invoice)).map((x) => x.recipient_id);
    expect(heard).toContain(k.owner);
    expect(heard).not.toContain(k.office);
    // Refused by Stripe outright: it never got an id.
    const again = await refund(k.owner, payment, AMOUNT);
    expect(await stripeRefund(payment, null, AMOUNT, "failed", again.refund)).toBe(true);
    expect((await refund(k.owner, payment, AMOUNT)).online).toBe(true);
  });

  it("settles an overpaid invoice", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const { payment } = await start(dana, invoice);
    await record(payment, "expired");
    await offline(k.office, invoice, AMOUNT);
    await record(payment, "succeeded", { intent: `pi_${randomUUID()}` });
    expect(await money(invoice)).toMatchObject({ overpaid: AMOUNT, balance: 0 });
    await refund(k.owner, payment, AMOUNT);
    expect(await money(invoice)).toMatchObject({ overpaid: 0, balance: 0 });
  });

  it("emails each homeowner once it has gone, and not once it has failed", async () => {
    await messages(true);
    const { k, payment } = await paidOnline({ signers: 2 });
    const r = await refund(k.owner, payment, 50000, { reason: "Secret reason" });
    expect(await refundEmails(r.refund)).toEqual([]);
    await stripeRefund(payment, "re_mail", 50000, "succeeded", r.refund);
    const queued = await refundEmails(r.refund);
    expect(queued).toHaveLength(2);
    expect(queued[0]?.payload).toMatchObject({ amountCents: 50000, method: "bank", name: "Cabinets installed" });
    expect(JSON.stringify(queued)).not.toMatch(/Secret reason|re_mail|fee/);
    expect(await due(queued[0]?.operation_key ?? "")).toBe(true);
    await stripeRefund(payment, "re_mail", 50000, "failed", r.refund);
    expect(await due(queued[0]?.operation_key ?? "")).toBe(false);
  });
});

describe("money that comes back", () => {
  it("a returned bank payment reopens the balance once, and says so to owner and office", async () => {
    const { k, invoice, dana, payment } = await paidOnline();
    expect(await dispute(payment, "du_return", AMOUNT, "taken")).toBe(true);
    expect(await dispute(payment, "du_return", AMOUNT, "taken")).toBe(false);
    expect(await money(invoice)).toMatchObject({ reversed: AMOUNT, balance: AMOUNT, overpaid: 0 });
    const kinds = await admin().query<{ kind: string }>("select kind from public.payment_reversals where payment_id = $1", [payment]);
    expect(kinds.rows).toEqual([{ kind: "returned" }]);
    const heard = await told("payment_returned", invoice);
    expect(heard.map((x) => x.recipient_id)).toEqual(expect.arrayContaining([k.owner, k.office]));
    expect(heard[0]?.link_path).toBe(`/office/jobs/${k.job}`);
    // It is due again, so it can be paid again; and there is nothing left of the first payment to refund.
    expect((await start(dana, invoice)).ok).toBe(true);
    expect(await sqlState(refund(k.owner, payment, 1))).toBe("22023");
  });

  it("a card dispute takes the money off, and one won puts exactly that back", async () => {
    const { invoice, payment } = await paidOnline({ method: "card" });
    expect(await dispute(payment, "du_card", 200000, "taken")).toBe(true);
    expect(await money(invoice)).toMatchObject({ balance: 200000 });
    expect(await dispute(payment, "du_card", 999999, "won")).toBe(true);
    expect(await dispute(payment, "du_card", 200000, "won")).toBe(false);
    expect(await money(invoice)).toMatchObject({ reversed: 0, balance: 0, overpaid: 0 });
  });

  it("an inquiry won, which never took any money, changes nothing", async () => {
    const { invoice, payment } = await paidOnline();
    expect(await dispute(payment, "du_inquiry", AMOUNT, "won")).toBe(false);
    expect(await money(invoice)).toMatchObject({ reversed: 0, balance: 0 });
    expect(await told("payment_returned", invoice)).toEqual([]);
  });

  it("never takes off more than was paid", async () => {
    const { invoice, payment } = await paidOnline();
    await dispute(payment, "du_more", AMOUNT + 5000, "taken");
    expect(await money(invoice)).toMatchObject({ reversed: AMOUNT, balance: AMOUNT });
  });

  it("a dispute won after they paid again asks the owners to refund", async () => {
    const { k, invoice, payment } = await paidOnline({ method: "card" });
    await dispute(payment, "du_twice", AMOUNT, "taken");
    await offline(k.office, invoice, AMOUNT);
    await dispute(payment, "du_twice", AMOUNT, "won");
    expect(await money(invoice)).toMatchObject({ overpaid: AMOUNT });
    expect((await told("payment_overpaid", invoice)).map((x) => x.recipient_id)).toContain(k.owner);
  });

  it("cancelling a contract with a transfer processing keeps that payment, and a return then voids the invoice", async () => {
    const { k, invoice, dana } = await sentInvoice();
    const { payment } = await start(dana, invoice);
    await record(payment, "processing");
    await cancel(k);
    expect(await statusOf(invoice)).toBe("open");
    await record(payment, "succeeded", { intent: `pi_${randomUUID()}` });
    expect(await money(invoice)).toMatchObject({ received: AMOUNT, balance: 0 });
    // An owner can still refund it.
    const r = await refund(k.owner, payment, AMOUNT);
    await stripeRefund(payment, null, AMOUNT, "failed", r.refund);
    await dispute(payment, "du_cancelled", AMOUNT, "taken");
    expect(await statusOf(invoice)).toBe("void");
    expect(await money(invoice)).toMatchObject({ balance: 0, overpaid: 0 });
  });
});

describe("what the cron asks Stripe about", () => {
  it("a refund Stripe never answered about comes round within minutes, one it has only after hours", async () => {
    const { k, payment } = await paidOnline();
    const r = await refund(k.owner, payment, 1000);
    await toCheck();
    expect(await toCheck()).not.toContain(payment);
    const age = (what: string) => admin().query(`alter table public.refunds disable trigger user; update public.refunds set created_at = now() - interval '${what}' where id = '${r.refund}'; alter table public.refunds enable trigger user; update public.payments set checked_at = now() - interval '${what}' where id = '${payment ?? ""}'`);
    await age("5 minutes");
    expect(await toCheck()).toContain(payment);
    expect(await toCheck()).not.toContain(payment);
    await stripeRefund(payment, "re_cron", 1000, "pending", r.refund);
    await age("5 minutes");
    expect(await toCheck()).not.toContain(payment);
    await age("7 hours");
    expect(await toCheck()).toContain(payment);
    await stripeRefund(payment, "re_cron", 1000, "succeeded", r.refund);
    await age("7 hours");
    expect(await toCheck()).not.toContain(payment);
  });
});

describe("the job panel's card reads exactly what Postgres answers", () => {
  it("at every step from paid to refunded and returned", async () => {
    const look = async (k: ExecutedContract) => {
      const card = shapePaymentsCard((await p.one((await as(k.office)).query<{ r: unknown }>("select public.payments_card($1) as r", [k.job]))).r);
      const row = card.rows[1];
      if (row === undefined) throw new Error("no row");
      return { state: row.state, tag: cardTag(card.rows, card.today, card.cancelled).label, line: paymentLine(row, card.today, card.cancelled), paid: card.paidCents, left: row.invoice?.payments.at(-1)?.refundableCents };
    };
    const { k, payment } = await paidOnline();
    expect(await look(k)).toMatchObject({ state: "paid", paid: AMOUNT, left: AMOUNT });
    const r = await refund(k.owner, payment, 50000);
    expect(await look(k)).toMatchObject({ state: "paid", paid: AMOUNT, left: AMOUNT - 50000 });
    expect((await look(k)).line).toContain("$500.00 refunded");
    await stripeRefund(payment, null, 50000, "failed", r.refund);
    expect(await look(k)).toMatchObject({ state: "paid", left: AMOUNT });
    await dispute(payment, "du_card_view", AMOUNT, "taken");
    expect(await look(k)).toMatchObject({ state: "returned", tag: "Needs you", paid: 0, left: 0 });
    const check = await offline(k.office, (await p.one(admin().query<{ id: string }>("select invoice_id as id from public.payments where id = $1", [payment]))).id, 100000);
    expect(await look(k)).toMatchObject({ state: "part_paid", paid: 100000, left: 100000 });
    await takeBack(k.office, check);
    expect((await look(k)).paid).toBe(0);
  });
});
