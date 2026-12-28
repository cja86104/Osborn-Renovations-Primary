import { describe, expect, it } from "vitest";
import { shapeInvoiceView, whyDue } from "~/lib/payments";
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
