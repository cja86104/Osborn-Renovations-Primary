import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { QuickJobCard } from "~/components/jobs/QuickJobCard";
import { quickCardTexts, quickTag, shapeQuickCard } from "~/lib/quick-jobs";
import { quickJobSchema, totalText, whenInstant, whenSchema } from "~/lib/quick-jobs.server";
import { rawStaffPayment } from "./support/payments-card-fixture";
import { INVOICE, rawCardTotal, rawQuickCard } from "./support/quick-job-fixture";

// Pop-ups draw outside the page and only in a browser, so here they are drawn open and in place.
vi.mock("~/components/ui/dialog", () => {
  const part = ({ children }: { children?: ReactNode }) => createElement("div", null, children);
  return { Dialog: part, DialogClose: part, DialogContent: ({ children }: { children?: ReactNode }) => createElement("section", null, children), DialogDescription: part, DialogFooter: part, DialogTitle: part, DialogTrigger: part };
});

const ZONE = "America/New_York";
const html = (over: Record<string, unknown>, o: { isOwner?: boolean; paidAt?: string; complete?: boolean } = {}) => {
  const card = shapeQuickCard(rawQuickCard(over));
  const texts = quickCardTexts(card, ZONE, o.paidAt ?? null);
  const element = createElement(QuickJobCard, {
    card, texts, local: { day: "2027-03-04", time: "13:30" }, link: card.total === null ? null : "https://app.example.test/pay/k", jobStatus: "Scheduled",
    complete: o.complete ?? false, isOwner: o.isOwner ?? true, busy: false, message: null, refusal: () => null,
  });
  return renderToStaticMarkup(createElement(RouterProvider, { router: createMemoryRouter([{ path: "/", element }]) })).replaceAll("&#x27;", "'");
};
const card1 = rawStaffPayment({ method: "card", amount_cents: 18500, refundable_cents: 18500, fee_cents: 567, paid_by: null, received_on: "2027-03-04" });
const check = rawStaffPayment({ method: "check", amount_cents: 18500, refundable_cents: 18500, reference: "2214", fee_cents: null, paid_by: null, recorded_by: "Olive Office", received_on: "2027-03-04" });
const paid = (payment: Record<string, unknown>) => ({ total: rawCardTotal({ state: "paid", balance_cents: 0, paid_cents: 18500, payments: [payment] }) });

describe("amounts typed oddly", () => {
  it.each([["185", 18500], ["$1,185.5", 118550], [" 0.50 ", 50], ["999,999.99", 99999999]])("%s is read", (typed, cents) => {
    expect(totalText.parse(typed)).toBe(cents);
  });
  it.each(["185.555", "0.49", "-5", "", "1e3", "1,000,000"])("%j is refused", (typed) => {
    expect(totalText.safeParse(typed).success).toBe(false);
  });
});

describe("the New quick job form as it is posted", () => {
  const form = { name: " Leaking sink ", going: [], total: " " };
  it("an empty total means whoever goes types it; a wrong one is refused, not dropped", () => {
    expect(quickJobSchema.parse(form)).toEqual({ name: "Leaking sink", going: [], total: undefined });
    expect(quickJobSchema.safeParse({ ...form, total: "lots" }).error?.issues[0]?.path).toEqual(["total"]);
  });
  it("what's wrong is needed, up to 120 characters counted as Postgres counts them", () => {
    expect(quickJobSchema.safeParse({ ...form, name: "  " }).success).toBe(false);
    expect(quickJobSchema.safeParse({ ...form, name: "🔧".repeat(120) }).success).toBe(true);
    expect(quickJobSchema.safeParse({ ...form, name: "x".repeat(121) }).success).toBe(false);
  });
  it("day and time are the company's, in winter and summer; an empty one is refused", () => {
    expect(Date.parse(whenInstant({ day: "2027-03-04", time: "13:30" }, ZONE))).toBe(Date.parse("2027-03-04T18:30:00Z"));
    expect(Date.parse(whenInstant({ day: "2027-07-04", time: "13:30" }, ZONE))).toBe(Date.parse("2027-07-04T17:30:00Z"));
    expect(whenSchema.safeParse({ day: "", time: "13:30" }).success).toBe(false);
    expect(whenSchema.safeParse({ day: "2027-03-04", time: "" }).success).toBe(false);
  });
});

describe("what the card says", () => {
  const tag = (over: Record<string, unknown>) => quickTag(shapeQuickCard(rawQuickCard(over)), "Scheduled").label;
  it("the tag follows the total, then the day", () => {
    expect(tag({ total: null })).toBe("Scheduled");
    expect(tag({ total: rawCardTotal({ state: "sent" }) })).toBe("Not paid");
    expect(tag({ today: "2027-03-05", total: rawCardTotal({ state: "overdue" }) })).toBe("Overdue 1 day");
    expect(tag({ today: "2027-03-07", total: rawCardTotal({ state: "overdue" }) })).toBe("Overdue 3 days");
    expect(tag({ called_off: { at: "2027-03-04T15:00:00+00:00", by: "Olive Office", reason: "Rosa fixed it" }, total: null })).toBe("Called off");
  });
  it("the words are in the company's time", () => {
    const texts = (over: Record<string, unknown>, at: string | null = null) => quickCardTexts(shapeQuickCard(rawQuickCard(over)), ZONE, at);
    expect(texts({}).when).toBe("Thu, Mar 4, 1:30 PM");
    expect(texts({}).set).toBe("Set by Marcus, 2:14 PM");
    expect(texts({ today: "2027-03-05" }).set).toBe("Set by Marcus, Mar 4, 2:14 PM");
    expect(texts(paid(card1), "2027-03-04T19:48:00Z").paid).toBe("Mar 4, 2:48 PM · card · Stripe fee $5.67");
    expect(texts(paid(check)).paid).toBe("Mar 4 · check 2214 · recorded by Olive Office");
    expect(texts({ called_off: { at: "2027-03-04T15:00:00+00:00", by: "Olive Office", reason: "Rosa fixed it." }, total: null }).calledOff).toBe("Rosa fixed it. Called off by Olive Office, Mar 4.");
  });
});

describe("the way to Take payment", () => {
  const link = (page: string) => /<a [^>]*href="\/office\/jobs\/3f1e2d3c-4b5a-4968-8778-695a4b3c2d1e\/pay"[^>]*>([^<]+)</.exec(page)?.[1];
  it("types the total or shows the code, and isn't there once nobody is standing in front of the customer", () => {
    expect(link(html({ total: null }))).toBe("Take payment");
    expect(link(html({}))).toBe("Show the code");
    expect(link(html({ today: "2027-03-05", total: rawCardTotal({ state: "overdue" }) }))).toBeUndefined();
    expect(link(html(paid(card1), { complete: true }))).toBeUndefined();
    expect(link(html({ called_off: { at: "2027-03-04T15:00:00+00:00", by: null, reason: "No answer" }, total: null }))).toBeUndefined();
  });
});

describe("what can be done on the card", () => {
  const intents = (page: string) => [...page.matchAll(/name="intent" value="([^"]+)"/g)].map((m) => m[1]);
  it("before a total: change the time or call it off", () => {
    const page = html({ total: null });
    expect(intents(page)).toEqual(["quick-move", "quick-call-off"]);
    expect(page).toContain("Marcus types it at the house");
    expect(page).toContain("Marcus is told. Call Rosa yourself: customers aren’t messaged.");
    expect(page).not.toContain("payment link stops working");
  });
  it("with nobody going, nobody is said to be told", () => {
    const page = html({ total: null, going: [] });
    expect(page).toContain("Whoever goes types it at the house");
    expect(page).not.toContain("is told");
  });
  it("unpaid: record, change the total, move, call off; changing it names the total it replaces", () => {
    const page = html({});
    expect(intents(page)).toEqual(["invoice-record", "quick-total", "quick-move", "quick-call-off"]);
    expect(page).toContain(`name="replaces" value="${INVOICE}"`);
    expect(page).toContain("$185.00");
  });
  it("with the payment on its way, nothing can be changed under it", () => {
    expect(intents(html({ total: rawCardTotal({ state: "processing", processing_cents: 18500, payments: [rawStaffPayment({ method: "card", status: "processing", received_on: null, refundable_cents: 0 })] }) }))).toEqual([]);
  });
  it("part paid: the rest can be recorded, but the total stays and it can't be called off", () => {
    const page = html({ total: rawCardTotal({ state: "part_paid", paid_cents: 10000, balance_cents: 8500, payments: [{ ...check, amount_cents: 10000, refundable_cents: 10000 }] }) });
    expect(page).toContain("Still to pay");
    expect(page).toContain("$85.00");
    expect(intents(page)).toEqual(expect.arrayContaining(["invoice-record", "payment-take-back"]));
    expect(intents(page)).not.toContain("quick-total");
    expect(intents(page)).not.toContain("quick-call-off");
  });
  it("paid by card: an owner refunds, office can't, and nobody takes it back", () => {
    expect(intents(html(paid(card1), { complete: true }))).toEqual(["payment-refund"]);
    expect(intents(html(paid(card1), { isOwner: false, complete: true }))).toEqual([]);
  });
  it("paid by check: either takes it back, an owner can refund it, each once", () => {
    expect(intents(html(paid(check), { complete: true }))).toEqual(["payment-refund", "payment-take-back"]);
    expect(intents(html(paid(check), { isOwner: false, complete: true }))).toEqual(["payment-take-back"]);
  });
  it("called off: only why", () => {
    const page = html({ called_off: { at: "2027-03-04T15:00:00+00:00", by: null, reason: "No answer" }, total: null });
    expect(intents(page)).toEqual([]);
    expect(page).toContain("No answer. Called off, Mar 4.");
  });
});
