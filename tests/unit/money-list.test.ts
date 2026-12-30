import { describe, expect, it } from "vitest";
import { moneyLines, moneyPage, PAID_PAGE, shapeMoneyList } from "~/lib/money-list";

/** An invoice as money_list answers it (0050). */
let next = 1000;
function raw(over: Record<string, unknown> = {}): Record<string, unknown> {
  next += 1;
  return {
    id: `i${String(next)}`, number: next, name: "Deposit", amount_cents: 100000, state: "sent", due_on: "2027-03-04", sent_on: "2027-03-04", voided_on: null, paid_cents: 0,
    processing_cents: 0, balance_cents: 100000, overpaid_cents: 0, refunded_cents: 0, void_reason: null, send_when_ready: false, email_held: false,
    job_id: `j${String(next)}`, job_name: "Kitchen remodel", homeowners: ["Dana Miller", "Sam Miller"], last_received_on: null, quick: false, ...over,
  };
}
const list = (...invoices: Record<string, unknown>[]) => shapeMoneyList({ today: "2027-03-04", invoices });
const paid = (on: string, over: Record<string, unknown> = {}) => raw({ state: "paid", paid_cents: 100000, balance_cents: 0, last_received_on: on, ...over });

/** The locked mockup's five invoices. */
const mockup = () =>
  list(
    raw({ number: 1001, state: "paid", balance_cents: 0, due_on: "2026-12-20", last_received_on: "2026-12-28" }),
    raw({ number: 1002, job_name: "Boiling Springs bath", homeowners: ["Lee Harmon"], name: "Rough-in passed", state: "overdue", due_on: "2027-02-24", balance_cents: 415000 }),
    raw({ number: 1003, job_name: "Camp Hill addition", state: "processing", due_on: "2027-03-02", balance_cents: 1840000, processing_cents: 1840000 }),
    raw({ number: 1004, name: "Cabinets installed", balance_cents: 682667 }),
    raw({ number: 1005, job_name: "Shippensburg roof", state: "review", due_on: null, sent_on: null, balance_cents: 920000 }),
  );

describe("the Money screen", () => {
  it("shows the locked mockup's page from its invoices", () => {
    const page = moneyPage(mockup(), null, 1);
    expect(page.rows.map((r) => [r.number, r.dueOn, r.balanceCents, r.tag.label])).toEqual([
      [1002, "2027-02-24", 415000, "Overdue 8 days"],
      [1004, "2027-03-04", 682667, "Due today"],
      [1005, null, 920000, "To review"],
      [1003, "2027-03-02", 1840000, "Processing"],
      [1001, "2026-12-20", 0, "Paid Dec 28"],
    ]);
    expect([page.owed.cents, page.overdue.cents, page.processing.cents, page.review.cents]).toEqual([1097667, 415000, 1840000, 920000]);
    expect(page.counts).toEqual({ review: 1, open: 1, overdue: 1, processing: 1, paid: 1 });
    expect(moneyLines(page)).toEqual({ owed: "2 invoices sent and unpaid", overdue: "1 of them, 8 days late", processing: "1 payment clearing", review: "1 invoice waiting for you" });
    expect(page.rows[1]?.homeowners).toBe("Dana Miller and Sam Miller");
  });

  it("a quick job is owed the day it is set and overdue the next, and says what it is", () => {
    const quick = raw({ number: 1012, quick: true, name: "Leaking kitchen sink", job_name: "Leaking kitchen sink", homeowners: ["Rosa Alvarez"], balance_cents: 18500 });
    const today = moneyPage(list(quick), "open", 1);
    expect(today.rows).toMatchObject([{ jobName: "Leaking kitchen sink", name: "Quick job", homeowners: "Rosa Alvarez", tag: { label: "Due today" } }]);
    expect(today.owed.cents).toBe(18500);
    const late = moneyPage(list({ ...quick, state: "overdue", due_on: "2027-03-03" }), "overdue", 1);
    expect(late.rows[0]?.tag.label).toBe("Overdue 1 day");
  });

  it("totals match the rows, whatever is shown", () => {
    const all = moneyPage(mockup(), null, 1);
    const sum = (show: "open" | "overdue" | "processing" | "review") => {
      const page = moneyPage(mockup(), show, 1);
      expect({ ...page, rows: null }).toEqual({ ...all, rows: null });
      expect(page.rows).toHaveLength(page.counts[show]);
      return page.rows.reduce((s, r) => s + r.balanceCents, 0);
    };
    expect(sum("open") + sum("overdue")).toBe(all.owed.cents);
    expect(sum("overdue")).toBe(all.overdue.cents);
    expect(sum("processing")).toBe(all.processing.cents);
    expect(sum("review")).toBe(all.review.cents);
  });

  it("a processing invoice isn't counted as owed", () => {
    const page = moneyPage(list(raw({ state: "processing", processing_cents: 100000 })), null, 1);
    expect([page.owed, page.processing]).toEqual([{ cents: 0, count: 0 }, { cents: 100000, count: 1 }]);
  });

  it("a part-paid invoice counts what is left", () => {
    const page = moneyPage(list(raw({ state: "part_paid", balance_cents: 30000 }), raw({ state: "overdue", due_on: "2027-03-03", balance_cents: 25000 })), null, 1);
    expect(page.owed).toEqual({ cents: 55000, count: 2 });
    expect(page.rows.map((r) => r.tag.label)).toEqual(["Overdue 1 day", "Part paid"]);
  });

  it("an overpaid one comes first and is never hidden; a void one isn't listed", () => {
    const many = Array.from({ length: PAID_PAGE + 5 }, (_, i) => paid(`2027-02-${String((i % 28) + 1).padStart(2, "0")}`));
    const page = moneyPage(list(...many, raw({ state: "overpaid", number: 7, balance_cents: 0, last_received_on: "2026-01-01" }), raw({ state: "void", balance_cents: 0 })), null, 1);
    expect(page.rows[0]).toMatchObject({ number: 7, tag: { label: "Overpaid", tone: "alert" } });
    expect([page.total, page.rows.length, page.hidden]).toEqual([PAID_PAGE + 6, PAID_PAGE + 1, 5]);
    expect(page.counts.paid).toBe(PAID_PAGE + 6);
  });

  it("paid shows the newest money first, fifty at a time, and never hides anything unpaid", () => {
    const many = Array.from({ length: PAID_PAGE * 2 + 1 }, (_, i) => paid("2027-01-01", { number: 2000 + i }));
    const late = Array.from({ length: PAID_PAGE + 10 }, () => raw({ state: "overdue", due_on: "2027-03-01" }));
    const all = list(...many, paid("2027-02-01", { number: 1 }), ...late);
    const first = moneyPage(all, "paid", 1);
    expect(first.rows.slice(0, 3).map((r) => r.number)).toEqual([1, 2000 + PAID_PAGE * 2, 1999 + PAID_PAGE * 2]);
    expect([first.rows.length, first.hidden]).toEqual([PAID_PAGE, PAID_PAGE + 2]);
    expect(moneyPage(all, "paid", 3)).toMatchObject({ hidden: 0 });
    expect(moneyPage(all, "overdue", 1)).toMatchObject({ hidden: 0, counts: { overdue: PAID_PAGE + 10 } });
  });

  it("says how late the oldest is, and what a refund leaves", () => {
    const page = moneyPage(
      list(raw({ state: "overdue", due_on: "2027-02-24" }), raw({ state: "overdue", due_on: "2027-03-01" }), paid("2027-03-02", { state: "refunded", refunded_cents: 5000 }), paid("2027-03-01", { state: "refunded", refunded_cents: 100000 })),
      null,
      1,
    );
    expect(moneyLines(page).overdue).toBe("2 of them, the oldest 8 days late");
    expect(page.rows.map((r) => r.tag.label)).toEqual(["Overdue 8 days", "Overdue 3 days", "Paid Mar 2", "Refunded"]);
  });

  it("an invoice part paid before its contract was cancelled is settled: nobody owes the rest", () => {
    const page = moneyPage(list(raw({ state: "part_paid", paid_cents: 30000, balance_cents: 0, last_received_on: "2027-03-01" }), raw()), null, 1);
    expect(page.owed).toEqual({ cents: 100000, count: 1 });
    expect(page.counts).toMatchObject({ open: 1, paid: 1 });
    expect(page.rows.map((r) => r.tag.label)).toEqual(["Due today", "Part paid"]);
  });

  it("days late are calendar days, across the clock change", () => {
    const page = moneyPage(shapeMoneyList({ today: "2027-03-15", invoices: [raw({ state: "overdue", due_on: "2027-03-13" })] }), null, 1);
    expect(page.overdue.days).toBe(2);
  });

  it("an empty company has nothing owed, in words", () => {
    const page = moneyPage(list(), null, 1);
    expect(page).toMatchObject({ total: 0, rows: [], hidden: 0 });
    expect(moneyLines(page)).toEqual({ owed: "Nothing sent and unpaid", overdue: "Nothing late", processing: "Nothing clearing", review: "Nothing waiting" });
  });

  it("refuses an answer it doesn't know", () => {
    expect(() => list(raw({ state: "lost" }))).toThrow();
    expect(() => list(raw({ balance_cents: "100" }))).toThrow();
    expect(() => list(raw({ homeowners: [1] }))).toThrow();
  });
});
