import { describe, expect, it } from "vitest";
import { proposalPdfText, renderProposalPdf, type PdfBrand } from "~/lib/proposal-pdf.server";
import { shapeProposalView } from "~/lib/proposals";
import { raw } from "./support/proposal-fixture";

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

describe("the proposal PDF (locked mockup Pdf.dc.html)", () => {
  it("is a PDF with the brand fonts embedded", async () => {
    const bytes = await renderProposalPdf(shapeProposalView(raw("option_totals")), brand);
    const text = Buffer.from(bytes).toString("latin1");
    expect(text.slice(0, 5)).toBe("%PDF-");
    expect(text).toMatch(/PlayfairDisplay/);
    expect(text).toMatch(/HankenGrotesk/);
    expect(text).toMatch(/ChakraPetch/);
  });

  it("embeds the extended Latin letters a customer's name needs (was printed as another letter)", async () => {
    const bytes = await renderProposalPdf(shapeProposalView({ ...raw("option_totals"), customer_name: "Łukasz Nowak" }), brand);
    const fonts = (pdf: Uint8Array) => new Set(Buffer.from(pdf).toString("latin1").match(/\/FontName \/[A-Z]{6}\+\S+/g)).size;
    const plain = await renderProposalPdf(shapeProposalView(raw("option_totals")), brand);
    expect(fonts(bytes)).toBeGreaterThan(fonts(plain));
  });

  it("prints symbols such as ≤ and ☐ instead of another letter, and never fails on one it can't", async () => {
    const pdf = Buffer.from(await renderProposalPdf(shapeProposalView({ ...raw("option_totals"), timing: "≤ 3 days ☐ 工" }), brand)).toString("latin1");
    expect(pdf).toContain("NotoSansMath");
    expect(pdf).toContain("NotoSansSymbols2");
  });

  it("draws the sections, every option price, the totals, the schedule and the timing", () => {
    const lines = proposalPdfText(shapeProposalView(raw("option_totals")), brand);
    for (const expected of [
      "Osborn Renovations",
      "Kitchen remodel",
      "Prepared for Dana Miller · 418 Walnut St, Carlisle",
      "Version 2",
      "Sent December 16, 2026",
      "Valid until January 15, 2027",
      "Cabinets",
      "Countertops",
      "Demolition & haul-away",
      "$8,400.00",
      "$11,950.00",
      "$16,800.00",
      "$4,680.00",
      "Recommended total",
      "$20,480.00",
      "With other choices, from $15,450.00 to $27,550.00",
      "1/3 deposit at signing, 1/3 when cabinets are installed, 1/3 at completion.",
      "Start mid-February · about 4 weeks",
      "Appliances, plumbing fixtures.",
      "One year on workmanship.",
      "Due on receipt.",
      "PA HIC PA000000",
      "(717) 555-0100 · office@example.test",
      "12 Main St, Carlisle, PA 17013",
    ]) {
      expect(lines, expected).toContain(expected);
    }
    expect(lines.filter((l) => /cost|markup|margin|overhead/i.test(l))).toEqual([]);
  });

  it("marks the recommended option and lists what each option includes", () => {
    const lines = proposalPdfText(shapeProposalView(raw("option_totals")), brand);
    expect(lines).toContain("Better · recommended");
    expect(lines).toContain("Hardware allowance · allowance $290.00");
    expect(lines).not.toContain("Cabinet install");
  });

  it("lists every line with its price in the every-line view", () => {
    const lines = proposalPdfText(shapeProposalView(raw("line_items")), brand);
    expect(lines).toContain("Cabinet install");
    expect(lines).toContain("24 hour");
    expect(lines).toContain("Keep existing range hood");
    expect(lines).toContain("-$200.00");
  });

  it("leaves out what the company hasn't set", () => {
    const lines = proposalPdfText(shapeProposalView({ ...raw("option_totals"), payment_schedule: null, timing: null, warranty_terms: null, identifiers: [] }), {
      ...brand,
      phone: null,
      email: null,
      addressLines: [],
    });
    expect(lines.join("\n")).not.toMatch(/null|undefined|Not set/);
    expect(lines).not.toContain("Payment schedule");
    expect(lines).not.toContain("Warranty");
  });
});
