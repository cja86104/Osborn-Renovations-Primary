import { describe, expect, it } from "vitest";
import { billingLine, cardTag, paymentLine, paymentRows, shapeInvoiceView, trackOf, whyDue, type InvoiceRow, type ScheduledPayment } from "~/lib/payments";
import { rawInvoice } from "./support/invoice-fixture";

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
  const item = (over: Partial<ScheduledPayment> = {}): ScheduledPayment => ({ sort: 0, name: "Deposit", amountCents: 100000, dueKind: "on_signing", dueOn: null, stage: null, ...over });
  const invoice = (over: Partial<InvoiceRow> = {}): InvoiceRow => ({
    id: "i1", number: 1004, sort: 0, status: "open", dueOn: TODAY, sentDay: TODAY, automatic: false, emailHeld: false, voidedDay: null, voidReason: null, ...over,
  });
  const rows = (items: ScheduledPayment[], invoices: InvoiceRow[]) => paymentRows(items, invoices, TODAY);
  const only = (i: ScheduledPayment, invoices: InvoiceRow[]) => {
    const row = rows([i], invoices)[0];
    if (row === undefined) throw new Error("no row");
    return row;
  };

  it("works out each payment's state, overdue only once its day has passed", () => {
    expect(only(item(), []).state).toBe("unbilled");
    expect(only(item(), [invoice({ status: "review", dueOn: null, sentDay: null })]).state).toBe("review");
    expect(only(item(), [invoice()]).state).toBe("sent");
    expect(only(item(), [invoice({ dueOn: "2027-03-04" })]).state).toBe("overdue");
    expect(only(item(), [invoice({ status: "void", voidedDay: TODAY, voidReason: "Too early" })]).state).toBe("void");
  });

  it("shows the live invoice over a voided one, whatever order they come in, and the newest of several voided", () => {
    const old = invoice({ id: "old", number: 1003, status: "void", voidedDay: TODAY, voidReason: "x" });
    for (const list of [[old, invoice()], [invoice(), old]]) expect(only(item(), list).invoice?.id).toBe("i1");
    expect(only(item(), [invoice({ ...old, id: "newer", number: 1005 }), old]).invoice?.id).toBe("newer");
  });

  it("keeps the contract's order and matches invoices by their place", () => {
    const list = rows([item({ sort: 1, name: "Completion" }), item()], [invoice({ sort: 1 })]);
    expect(list.map((r) => [r.name, r.state])).toEqual([["Deposit", "unbilled"], ["Completion", "sent"]]);
  });

  it("says what each payment is waiting for", () => {
    const line = (i: ScheduledPayment, invoices: InvoiceRow[] = [], cancelled = false) => paymentLine(only(i, invoices), TODAY, cancelled);
    expect(line(item())).toBe("Due on signing · bills itself in a few minutes");
    expect(line(item({ dueKind: "at_stage", stage: "Cabinets set and level" }))).toBe("At this stage: Cabinets set and level");
    expect(line(item({ dueKind: "on_date", dueOn: "2027-03-26" }))).toBe("Bills itself on Mar 26, 2027");
    expect(line(item({ dueKind: "on_date", dueOn: TODAY }))).toBe("Due Mar 5, 2027 · bills itself in a few minutes");
    expect(line(item({ dueKind: "on_date", dueOn: "2027-03-26" }), [], true)).toBe("Not billed before the contract was cancelled");
    expect(line(item(), [invoice({ status: "review", dueOn: null, sentDay: null })])).toBe("Invoice 1004 · homeowners can’t see it yet");
    expect(line(item(), [invoice({ status: "review", dueOn: null, sentDay: null, automatic: true })])).toBe("Invoice 1004 · sends itself in a few minutes");
    expect(line(item(), [invoice()])).toBe("Invoice 1004 · sent today");
    expect(line(item(), [invoice({ dueOn: "2027-03-01", sentDay: "2027-03-01" })])).toBe("Invoice 1004 · sent and due Mar 1");
    expect(line(item(), [invoice({ status: "void", voidedDay: "2027-03-02", voidReason: "Too early" })])).toBe("Invoice 1004 voided Mar 2: Too early");
  });

  it("tags the card with what needs someone first", () => {
    const review = invoice({ status: "review", dueOn: null, sentDay: null });
    const late = invoice({ sort: 1, dueOn: "2027-03-01" });
    const two = [item(), item({ sort: 1 })];
    expect(cardTag(rows(two, [review, late]), TODAY, false).label).toBe("Overdue");
    expect(cardTag(rows(two, [review, invoice({ sort: 1 })]), TODAY, false).label).toBe("To review");
    expect(cardTag(rows(two, [invoice()]), TODAY, false).label).toBe("Due today");
    expect(cardTag(rows(two, []), TODAY, false).label).toBe("Not billed");
    expect(cardTag(rows(two, []), TODAY, true).label).toBe("Cancelled");
  });

  it("draws the bar by amount, and says it in words", () => {
    const list = rows([item(), item({ sort: 1, amountCents: 300000 }), item({ sort: 2, amountCents: 50000 })], [invoice({ dueOn: "2027-03-01" }), invoice({ sort: 1 })]);
    expect(trackOf(list)).toEqual({
      segments: [{ state: "problem", cents: 100000 }, { state: "due", cents: 300000 }, { state: "next", cents: 50000 }],
      label: "3 payments: 1 overdue, 1 sent, 1 not billed",
    });
    expect(trackOf(rows([item()], [])).label).toBe("1 payment: 1 not billed");
  });

  it("gives the Contract card its billing line from the first payment", () => {
    const line = (invoices: InvoiceRow[]) => billingLine(rows([item(), item({ sort: 1, name: "Later" })], invoices), TODAY);
    expect(line([])).toBe("Deposit can be billed");
    expect(line([invoice({ status: "review", dueOn: null, sentDay: null })])).toBe("Deposit to review");
    expect(line([invoice()])).toBe("Deposit sent today");
    expect(line([invoice({ dueOn: "2027-03-01", sentDay: "2027-03-01" })])).toBe("Deposit overdue since Mar 1");
    expect(line([invoice({ status: "void", voidedDay: TODAY, voidReason: "x" })])).toBe("Deposit voided");
    expect(billingLine([], TODAY)).toBeNull();
  });
});
