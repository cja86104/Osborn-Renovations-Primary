import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { PaymentsCard } from "~/components/payments/PaymentsCard";
import { shapePaymentsCard } from "~/lib/payments";
import { rawCard, rawRow, rawStaffInvoice, rawStaffPayment } from "./support/payments-card-fixture";

// Pop-ups draw outside the page and only in a browser, so here they are drawn open and in place.
vi.mock("~/components/ui/dialog", () => {
  const part = ({ children }: { children?: ReactNode }) => createElement("div", null, children);
  return { Dialog: part, DialogClose: part, DialogContent: ({ children }: { children?: ReactNode }) => createElement("section", null, children), DialogDescription: part, DialogFooter: part, DialogTitle: part, DialogTrigger: part };
});

const html = (invoice: Record<string, unknown>, isOwner: boolean) =>
  renderToStaticMarkup(
    createElement(RouterProvider, {
      router: createMemoryRouter([
        { path: "/", element: createElement(PaymentsCard, { card: shapePaymentsCard(rawCard({ rows: [rawRow({ invoice: rawStaffInvoice(invoice) })] })), jobId: "j", isOwner, links: {}, busy: false, message: null, refusal: () => null }) },
      ]),
    }),
  ).replaceAll("&#x27;", "'");
const buttons = (page: string) => [...page.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]);
const check = rawStaffPayment({ method: "check", reference: "2214", fee_cents: null, paid_by: null, recorded_by: "Olive Office" });

describe("what each person can do on the Payments card", () => {
  it("only an owner has Refund; a check can be taken back by either", () => {
    const paid = { state: "paid", balance_cents: 0, payments: [check] };
    expect(buttons(html(paid, true))).toEqual(expect.arrayContaining(["Refund the check 2214", "Take back the check 2214"]));
    const office = html(paid, false);
    expect(buttons(office)).toContain("Take back the check 2214");
    expect(office).not.toContain('value="payment-refund"');
  });

  it("a payment made online is never taken back, and its refund says where the money goes", () => {
    const page = html({ state: "paid", balance_cents: 0, payments: [rawStaffPayment()] }, true);
    expect(page).not.toContain('value="payment-take-back"');
    expect(page).toContain("Goes back to Dana Miller’s bank account through Stripe");
    expect(page).toContain("doesn’t make this amount due again");
  });

  it("while a transfer is processing there is an explanation in place of the form, and no Void", () => {
    const page = html({ state: "processing", processing_cents: 100000, payments: [rawStaffPayment({ status: "processing", received_on: null, refundable_cents: 0 })] }, true);
    expect(page).toContain("Wait for the bank transfer");
    expect(page).not.toContain('value="invoice-record"');
    expect(page).not.toContain('value="payment-refund"');
    expect(buttons(page).filter((b) => b?.startsWith("Void"))).toEqual([]);
  });

  it("overpaid tells office an owner is needed, and gives an owner the refunds", () => {
    const over = { state: "overpaid", balance_cents: 0, overpaid_cents: 100000, payments: [rawStaffPayment(), { ...check, id: "4f1e2d3c-4b5a-4968-8778-695a4b3c2d1e" }] };
    const office = html(over, false);
    expect(office).toContain("An owner needs to refund this.");
    expect(buttons(office).filter((b) => b?.startsWith("Refund"))).toEqual([]);
    expect(buttons(html(over, true)).filter((b) => b?.startsWith("Refund"))).toEqual(["Refund the bank transfer", "Refund the check 2214"]);
  });
});
