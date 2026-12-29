import { describe, expect, it } from "vitest";
import { billingLine, cardTag, isOpen, paymentEntry, paymentLine, shapeInvoiceView, shapePaymentsCard, trackOf, whyDue } from "~/lib/payments";
import { rawInvoice } from "./support/invoice-fixture";
import { rawCard, rawRow, rawStaffInvoice, rawStaffPayment } from "./support/payments-card-fixture";

describe("what an invoice shows", () => {
  it("converts what Postgres prepared", () => {
    expect(shapeInvoiceView(rawInvoice())).toEqual({
      id: "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e",
      number: 1004,
      place: 2,
      of: 3,
      name: "Cabinets installed",
      dueKind: "at_stage",
      stage: "Cabinets set and level",
      jobName: "Kitchen remodel",
      address: "418 Walnut St, Carlisle, PA",
      homeowners: ["Dana Miller", "Sam Miller"],
      amountCents: 682667,
      contractTotalCents: 2048000,
      revision: 1,
      signedOn: "2026-12-20",
      day: "2027-03-04",
      company: { legalName: "Osborn Renovations LLC", identifiers: [{ label: "PA HIC", value: "PA000000" }] },
    });
  });

  it("refuses a fee, cost, markup, margin or overhead at any depth", () => {
    for (const key of ["fee_cents", "stripe_fee", "cost_cents", "markup_bps", "margin", "overhead"]) {
      expect(() => shapeInvoiceView(rawInvoice({ [key]: 5 })), key).toThrow();
      expect(() => shapeInvoiceView(rawInvoice({ company: { legal_name: "A", identifiers: [{ label: "x", value: "y", [key]: 1 }] } })), key).toThrow();
    }
  });

  it("refuses something that isn't an invoice", () => {
    for (const bad of [null, "x", rawInvoice({ amount_cents: "682667" }), rawInvoice({ due_kind: "someday" }), rawInvoice({ homeowners: [5] })]) {
      expect(() => shapeInvoiceView(bad)).toThrow();
    }
  });

  it("says why the payment is due", () => {
    expect(whyDue({ dueKind: "on_signing", stage: null })).toBe("Due when the contract was signed.");
    expect(whyDue({ dueKind: "at_stage", stage: "Cabinets set and level" })).toBe("Due at this stage: Cabinets set and level.");
    expect(whyDue({ dueKind: "at_stage", stage: "Rough-in passed." })).toBe("Due at this stage: Rough-in passed.");
    expect(whyDue({ dueKind: "on_date", stage: null })).toBe("Due on the date in the contract.");
  });
});

describe("the Payments card", () => {
  const TODAY = "2027-03-05";
  const card = (rows: unknown[], over: Record<string, unknown> = {}) => shapePaymentsCard(rawCard({ rows, ...over }));
  const only = (invoice: unknown, over: Record<string, unknown> = {}) => {
    const row = card([rawRow({ invoice, ...over })]).rows[0];
    if (row === undefined) throw new Error("no row");
    return row;
  };
  const inv = rawStaffInvoice;
  const pay = rawStaffPayment;
  const paid = { state: "paid", balance_cents: 0 };
  const back = (kind: string) => [pay({ refundable_cents: 0, reversals: [{ kind, amount_cents: 100000, on: "2027-03-04", reason: null, by: null }] })];

  it("takes every amount from Postgres and refuses anything that isn't its answer", () => {
    const c = card([rawRow({ invoice: inv({ payments: [pay()] }) })]);
    expect(c).toMatchObject({ totalCents: 2048000, paidCents: 682667, stillToPayCents: 1365333, processingCents: 0, homeowners: ["Dana Miller", "Sam Miller"] });
    expect(c.rows[0]?.invoice?.payments[0]).toMatchObject({ method: "bank", feeCents: 500, refundableCents: 100000, paidBy: "Dana Miller" });
    for (const bad of [null, rawCard({ rows: "x" }), rawCard({ rows: [rawRow({ invoice: inv({ state: "someday" }) })] }), rawCard({ homeowners: [1] })]) expect(() => shapePaymentsCard(bad)).toThrow();
  });

  it("calls an amount due again only while the bank or a dispute has it, not when the office took a check back", () => {
    expect(only(inv({ state: "overdue", payments: back("returned") })).state).toBe("returned");
    expect(only(inv({ state: "sent", payments: back("disputed") })).state).toBe("returned");
    expect(only(inv({ state: "sent", payments: back("taken_back") })).state).toBe("sent");
    // Paid again since: the return is history.
    expect(only(inv({ state: "part_paid", payments: [...back("returned"), pay({ id: "p2", method: "check" })] })).state).toBe("part_paid");
    expect(only(inv({ ...paid, payments: back("returned") })).state).toBe("paid");
  });

  it("is still paid when only part of it was refunded", () => {
    const part = only(inv({ state: "refunded", paid_cents: 100000, balance_cents: 0, refunded_cents: 50000, payments: [pay()] }));
    expect(part.state).toBe("paid");
    expect(paymentLine(part, TODAY, false)).toBe("Paid Mar 2 · bank transfer · invoice 1004 · $500.00 refunded");
    expect(only(inv({ state: "refunded", paid_cents: 100000, balance_cents: 0, refunded_cents: 100000 })).state).toBe("refunded");
    // Part paid, its contract cancelled, then all of that given back.
    expect(only(inv({ state: "refunded", paid_cents: 30000, balance_cents: 0, refunded_cents: 30000 })).state).toBe("refunded");
  });

  it("says what each payment is waiting for, and how it ended", () => {
    const line = (invoice: unknown, over: Record<string, unknown> = {}, cancelled = false) => paymentLine(only(invoice, over), TODAY, cancelled);
    expect(line(null)).toBe("Due on signing · bills itself in a few minutes");
    expect(line(null, { due_kind: "at_stage", stage: "Cabinets set and level" })).toBe("At this stage: Cabinets set and level");
    expect(line(null, { due_kind: "on_date", due_on: "2027-03-26" })).toBe("Bills itself on Mar 26, 2027");
    expect(line(null, { due_kind: "on_date", due_on: TODAY })).toBe("Due Mar 5, 2027 · bills itself in a few minutes");
    expect(line(null, { due_kind: "on_date", due_on: "2027-03-26" }, true)).toBe("Not billed before the contract was cancelled");
    expect(line(inv({ state: "review", sent_on: null, due_on: null }))).toBe("Invoice 1004 · homeowners can’t see it yet");
    expect(line(inv({ state: "review", sent_on: null, due_on: null, send_when_ready: true }))).toBe("Invoice 1004 · sends itself in a few minutes");
    expect(line(inv())).toBe("Invoice 1004 · sent today");
    expect(line(inv({ sent_on: "2027-03-01" }))).toBe("Invoice 1004 · sent Mar 1");
    expect(line(inv({ state: "overdue", due_on: "2027-03-01" }))).toBe("Invoice 1004 · sent and due Mar 1");
    expect(line(inv({ payments: [pay({ status: "failed", received_on: null })] }))).toBe("Invoice 1004 · sent today · a bank transfer didn’t go through");
    expect(line(inv({ state: "part_paid", balance_cents: 40000 }))).toBe("Invoice 1004 · $400.00 still to pay");
    expect(line(inv({ state: "part_paid", paid_cents: 60000, balance_cents: 0 }), {}, true)).toBe("Invoice 1004 · $600.00 part paid before the contract was cancelled");
    const moving = (over = {}) => inv({ state: "processing", payments: [pay({ status: "processing", received_on: null, ...over })] });
    expect(line(moving())).toBe("Invoice 1004 · bank transfer started Mar 1");
    expect(line(moving({ bank_check_needed: true }))).toBe("Invoice 1004 · Dana Miller still has to confirm a bank account");
    expect(line(inv({ ...paid, payments: [pay()] }))).toBe("Paid Mar 2 · bank transfer · invoice 1004");
    expect(line(inv({ state: "overpaid", balance_cents: 0, overpaid_cents: 100000 }))).toBe("Invoice 1004 · $1,000.00 more than it asked for");
    expect(line(inv({ state: "overdue", payments: back("returned") }))).toBe("Returned by the bank Mar 4 · it had arrived Mar 2");
    expect(line(inv({ state: "void", voided_on: TODAY, void_reason: "Too early" }))).toBe("Invoice 1004 voided Mar 5: Too early");
  });

  it("puts what needs someone first on the card's own tag", () => {
    const tag = (invoices: unknown[], cancelled = false) => cardTag(card(invoices.map((invoice) => rawRow({ invoice }))).rows, TODAY, cancelled).label;
    const over = inv({ state: "overpaid", balance_cents: 0, overpaid_cents: 1 });
    const review = inv({ state: "review", sent_on: null, due_on: null });
    expect(tag([over, inv({ state: "overdue" })])).toBe("Overpaid");
    expect(tag([over], true)).toBe("Overpaid");
    expect(tag([inv({ state: "overdue" }), inv({ state: "sent", payments: back("returned") })])).toBe("Needs you");
    expect(tag([review, inv({ state: "overdue" })])).toBe("Overdue");
    expect(tag([inv(), review])).toBe("To review");
    expect(tag([inv()])).toBe("Due today");
    expect(tag([inv(paid), inv({ state: "processing" })])).toBe("Processing");
    expect(tag([inv(paid), inv(paid)])).toBe("Paid");
    expect(tag([inv(paid), null])).toBe("Not billed");
    expect(tag([inv(paid)], true)).toBe("Cancelled");
  });

  it("draws the bar by amount, and says it in words", () => {
    const rows = card([rawRow({ invoice: inv(paid) }), rawRow({ amount_cents: 300000, invoice: inv({ state: "processing" }) }), rawRow({ amount_cents: 50000 })]).rows;
    expect(trackOf(rows)).toEqual({
      segments: [{ state: "paid", cents: 100000 }, { state: "processing", cents: 300000 }, { state: "next", cents: 50000 }],
      label: "3 payments: 1 paid, 1 processing, 1 not billed",
    });
  });

  it("gives the Contract card its billing line from the first payment", () => {
    const line = (invoice: unknown) => billingLine(card([rawRow({ invoice }), rawRow({ name: "Later" })]).rows, TODAY);
    expect(line(null)).toBe("Deposit can be billed");
    expect(line(inv({ state: "review", sent_on: null }))).toBe("Deposit to review");
    expect(line(inv())).toBe("Deposit sent today");
    expect(line(inv({ state: "overdue", due_on: "2027-03-01" }))).toBe("Deposit overdue since Mar 1");
    expect(line(inv({ ...paid, payments: [pay()] }))).toBe("Deposit paid Mar 2");
    expect(line(inv({ state: "processing" }))).toBe("Deposit on its way");
    expect(line(inv({ state: "overdue", payments: back("returned") }))).toBe("Deposit due again");
    expect(line(inv({ state: "void", voided_on: TODAY, void_reason: "x" }))).toBe("Deposit voided");
    expect(billingLine([], TODAY)).toBeNull();
  });

  it("money can be recorded only on an invoice that was sent and isn't void", () => {
    expect(isOpen(only(inv()).invoice)).toBe(true);
    for (const invoice of [null, inv({ state: "review", sent_on: null }), inv({ state: "void", voided_on: TODAY }), inv({ state: "overpaid", voided_on: TODAY })]) expect(isOpen(only(invoice).invoice)).toBe(false);
  });

  it("details say who, how, the fee, and everything that went back", () => {
    const entry = (over: Record<string, unknown>) => {
      const p = only(inv({ payments: [pay(over)] })).invoice?.payments[0];
      if (p === undefined) throw new Error("no payment");
      return paymentEntry(p);
    };
    expect(entry({})).toEqual({ title: "Bank transfer, received Mar 2", lines: ["Paid by Dana Miller", "Stripe fee $5.00"] });
    expect(
      entry({
        method: "check", reference: "2214", paid_by: null, recorded_by: "Olive Office", fee_cents: null,
        reversals: [{ kind: "taken_back", amount_cents: 100000, on: "2027-03-04", reason: "Harmon bath job", by: "Olive Office" }],
        refunds: [{ id: "r1", amount_cents: 5000, status: "pending", on: "2027-03-05", reason: "Range hood", reference: null, by: "Owen Owner" }],
      }),
    ).toEqual({
      title: "Check 2214, received Mar 2",
      lines: ["Recorded by Olive Office", "Taken back Mar 4 by Olive Office: $1,000.00. Harmon bath job", "Refund on its way, asked for Mar 5 by Owen Owner: $50.00. Range hood"],
    });
    expect(entry({ status: "failed", received_on: null }).title).toBe("Bank transfer, didn’t go through");
  });
});
