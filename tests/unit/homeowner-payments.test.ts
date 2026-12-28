import { describe, expect, it } from "vitest";
import {
  homeownerSchedule,
  invoiceFace,
  nextPayment,
  paymentHistory,
  shapeHomeownerInvoice,
  shapeMyPayments,
  type HomeownerInvoice,
  type HomeownerPayment,
  type MyPayments,
} from "~/lib/homeowner-payments";
import { rawHomeownerInvoice, rawMyPayments, rawPayment } from "./support/homeowner-payment-fixture";

const page = (over: Record<string, unknown> = {}) => shapeHomeownerInvoice(rawHomeownerInvoice(over));
const paid = (over: Record<string, unknown> = {}) => rawPayment({ status: "succeeded", received_on: "2027-03-09", ...over });
const face = (over: Record<string, unknown> = {}, back = false) => invoiceFace(page(over), { back });

describe("what Postgres gives a homeowner", () => {
  it("converts an invoice and its payments", () => {
    expect(page({ payments: [rawPayment()] })).toMatchObject({
      number: 1004, place: 2, of: 3, dueKind: "at_stage", stage: "Cabinets set and level", jobName: "Kitchen remodel", address: "418 Walnut St, Carlisle, PA",
      company: "Osborn Renovations LLC", balanceCents: 682667, payable: true, card: { offered: true, limitCents: 1000000 },
      contract: { totalCents: 2048000, paidCents: 682667, cancelled: false },
      payments: [{ method: "bank", status: "started", amountCents: 682667, startedOn: "2027-03-04", receivedOn: null, reversals: [], refunds: [] }],
    });
  });

  it("refuses a fee or a Stripe id at any depth, and anything that isn't an invoice", () => {
    for (const key of ["fee_cents", "stripe_charge_id", "stripe_session_url", "cost_cents"]) {
      expect(() => page({ payments: [rawPayment({ [key]: 5 })] }), key).toThrow();
      expect(() => shapeMyPayments([rawMyPayments({ [key]: 5 })]), key).toThrow();
    }
    for (const bad of [null, "x", rawHomeownerInvoice({ state: "someday" }), rawHomeownerInvoice({ amount_cents: "1" })]) expect(() => shapeHomeownerInvoice(bad)).toThrow();
  });
});

describe("where an invoice stands, for the homeowner", () => {
  it("is to pay until something happens to it", () => {
    expect(face()).toMatchObject({ kind: "due", pay: true, tag: { label: "Due Mar 4, 2027", tone: "act" } });
    expect(face({ state: "overdue" })).toMatchObject({ kind: "overdue", pay: true, tag: { label: "Overdue", tone: "alert" } });
    expect(face({ state: "part_paid", balance_cents: 100000, payments: [paid({ method: "check", amount_cents: 582667 })] })).toMatchObject({ kind: "part_paid", pay: true });
  });

  it("confirms only on the way back from Stripe, whoever opened the page, and never calls it paid", () => {
    const open = { payments: [rawPayment({ mine: false })] };
    expect(face(open, true)).toMatchObject({ kind: "confirming", pay: false, tag: { label: "Confirming" } });
    expect(face(open)).toMatchObject({ kind: "due", pay: true });
    expect(face({}, true)).toMatchObject({ kind: "due", pay: true });
  });

  it("a transfer on its way can't be paid again, and one waiting on typed bank details says to check email", () => {
    const processing = (over = {}) => ({ state: "processing", payable: false, processing_cents: 682667, payments: [rawPayment({ status: "processing", ...over })] });
    const moving = face(processing());
    expect(moving).toMatchObject({ kind: "processing", pay: false, tag: { label: "Processing" } });
    expect(moving.note).toContain("started on Mar 4");
    expect(moving.note).toContain("4 business days");
    expect(face(processing({ bank_check_needed: true }))).toMatchObject({ kind: "bank_check", pay: false, tag: { label: "Check email" } });
    expect(face(processing({ method: "card" })).note).not.toContain("business days");
  });

  it("a payment that failed offers Pay again", () => {
    const failed = face({ payments: [rawPayment({ status: "failed" })] });
    expect(failed).toMatchObject({ kind: "failed", pay: true, tag: { label: "Not paid", tone: "alert" } });
    expect(failed.note).toContain("nothing was taken");
    // Trying again right after: the page back from Stripe is about the new try, not the old one.
    expect(face({ payments: [rawPayment({ status: "failed" }), rawPayment({ id: "p2" })] }, true).kind).toBe("confirming");
  });

  it("money that was taken back is due again, and says how", () => {
    const back = (kind: string, method = "bank") => face({ state: "overdue", payments: [paid({ method, reversals: [{ kind, amount_cents: 682667, on: "2027-03-12" }] })] });
    expect(back("returned")).toMatchObject({ kind: "returned", pay: true, tag: { label: "Due again", tone: "alert" } });
    expect(back("returned").note).toContain("Your bank returned the payment we received on Mar 9");
    expect(back("disputed", "card").note).toContain("disputed");
    expect(back("taken_back", "check").note).toContain("check");
    const won = [{ kind: "disputed", amount_cents: 682667, on: "2027-03-12" }, { kind: "dispute_won", amount_cents: 682667, on: "2027-04-12" }];
    expect(face({ state: "paid", payable: false, balance_cents: 0, payments: [paid({ reversals: won })] }).kind).toBe("paid");
    // Won back, with something else still owed: that isn't money due again.
    expect(face({ state: "part_paid", balance_cents: 100000, payments: [paid({ amount_cents: 582667, reversals: won.map((r) => ({ ...r, amount_cents: 582667 })) })] }).kind).toBe("part_paid");
  });

  it("settled ones ask for nothing", () => {
    const settled = { payable: false, balance_cents: 0, paid_cents: 682667, payments: [paid()] };
    expect(face({ ...settled, state: "paid" })).toMatchObject({ kind: "paid", pay: false, tag: { label: "Paid", tone: "done" } });
    expect(face({ ...settled, state: "overpaid" })).toMatchObject({ kind: "paid", pay: false });
    expect(face({ ...settled, state: "overpaid" }).note).toContain("more than this invoice");
    expect(face({ ...settled, state: "refunded", refunded_cents: 682667 })).toMatchObject({ kind: "refunded", pay: false });
    const part = face({ ...settled, state: "refunded", refunded_cents: 50000 });
    expect(part).toMatchObject({ kind: "paid", tag: { label: "Paid" } });
    expect(part.note).toContain("$500.00");
    expect(face({ state: "void", payable: false, balance_cents: 0, voided_on: "2027-03-05" })).toMatchObject({ kind: "void", pay: false, tag: { label: "Voided" } });
    // Money kept on a voided invoice counts as overpaid in the ledger; for the homeowner the invoice is still void.
    expect(face({ ...settled, state: "overpaid", voided_on: "2027-03-05" })).toMatchObject({ kind: "void", pay: false });
    expect(face({ payable: false, contract: { total_cents: 1, paid_cents: 0, cancelled: true } })).toMatchObject({ kind: "closed", pay: false });
  });
});

describe("payments so far", () => {
  const history = (payments: unknown[]) => paymentHistory(page({ payments }).payments);

  it("lists what arrived, went back or was refunded, never a page someone only opened", () => {
    expect(history([rawPayment(), rawPayment({ status: "failed" })])).toEqual([]);
    expect(history([paid({ reversals: [{ kind: "returned", amount_cents: 682667, on: "2027-03-12" }], refunds: [{ amount_cents: 5000, status: "succeeded", on: "2027-03-13" }, { amount_cents: 100, status: "pending", on: "2027-03-14" }] })])).toEqual([
      { text: "Bank transfer received Mar 9", cents: 682667 },
      { text: "Returned by the bank Mar 12", cents: -682667 },
      { text: "Refunded Mar 13", cents: -5000 },
      { text: "Refund on its way, asked for Mar 14", cents: -100 },
    ]);
  });
});

describe("the schedule on the portal home", () => {
  const contract = (over: Record<string, unknown> = {}): MyPayments => {
    const [one] = shapeMyPayments([rawMyPayments(over)]);
    if (one === undefined) throw new Error("no contract");
    return one;
  };

  it("shows each payment in order with what it is waiting for", () => {
    const { rows, segments, label } = homeownerSchedule(contract(), true);
    expect(rows.map((r) => [r.name, r.line, r.tag.label, r.invoiceId !== null, r.pay])).toEqual([
      ["Deposit", "Paid Dec 28 by bank transfer", "Paid", true, false],
      ["Cabinets installed", "Due Mar 4, 2027", "Pay now", true, true],
      ["Completion", "Mar 26, 2027", "Coming up", false, false],
    ]);
    expect(segments.map((s) => s.state)).toEqual(["paid", "due", "next"]);
    expect(label).toBe("3 payments: 1 paid, 1 due, 1 coming up");
  });

  it("says Due, not Pay now, while online payments aren't connected", () => {
    expect(homeownerSchedule(contract(), false).rows[1]?.tag.label).toBe("Due");
  });

  it("a cancelled contract bills nothing more", () => {
    const { rows } = homeownerSchedule(contract({ cancelled: true }), true);
    expect(rows[2]?.tag.label).toBe("Not billed");
  });

  it("names the next amount: what is due, then what is on its way, then what comes next, then nothing", () => {
    expect(nextPayment(contract())).toEqual({ label: "Due Mar 4", cents: 682667 });
    const raw = rawMyPayments();
    const [deposit, , completion] = raw.payments;
    const moving = { ...rawHomeownerInvoice({ state: "processing", balance_cents: 682667, processing_cents: 682667, payments: [rawPayment({ status: "processing" })] }) };
    const cabinets = { place: 2, name: "Cabinets installed", amount_cents: 682667, due_kind: "at_stage", due_on: null, stage: "Cabinets set and level", invoice: moving };
    expect(nextPayment(contract({ payments: [deposit, cabinets, completion] }))).toEqual({ label: "On its way", cents: 682667 });
    expect(nextPayment(contract({ payments: [deposit, completion] }))).toEqual({ label: "Next, Mar 26", cents: 682666 });
    expect(nextPayment(contract({ payments: [deposit] }))).toEqual({ label: "Left to pay", cents: 0 });
    expect(nextPayment(contract({ payments: [deposit, completion], cancelled: true }))).toEqual({ label: "Left to pay", cents: 0 });
  });
});

// Types used by the screens are exported from here, so a rename breaks this file first.
export type Used = HomeownerInvoice | HomeownerPayment;
