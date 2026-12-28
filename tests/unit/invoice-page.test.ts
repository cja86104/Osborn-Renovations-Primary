import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { InvoicePay } from "~/components/payments/InvoicePay";
import { PortalPayments } from "~/components/payments/PortalPayments";
import { invoiceFace, shapeHomeownerInvoice, shapeMyPayments } from "~/lib/homeowner-payments";
import { rawHomeownerInvoice, rawMyPayments, rawPayment } from "./support/homeowner-payment-fixture";

const html = (element: React.ReactElement) => renderToStaticMarkup(createElement(RouterProvider, { router: createMemoryRouter([{ path: "/", element }]) }));
const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

function pay(over: Record<string, unknown> = {}, o: { back?: boolean; online?: boolean; phone?: string | null } = {}): string {
  const invoice = shapeHomeownerInvoice(rawHomeownerInvoice(over));
  const back = o.back ?? false;
  return html(createElement(InvoicePay, { invoice, face: invoiceFace(invoice, { back }), back, online: o.online ?? true, phone: o.phone === undefined ? "(717) 555-0142" : o.phone, error: null }));
}

describe("paying an invoice", () => {
  it("offers bank transfer first, then card, as plain buttons that post the way chosen", () => {
    const markup = pay();
    expect([...markup.matchAll(/<button[^>]* value="(\w+)"/g)].map((m) => m[1])).toEqual(["bank", "card"]);
    expect(markup).not.toContain('disabled=""');
    expect(text(markup)).toContain("$6,826.67");
  });

  it("over the card limit there is no card button, and it says why; with no limit set it says nothing about cards", () => {
    const over = pay({ card: { offered: false, limit_cents: 500000 } });
    expect(over).not.toContain('value="card"');
    expect(text(over)).toContain("Cards aren’t taken for payments over $5,000.00.");
    const off = pay({ card: { offered: false, limit_cents: null } });
    expect(off).not.toContain('value="card"');
    expect(text(off)).not.toContain("Cards");
  });

  it("with Stripe not connected it says how to pay by check, and has no way to pay online", () => {
    const markup = pay({}, { online: false });
    expect(markup).not.toContain("<form");
    expect(text(markup)).toContain("Pay by check to Osborn Renovations LLC with invoice 1004 written on it, or call the office at (717) 555-0142.");
    expect(text(pay({}, { online: false, phone: null }))).toContain("with invoice 1004 written on it.");
  });

  it("an amount Stripe can't take is paid by check", () => {
    const markup = pay({ balance_cents: 100_000_000 });
    expect(markup).not.toContain("<form");
    expect(text(markup)).toContain("This amount can’t be paid online.");
  });

  it("has no way to pay while confirming, on its way, paid or voided", () => {
    const settled = { payable: false, balance_cents: 0 };
    for (const markup of [
      pay({ payments: [rawPayment()] }, { back: true }),
      pay({ state: "processing", payable: false, payments: [rawPayment({ status: "processing" })] }),
      pay({ ...settled, state: "paid", payments: [rawPayment({ status: "succeeded", received_on: "2027-03-09" })] }),
      pay({ ...settled, state: "void", voided_on: "2027-03-05" }),
    ]) expect(markup).not.toContain("<form");
  });
});

describe("Payments on the portal home", () => {
  const panel = (over: Record<string, unknown>, online: boolean) => {
    const [contract] = shapeMyPayments([rawMyPayments(over)]);
    if (contract === undefined) throw new Error("no contract");
    return text(html(createElement(PortalPayments, { contract, online, named: false })));
  };

  it("shows paid to date, the next amount and the whole schedule", () => {
    const shown = panel({}, true);
    for (const words of ["Paid to date $6,826.67", "Due Mar 4 $6,826.67", "Paid Dec 28 by bank transfer", "View invoice and pay", "Completion", "Coming up", "Contract price $20,480.00"]) expect(shown).toContain(words);
  });

  it("offers no Pay while online payments aren't connected", () => {
    expect(panel({}, false)).not.toContain("and pay");
  });
});
