import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { contractPdfText, describeBrowser, renderContractPdf, type ContractPdfSigner } from "~/lib/contract-pdf.server";
import { shapeContractView } from "~/lib/contracts";
import { printableModel, unprintableCharacters, type PdfBrand } from "~/lib/proposal-pdf.server";
import { rawContract } from "./support/contract-fixture";
import { raw as rawProposal } from "./support/proposal-fixture";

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
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36";
const WINDOWS_EDGE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0";

const sam: ContractPdfSigner = {
  name: "Sam Miller", email: "sam.miller@example.com", role: "homeowner", method: "drawn", typedName: "Sam Miller",
  drawing: "M20 70L60 30L90 78M140 74L290 62", initials: { t1: "SM", t2: "SM", t3: "SM", warranty: "SM" }, signedAt: "2026-12-20T02:40:05Z", ip: "198.51.100.7", userAgent: ANDROID,
};
const dana: ContractPdfSigner = {
  name: "Dana Miller", email: "dana.miller@example.com", role: "homeowner", method: "typed", typedName: "Dana R. Miller",
  drawing: null, initials: { t1: "DM", t2: "DM", t3: "DRM", warranty: "DM" }, signedAt: "2026-12-20T01:12:41Z", ip: "203.0.113.24", userAgent: IPHONE,
};
const john: ContractPdfSigner = {
  name: "John Osborn", email: null, role: "owner", method: "typed", typedName: "John Osborn",
  drawing: null, initials: {}, signedAt: "2026-12-20T14:03:17Z", ip: null, userAgent: null,
};
const view = () => shapeContractView(rawContract());
const sent = { templateNumber: 3, signing: null };
// Signed order isn't party order: the document must still name Dana first.
const executed = { templateNumber: 3, signing: { signers: [sam, dana, john] } };
const SHA = "5f2c8d4e1b9a7c3f60e2d815ab4c9f71e03d6b28c4a5f9170d2e6b83a1c4a91e";

describe("the contract PDF as sent (locked mockup Pdf.dc.html)", () => {
  it("is a PDF with the brand fonts embedded", async () => {
    const text = Buffer.from(await renderContractPdf(view(), brand, sent)).toString("latin1");
    expect(text.slice(0, 5)).toBe("%PDF-");
    for (const font of ["PlayfairDisplay", "HankenGrotesk", "ChakraPetch"]) expect(text).toContain(font);
  });

  it("draws the parties, the work, the price, every payment, the dates and every term", () => {
    const lines = contractPdfText(view(), brand, sent);
    for (const expected of [
      "Home improvement contract", "Kitchen remodel", "418 Walnut St, Carlisle PA",
      "Revision", "1", "Sent", "Dec 19, 2026", "Template", "v3",
      "Osborn Renovations LLC", "PA HIC PA000000", "Insured by Keystone Mutual, policy KM-1",
      "Dana Miller · dana.miller@example.com", "Sam Miller · sam.miller@example.com",
      "Cabinets · Better", "$11,950.00", "Countertops · Better", "$5,280.00", "Flooring · Standard", "$3,250.00",
      "Contract price (fixed; changes by signed change order)", "$20,480.00", "Not included", "Moving appliances out.",
      "Deposit", "On signing", "Cabinets installed", "Cabinets set and level", "Completion", "Mar 26, 2027",
      "Work starts about Feb 8, 2027 and finishes about Mar 26, 2027.", "Plumbing by Keystone Plumbing.", "Due on receipt.",
      "1 · Scope of work", "Scope text.", "2 · Changes to the work", "Changes text.", "3 · Payment and late payment", "Payment text.",
      "4 · Warranty", "One year on workmanship.", "Maple shaker cabinets with soft-close doors and drawers", "Quartz countertops", "Luxury vinyl plank flooring",
      "Kitchen remodel · revision 1",
    ]) {
      expect(lines, expected).toContain(expected);
    }
    expect(lines.filter((l) => l === "$6,826.67")).toHaveLength(2);
    expect(lines).toContain("$6,826.66");
  });

  it("has an empty initial block on each marked section and an empty signature block per signer", () => {
    const lines = contractPdfText(view(), brand, sent);
    expect(lines.filter((l) => l === "Initials")).toHaveLength(4);
    expect(lines).toContain("Signatures");
    for (const block of ["Dana Miller · homeowner", "Sam Miller · homeowner", "Owner · for Osborn Renovations LLC"]) expect(lines).toContain(block);
    expect(lines.join("\n")).not.toMatch(/Typed|Drawn|Signing record|SHA-256|5f2c8d4e/);
  });

  it("carries no cost or markup", () => {
    for (const doc of [sent, executed]) expect(contractPdfText(view(), brand, doc).join("\n")).not.toMatch(/\bcost|markup|margin|overhead/i);
  });

  it("lists every line with its price when the proposal did", () => {
    const p = rawProposal("line_items") as { sections: { recommended_option_id: string; options: { id: string }[] }[] };
    const sections = p.sections.map((s) => ({ ...s, options: s.options.slice(0, 1), recommended_option_id: s.options[0]?.id }));
    const lines = contractPdfText(shapeContractView({ ...rawContract(), price_view: "line_items", sections }), brand, sent);
    expect(lines).toContain("What's included");
    expect(lines.some((l) => /^\d+(\.\d+)? (each|hour|sq ft|linear ft)/.test(l))).toBe(true);
  });

  it("a contract sent before 0045 keeps its warranty as it was sent, with no initials", () => {
    const raw = rawContract();
    const terms = (raw.terms as { key: string }[]).filter((t) => t.key !== "warranty");
    const lines = contractPdfText(shapeContractView({ ...raw, terms, warranty_terms: "One year on workmanship." }), brand, sent);
    expect(lines[lines.indexOf("4 · Warranty") + 1]).toBe("One year on workmanship.");
  });

  it("leaves out what isn't on this contract", () => {
    const raw = rawContract();
    const parties = raw.parties as { company: Record<string, unknown> };
    const terms = (raw.terms as { key: string }[]).filter((t) => t.key !== "warranty");
    const bare = shapeContractView({
      ...raw, address: null, exclusions: null, start_on: null, finish_on: null, trade_partners: [], terms, payment_terms: null,
      parties: { ...parties, company: { ...parties.company, insurer: null, identifiers: [] } },
    });
    const text = contractPdfText(bare, { ...brand, phone: null, email: null, addressLines: [] }, sent).join("\n");
    expect(text).not.toMatch(/null|undefined|Not included|Insured|Work starts|Warranty|Plumbing/);
    const startOnly = contractPdfText(shapeContractView({ ...raw, finish_on: null }), brand, sent);
    expect(startOnly).toContain("Work starts about Feb 8, 2027.");
  });
});

describe("page breaks", () => {
  /** How many runs of text the first page draws, read from the PDF's own page contents. */
  async function firstPageRuns(lines: number): Promise<number> {
    const text = Array.from({ length: lines }, (_, i) => `line ${String(i)}`).join("\n");
    const terms = [{ key: "t1", title: "A", text, initial: true }, { key: "t2", title: "B", text: "some words of contract text ".repeat(60), initial: true }];
    const pdf = Buffer.from(await renderContractPdf(shapeContractView({ ...rawContract(), terms }), brand, sent));
    for (let at = pdf.indexOf("stream\n"); at !== -1; at = pdf.indexOf("stream\n", at + 7)) {
      if (pdf.subarray(at - 3, at).toString() === "end") continue;
      let content: string;
      try {
        content = inflateSync(pdf.subarray(at + 7, pdf.indexOf("endstream", at))).toString("latin1");
      } catch {
        continue; // Not compressed page contents.
      }
      if (content.includes("BT\n")) return (content.match(/TJ/g) ?? []).length;
    }
    throw new Error("The PDF has no page with text.");
  }

  it("a long term that fits to the page's last line stays under its heading", async () => {
    // Twelve lines reach the last line of page one; with a gap below them the whole text used to leave its heading.
    expect(await firstPageRuns(12)).toBe((await firstPageRuns(11)) + 1);
  });
});

describe("the executed contract PDF (locked mockup SigningRecord.dc.html)", () => {
  it("fills each homeowner's initials in the order the contract names them", () => {
    const lines = contractPdfText(view(), brand, executed);
    const at = lines.indexOf("3 · Payment and late payment");
    expect(lines.slice(at + 1, at + 4)).toEqual(["Initials", "DRM", "SM"]);
  });

  it("shows each signature and the signing record in the company's timezone, with the sent fingerprint", () => {
    const lines = contractPdfText(view(), brand, executed);
    for (const expected of [
      "Signatures and signing record", "Executed Dec 20, 2026", "9:03 AM Eastern",
      "Dana R. Miller", "Dana Miller · homeowner", "Typed · Dec 19, 8:12 PM",
      "Sam Miller · homeowner", "Drawn · Dec 19, 9:40 PM",
      "John Osborn · for Osborn Renovations LLC", "Typed · Dec 20, 9:03 AM",
      "DM · § 1, § 2, § 4", "DRM · § 3", "SM · § 1, § 2, § 3, § 4", "Dec 19, 2026 8:12:41 PM", "203.0.113.24", "Safari on iPhone", "Chrome on Android", "Not recorded",
      SHA, "Kitchen remodel · revision 1 · executed",
    ]) {
      expect(lines, expected).toContain(expected);
    }
    expect(lines.join("\n")).toContain("Times are Eastern.");
    expect(lines.indexOf("Dana Miller · homeowner")).toBeLessThan(lines.indexOf("Sam Miller · homeowner"));
  });

  it("keeps the contract itself word for word as it was sent", () => {
    const until = (lines: string[], end: string) => lines.slice(0, lines.indexOf(end)).filter((l) => !/^(DM|DRM|SM)$/.test(l));
    expect(until(contractPdfText(view(), brand, executed), "Signatures and signing record")).toEqual(until(contractPdfText(view(), brand, sent), "Signatures"));
  });

  it("gives the same text for the same contract", () => {
    expect(contractPdfText(view(), brand, executed)).toEqual(contractPdfText(view(), brand, executed));
  });

  it("still renders when a drawing can't be read, and says it is on record", async () => {
    const doc = { templateNumber: 3, signing: { signers: [{ ...sam, drawing: "zzz" }, dana, john] } };
    expect(contractPdfText(view(), brand, doc)).toContain("Drawn signature on record");
    expect(Buffer.from(await renderContractPdf(view(), brand, doc)).subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("refuses to print an executed copy that is missing a signer", () => {
    expect(() => contractPdfText(view(), brand, { templateNumber: 3, signing: { signers: [dana, john] } })).toThrow(/Sam Miller/);
    expect(() => contractPdfText(view(), brand, { templateNumber: 3, signing: { signers: [dana, sam] } })).toThrow(/owner/);
  });
});

describe("symbols (Chris, 26 Dec 2026: they never stop a contract from sending)", () => {
  const withText = (text: string) => shapeContractView({ ...rawContract(), terms: [{ key: "t1", title: "Scope ☐", text, initial: false }] });
  const fontsIn = (pdf: Uint8Array) => Buffer.from(pdf).toString("latin1");

  it("prints names, punctuation, spacing and the symbols people paste in", async () => {
    expect(
      await unprintableCharacters(["José Łukasz Nuñez", "“as described” — § 517.7 • ½ × 2 … ™", "a\u00a0b\tc\nd\u202fe\u2011f", "≤ ≥ ≈ ≠ ± → ← ☐ ☑ ☒ ✓ ✔ ✗ ■ □ ● ★ ⚠\ufe0f Ω ′ ″ ⅓ ⅔ № ℃"]),
    ).toEqual([]);
  });
  it("draws them from the symbol fonts", async () => {
    const pdf = fontsIn(await renderContractPdf(withText("Finish in ≤ 3 days ☐ yes ☐ no"), brand, sent));
    expect(pdf).toContain("NotoSansMath");
    expect(pdf).toContain("NotoSansSymbols2");
  });
  it("prints ? for anything still missing, and sends all the same", async () => {
    expect(await unprintableCharacters(["工 and 😀", "工"])).toEqual(["工", "😀"]);
    expect(await printableModel({ a: ["工 ok"], b: null, c: 3 })).toEqual({ a: ["? ok"], b: null, c: 3 });
    const doc = { templateNumber: 3, signing: { signers: [sam, { ...dana, typedName: "Dana 工", userAgent: "工" }, john] } };
    for (const state of [sent, doc]) expect(fontsIn(await renderContractPdf(withText("工 😀"), brand, state)).slice(0, 5)).toBe("%PDF-");
  });
});

describe("describeBrowser", () => {
  it("names the browser and device, and falls back to what was recorded", () => {
    expect(describeBrowser(IPHONE)).toBe("Safari on iPhone");
    expect(describeBrowser(ANDROID)).toBe("Chrome on Android");
    expect(describeBrowser(WINDOWS_EDGE)).toBe("Edge on Windows");
    expect(describeBrowser("curl/8.9")).toBe("curl/8.9");
    expect(describeBrowser(null)).toBeNull();
  });
});
