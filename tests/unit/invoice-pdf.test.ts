import { describe, expect, it } from "vitest";
import { invoicePdfText, renderInvoicePdf } from "~/lib/invoice-pdf.server";
import { shapeInvoiceView } from "~/lib/payments";
import { unprintableCharacters, type PdfBrand } from "~/lib/proposal-pdf.server";
import { rawInvoice } from "./support/invoice-fixture";

const brand: PdfBrand = {
  companyName: "Osborn Renovations",
  logo: null,
  primary: "#0F2340",
  secondary: "#C8A878",
  phone: "(717) 555-0100",
  email: "office@example.test",
  addressLines: ["12 Main St", "Carlisle, PA 17013"],
  timezone: "America/New_York",
};
const view = (over: Record<string, unknown> = {}) => shapeInvoiceView(rawInvoice(over));
const offline = { portalAddress: "app.example.test", online: false };
const online = { portalAddress: "app.example.test", online: true };

describe("the invoice PDF (locked mockup Pdf.dc.html)", () => {
  it("is one page, with the brand fonts embedded", async () => {
    const text = Buffer.from(await renderInvoicePdf(view(), brand, offline)).toString("latin1");
    expect(text.slice(0, 5)).toBe("%PDF-");
    for (const font of ["PlayfairDisplay", "HankenGrotesk", "ChakraPetch"]) expect(text).toContain(font);
    expect(text.match(/\/Type \/Page\b(?!s)/g)).toHaveLength(1);
  });

  it("names the invoice, the job, who is billed, what it is for, the amount and the due day", () => {
    const lines = invoicePdfText(view(), brand, offline);
    for (const expected of [
      "12 Main St, Carlisle, PA 17013", "(717) 555-0100 · office@example.test", "PA HIC PA000000",
      "Invoice 1004", "Cabinets installed", "Kitchen remodel · 418 Walnut St, Carlisle, PA",
      "Sent", "Due", "Mar 4, 2027", "Billed to", "Dana Miller and Sam Miller",
      "Payment 2 of 3: Cabinets installed", "Due at this stage: Cabinets set and level.",
      "Contract signed Dec 20, 2026, revision 1, price $20,480.00.", "Amount due", "How to pay",
      "Make it out to Osborn Renovations LLC and write invoice 1004 on it. Mail it to the address above or hand it to the office.",
    ]) {
      expect(lines, expected).toContain(expected);
    }
    expect(lines.filter((l) => l === "$6,826.67")).toHaveLength(2);
    expect(lines.join("\n")).not.toMatch(/\bfee\b|cost|markup|margin/i);
  });

  it("offers paying online only when it is possible", () => {
    const text = (pay: typeof online) => invoicePdfText(view(), brand, pay).join("\n");
    expect(text(online)).toContain("Open this invoice in your homeowner portal at app.example.test and tap Pay.");
    expect(text(offline)).not.toContain("tap Pay");
    expect(text(offline)).not.toMatch(/online/i);
  });

  it("asks for the check to be handed over when the company has no address set", () => {
    const lines = invoicePdfText(view(), { ...brand, addressLines: [] }, offline);
    expect(lines).toContain("Make it out to Osborn Renovations LLC and write invoice 1004 on it. Hand it to the office.");
  });

  it("leaves the address out when the job has none", () => {
    expect(invoicePdfText(view({ address: null }), brand, offline)).toContain("Kitchen remodel");
  });

  it("prints a name like Łukasz, and never stops for a symbol no font has", async () => {
    const names = ["Łukasz Żółć"];
    expect(await unprintableCharacters(invoicePdfText(view({ homeowners: names }), brand, offline))).toEqual([]);
    expect(invoicePdfText(view({ homeowners: names }), brand, offline)).toContain("Łukasz Żółć");
    expect((await renderInvoicePdf(view({ name: "Tile 🎉" }), brand, offline)).length).toBeGreaterThan(1000);
  });

  it("stays one page with the longest names a contract allows", async () => {
    const long = view({ name: "Cabinets ".repeat(13).trim(), stage: "Stage ".repeat(20).trim(), job_name: "Kitchen ".repeat(14).trim(), homeowners: Array.from({ length: 4 }, (_, i) => `Homeowner Number ${String(i)} With A Long Name`) });
    const text = Buffer.from(await renderInvoicePdf(long, brand, online)).toString("latin1");
    expect(text.match(/\/Type \/Page\b(?!s)/g)).toHaveLength(1);
  });
});
