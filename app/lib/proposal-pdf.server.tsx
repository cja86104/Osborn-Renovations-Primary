/**
 * The proposal PDF (Phase 3B; locked mockup docs/design/2026-12-15-phase-3b-mockups/Pdf.dc.html), drawn with
 * React-PDF on the server and stored when a proposal is sent. Navy ink on cream paper: the ink comes from the brand
 * primary (brandShades), lines and highlights from the brand accent (accentOnLight); only the paper is fixed.
 *
 * The page is drawn from one model (proposalPdfModel), and proposalPdfText lists the strings it draws in order, so
 * the tests can check the PDF's content against the proposal page's data. Never a cost, markup or margin: the
 * ProposalView it reads has none.
 */
import { Document, Font, Image, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import chakraPetch from "@fontsource/chakra-petch/files/chakra-petch-latin-500-normal.woff?inline";
import chakraPetchExt from "@fontsource/chakra-petch/files/chakra-petch-latin-ext-500-normal.woff?inline";
import hankenGrotesk from "@fontsource/hanken-grotesk/files/hanken-grotesk-latin-400-normal.woff?inline";
import hankenGroteskSemibold from "@fontsource/hanken-grotesk/files/hanken-grotesk-latin-600-normal.woff?inline";
import hankenGroteskExt from "@fontsource/hanken-grotesk/files/hanken-grotesk-latin-ext-400-normal.woff?inline";
import hankenGroteskExtSemibold from "@fontsource/hanken-grotesk/files/hanken-grotesk-latin-ext-600-normal.woff?inline";
import instrumentSerifItalic from "@fontsource/instrument-serif/files/instrument-serif-latin-400-italic.woff?inline";
import instrumentSerifExtItalic from "@fontsource/instrument-serif/files/instrument-serif-latin-ext-400-italic.woff?inline";
import playfairDisplay from "@fontsource/playfair-display/files/playfair-display-latin-600-normal.woff?inline";
import playfairDisplayExt from "@fontsource/playfair-display/files/playfair-display-latin-ext-600-normal.woff?inline";
import notoSansMath from "~/assets/pdf-fonts/noto-sans-math-subset.woff?inline";
import notoSansSymbols from "~/assets/pdf-fonts/noto-sans-symbols-2-subset.woff?inline";
import { UNIT_LABELS } from "~/lib/estimate-math";
import { formatCents } from "~/lib/money";
import type { PriceView, ProposalOption, ProposalView } from "~/lib/proposals";
import { accentOnLight, brandShades } from "~/lib/theme/brand";

export type PdfBrand = {
  companyName: string;
  logo: { data: Uint8Array; format: "png" | "jpg" } | null;
  primary: string;
  secondary: string;
  phone: string | null;
  email: string | null;
  /** The company's address, one line each; empty when not set. */
  addressLines: string[];
  timezone: string;
};

/** The cream paper of the daylight family (app.css --color-paper) and its deeper tone for the recommended column. */
export const PAPER = "#F7F2EA";
const PAPER_DEEP = "#EFE6D6";

type Cell = { name: string; price: string; recommended: boolean };
type Fact = { label: string; body: string };
export type OptionScope = { items: string[]; rows: { description: string; qty: string; price: string }[] };
type DetailOption = { heading: string | null; price: string } & OptionScope;

export type PdfModel = {
  company: string;
  contact: string[];
  identifiers: string[];
  title: string;
  preparedFor: string;
  meta: string[];
  table: { section: string; cells: Cell[] }[];
  recommendedTotal: string;
  range: string | null;
  facts: Fact[];
  closing: string;
  details: { section: string; options: DetailOption[] }[];
  terms: Fact[];
  footer: string;
};

const CLOSING = "To accept, open this proposal in your homeowner portal, pick your options and tap Accept.";
const ALLOWANCE_NOTE = "Allowance amounts cover your selections; the difference is settled when you choose.";

function companyDate(day: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${day}T12:00:00Z`));
}

function instantDate(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: timezone, month: "long", day: "numeric", year: "numeric" }).format(new Date(iso));
}

const QTY = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

/** The letterhead's lines: the address, then phone and email; what isn't set is left out. */
export function contactLines(brand: PdfBrand): string[] {
  return [
    brand.addressLines.join(", "),
    [brand.phone, brand.email].filter((v): v is string => v !== null && v !== "").join(" · "),
  ].filter((line) => line !== "");
}

/** What an option includes, in the proposal's price view: its items, or every line with its price. */
export function optionScope(option: ProposalOption, priceView: PriceView): OptionScope {
  return {
    items:
      priceView === "option_totals"
        ? option.includes.map((i) => (i.allowanceCents === null ? i.description : `${i.description} · allowance ${formatCents(i.allowanceCents)}`))
        : [],
    rows:
      priceView === "line_items"
        ? (option.lines ?? []).map((l) => ({
            description: l.description,
            qty: `${QTY.format(l.qtyMilli / 1000)} ${UNIT_LABELS[l.unit]}`,
            price: formatCents(l.priceCents),
          }))
        : [],
  };
}

export function proposalPdfModel(view: ProposalView, brand: PdfBrand): PdfModel {
  const hasAllowance = view.sections.some((s) => s.options.some((o) => o.includes.some((i) => i.allowanceCents !== null)));
  const facts: Fact[] = [];
  if (view.paymentSchedule !== null) facts.push({ label: "Payment schedule", body: view.paymentSchedule });
  if (view.timing !== null) facts.push({ label: "Approximate start and length", body: view.timing });
  if (hasAllowance) facts.push({ label: "Allowances", body: ALLOWANCE_NOTE });
  if (view.exclusions !== null) facts.push({ label: "Not included", body: view.exclusions });
  const terms: Fact[] = [];
  if (view.warrantyTerms !== null) terms.push({ label: "Warranty", body: view.warrantyTerms });
  if (view.paymentTerms !== null) terms.push({ label: "Payment terms", body: view.paymentTerms });

  return {
    company: brand.companyName,
    contact: contactLines(brand),
    identifiers: view.identifiers.map((i) => `${i.label} ${i.value}`),
    title: view.title,
    preparedFor: view.address === null ? `Prepared for ${view.customerName}` : `Prepared for ${view.customerName} · ${view.address}`,
    meta: [`Version ${String(view.versionNumber)}`, `Sent ${instantDate(view.sentAt, brand.timezone)}`, `Valid until ${companyDate(view.expiresOn)}`],
    table: view.sections.map((s) => ({
      section: s.name,
      cells: s.fixed
        ? [{ name: "Included", price: formatCents(s.options[0]?.priceCents ?? 0), recommended: false }]
        : s.options.map((o) => ({
            name: o.id === s.recommendedOptionId ? `${o.name} · recommended` : o.name,
            price: formatCents(o.priceCents),
            recommended: o.id === s.recommendedOptionId,
          })),
    })),
    recommendedTotal: formatCents(view.recommendedTotalCents),
    range:
      view.lowTotalCents === view.highTotalCents
        ? null
        : `With other choices, from ${formatCents(view.lowTotalCents)} to ${formatCents(view.highTotalCents)}`,
    facts,
    closing: CLOSING,
    details: view.sections.map((s) => ({
      section: s.name,
      options: s.options.map((o) => ({
        heading: s.fixed ? null : o.name,
        price: formatCents(o.priceCents),
        ...optionScope(o, view.priceView),
      })),
    })),
    terms,
    footer: `${brand.companyName} · Proposal for ${view.customerName} · Version ${String(view.versionNumber)}`,
  };
}

/** Every string the PDF draws, in the order it draws them (page numbers aside). */
export function proposalPdfText(view: ProposalView, brand: PdfBrand): string[] {
  const m = proposalPdfModel(view, brand);
  const out: string[] = [m.company, ...m.contact, ...m.identifiers, "Proposal", m.title, m.preparedFor, ...m.meta];
  out.push("Your options · pick one in each section");
  for (const row of m.table) {
    out.push(row.section);
    for (const cell of row.cells) out.push(cell.name, cell.price);
  }
  out.push("Recommended total", m.recommendedTotal);
  if (m.range !== null) out.push(m.range);
  for (const f of m.facts) out.push(f.label, f.body);
  out.push(m.closing, "What each option includes");
  for (const d of m.details) {
    out.push(d.section);
    for (const o of d.options) {
      if (o.heading !== null) out.push(o.heading);
      out.push(o.price, ...o.items);
      for (const r of o.rows) out.push(r.description, r.qty, r.price);
    }
  }
  for (const t of m.terms) out.push(t.label, t.body);
  out.push(m.footer);
  return out;
}

/**
 * Each family, then where its missing characters come from: the font files are split, and a character in none of the
 * listed files is drawn as some other letter, never as a blank (Łukasz printed as Aukasz before the Ext files, "≤ 3"
 * as "d3" before the symbol fonts, app/assets/pdf-fonts).
 */
const TEXT_FONTS = ["Hanken Grotesk", "Hanken Grotesk Ext", "Noto Sans Math", "Noto Sans Symbols 2"];
export const FONTS = {
  text: TEXT_FONTS,
  heading: ["Playfair Display", "Playfair Display Ext", ...TEXT_FONTS],
  figures: ["Chakra Petch", "Chakra Petch Ext", ...TEXT_FONTS],
  signature: ["Instrument Serif", "Instrument Serif Ext", "Signature Text", "Signature Text Ext", "Signature Math", "Signature Symbols"],
};

let fontsRegistered = false;
/** The brand fonts for every PDF the app draws (the italic is for typed signatures). */
export function registerFonts(): void {
  if (fontsRegistered) return;
  Font.register({ family: "Playfair Display", src: playfairDisplay, fontWeight: 600 });
  Font.register({ family: "Playfair Display Ext", src: playfairDisplayExt, fontWeight: 600 });
  // Static Hanken Grotesk files: fontkit can't subset the variable WOFF2 the app's pages use.
  Font.register({ family: "Hanken Grotesk", fonts: [{ src: hankenGrotesk, fontWeight: 400 }, { src: hankenGroteskSemibold, fontWeight: 600 }] });
  Font.register({ family: "Hanken Grotesk Ext", fonts: [{ src: hankenGroteskExt, fontWeight: 400 }, { src: hankenGroteskExtSemibold, fontWeight: 600 }] });
  Font.register({ family: "Chakra Petch", src: chakraPetch, fontWeight: 500 });
  Font.register({ family: "Chakra Petch Ext", src: chakraPetchExt, fontWeight: 500 });
  Font.register({ family: "Instrument Serif", src: instrumentSerifItalic, fontStyle: "italic" });
  Font.register({ family: "Instrument Serif Ext", src: instrumentSerifExtItalic, fontStyle: "italic" });
  Font.register({ family: "Noto Sans Math", src: notoSansMath });
  Font.register({ family: "Noto Sans Symbols 2", src: notoSansSymbols });
  // An italic text falls back only to fonts registered as italic, so the text fonts are registered as such too.
  Font.register({ family: "Signature Text", src: hankenGrotesk, fontStyle: "italic" });
  Font.register({ family: "Signature Text Ext", src: hankenGroteskExt, fontStyle: "italic" });
  Font.register({ family: "Signature Math", src: notoSansMath, fontStyle: "italic" });
  Font.register({ family: "Signature Symbols", src: notoSansSymbols, fontStyle: "italic" });
  // Words are never split with a hyphen.
  Font.registerHyphenationCallback((word) => [word]);
  fontsRegistered = true;
}

/** Characters written out because no font here has them. */
const WRITTEN_OUT: Record<string, string> = { "⅓": "1/3", "⅔": "2/3", "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8", "№": "No.", "℃": "°C", "℉": "°F" };

/** The same text with spaces, hyphens, accents and small fractions in the forms the fonts have. */
export function printableText(text: string): string {
  return text
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/[\t\u2000-\u200a\u202f\u205f\u3000]/g, " ")
    .replace(/[\u2010\u2011]/g, "-")
    .replace(/[\u00ad\u200b-\u200f\u2060\ufeff]|\ufe0e|\ufe0f/g, "")
    .replace(/[⅓⅔⅛⅜⅝⅞№℃℉]/g, (c) => WRITTEN_OUT[c] ?? c);
}

/** The characters in these texts that the brand fonts have no glyph for, each once, in the order met. */
export async function unprintableCharacters(texts: string[]): Promise<string[]> {
  registerFonts();
  const files = await Promise.all(
    TEXT_FONTS.map(async (fontFamily) => {
      const descriptor = { fontFamily, fontWeight: 400 };
      await Font.load(descriptor);
      return Font.getFont(descriptor).data;
    }),
  );
  const missing = new Set<string>();
  for (const char of texts.flatMap((t) => Array.from(printableText(t)))) {
    if (char !== "\n" && !files.some((f) => f?.hasGlyphForCodePoint(char.codePointAt(0) ?? 0) === true)) missing.add(char);
  }
  return [...missing];
}

/** The same value with every text in it changed. */
export function mapTexts<T>(value: T, change: (text: string) => string): T {
  if (typeof value === "string") return change(value) as T;
  if (Array.isArray(value)) return value.map((v: unknown) => mapTexts(v, change)) as T;
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]: [string, unknown]) => [k, mapTexts(v, change)])) as T;
  }
  return value;
}

/**
 * A PDF's model ready to draw. A character no font has (an emoji, Chinese) prints as "?", which can be seen, instead of
 * a wrong letter, which can't; it never stops a document from being made (Chris, 26 Dec 2026).
 */
export async function printableModel<T>(model: T): Promise<T> {
  const texts: string[] = [];
  mapTexts(model, (text) => {
    texts.push(text);
    return text;
  });
  const missing = await unprintableCharacters(texts);
  if (missing.length > 0) console.warn(`PDF: no font has ${missing.join(" ")}; printed as "?".`);
  return mapTexts(model, (text) => missing.reduce((t, c) => t.replaceAll(c, "?"), printableText(text)));
}

function ProposalDocument({ model, brand }: { model: PdfModel; brand: PdfBrand }) {
  const shades = brandShades(brand.primary);
  const accent = accentOnLight(brand.secondary);
  const s = StyleSheet.create({
    page: { backgroundColor: PAPER, color: shades.ink, fontFamily: FONTS.text, fontSize: 11, paddingTop: 40, paddingBottom: 56, paddingHorizontal: 46 },
    letterhead: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", borderBottomWidth: 1.5, borderBottomColor: shades.ink, paddingBottom: 10, marginBottom: 16 },
    company: { fontFamily: FONTS.heading, fontWeight: 600, fontSize: 20, letterSpacing: 2 },
    contact: { fontSize: 9.5, color: shades.inkMuted, textAlign: "right", lineHeight: 1.2 },
    hud: { fontFamily: FONTS.figures, fontWeight: 500, fontSize: 9, letterSpacing: 1.2, textTransform: "uppercase", color: shades.inkMuted },
    title: { fontFamily: FONTS.heading, fontWeight: 600, fontSize: 26, marginTop: 2 },
    head: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 16 },
    meta: { fontFamily: FONTS.figures, fontWeight: 500, fontSize: 9.5, textAlign: "right", lineHeight: 1.45 },
    row: { flexDirection: "row", borderBottomWidth: 0.75, borderBottomColor: accent, paddingVertical: 7 },
    section: { width: "34%", fontWeight: 600, paddingRight: 8 },
    cell: { flex: 1, paddingHorizontal: 6 },
    cellRecommended: { flex: 1, paddingHorizontal: 6, backgroundColor: PAPER_DEEP },
    money: { fontFamily: FONTS.figures, fontWeight: 500 },
    totalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: 10 },
    total: { fontFamily: FONTS.figures, fontWeight: 500, fontSize: 18 },
    range: { fontSize: 9.5, color: shades.inkMuted, textAlign: "right", marginTop: 2 },
    facts: { flexDirection: "row", flexWrap: "wrap", marginTop: 16 },
    fact: { width: "50%", paddingRight: 14, marginBottom: 12 },
    body: { lineHeight: 1.2 },
    closing: { fontSize: 10, color: shades.inkMuted, marginTop: 6, lineHeight: 1.2 },
    h2: { fontFamily: FONTS.heading, fontWeight: 600, fontSize: 18, marginBottom: 10 },
    detailSection: { marginBottom: 12 },
    detailHead: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 0.75, borderBottomColor: accent, paddingBottom: 3, marginTop: 6, marginBottom: 4 },
    item: { marginLeft: 8, marginBottom: 2, lineHeight: 1.2 },
    line: { flexDirection: "row", paddingVertical: 2, marginLeft: 8 },
    lineDescription: { flex: 1, paddingRight: 8 },
    lineQty: { width: 90, fontFamily: FONTS.figures, fontWeight: 500, fontSize: 9.5 },
    linePrice: { width: 80, textAlign: "right", fontFamily: FONTS.figures, fontWeight: 500 },
    footer: { position: "absolute", left: 46, right: 46, bottom: 26, flexDirection: "row", justifyContent: "space-between", fontFamily: FONTS.figures, fontWeight: 500, fontSize: 8.5, color: shades.inkMuted, borderTopWidth: 0.75, borderTopColor: accent, paddingTop: 6 },
    logo: { height: 36, objectFit: "contain" },
  });
  return (
    <Document title={`${model.title} · ${model.company}`} author={model.company}>
      <Page size="LETTER" style={s.page} wrap>
        <View style={s.letterhead} fixed>
          {brand.logo === null ? (
            <Text style={s.company}>{model.company}</Text>
          ) : (
            <View>
              <Image style={s.logo} src={{ data: Buffer.from(brand.logo.data), format: brand.logo.format }} />
              <Text style={{ ...s.hud, marginTop: 2 }}>{model.company}</Text>
            </View>
          )}
          <View>
            {model.contact.map((line) => (
              <Text key={line} style={s.contact}>
                {line}
              </Text>
            ))}
            {model.identifiers.map((line) => (
              <Text key={line} style={s.contact}>
                {line}
              </Text>
            ))}
          </View>
        </View>
        <View style={s.head}>
          <View style={{ maxWidth: "65%" }}>
            <Text style={s.hud}>Proposal</Text>
            <Text style={s.title}>{model.title}</Text>
            <Text>{model.preparedFor}</Text>
          </View>
          <View>
            {model.meta.map((line) => (
              <Text key={line} style={s.meta}>
                {line}
              </Text>
            ))}
          </View>
        </View>
        <Text style={{ ...s.hud, marginBottom: 4 }}>Your options · pick one in each section</Text>
        {model.table.map((row) => (
          <View key={row.section} style={s.row} wrap={false}>
            <Text style={s.section}>{row.section}</Text>
            {row.cells.map((cell) => (
              <View key={cell.name} style={cell.recommended ? s.cellRecommended : s.cell}>
                <Text>{cell.name}</Text>
                <Text style={s.money}>{cell.price}</Text>
              </View>
            ))}
          </View>
        ))}
        <View style={s.totalRow} wrap={false}>
          <Text style={{ fontWeight: 600 }}>Recommended total</Text>
          <Text style={s.total}>{model.recommendedTotal}</Text>
        </View>
        {model.range !== null && <Text style={s.range}>{model.range}</Text>}
        <View style={s.facts}>
          {model.facts.map((f) => (
            <View key={f.label} style={s.fact} wrap={false}>
              <Text style={s.hud}>{f.label}</Text>
              <Text style={s.body}>{f.body}</Text>
            </View>
          ))}
        </View>
        <Text style={s.closing}>{model.closing}</Text>

        <View break>
          <Text style={s.h2}>What each option includes</Text>
          {model.details.map((d) => (
            <View key={d.section} style={s.detailSection}>
              <Text style={{ fontWeight: 600, fontSize: 12.5 }}>{d.section}</Text>
              {d.options.map((o, index) => (
                <View key={`${d.section}-${String(index)}`} wrap={false}>
                  <View style={s.detailHead}>
                    {o.heading !== null ? <Text style={{ fontWeight: 600 }}>{o.heading}</Text> : <Text> </Text>}
                    <Text style={s.money}>{o.price}</Text>
                  </View>
                  {o.items.map((item, i) => (
                    <Text key={`i-${String(i)}`} style={s.item}>
                      {item}
                    </Text>
                  ))}
                  {o.rows.map((r, i) => (
                    <View key={`r-${String(i)}`} style={s.line}>
                      <Text style={s.lineDescription}>{r.description}</Text>
                      <Text style={s.lineQty}>{r.qty}</Text>
                      <Text style={s.linePrice}>{r.price}</Text>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          ))}
          {model.terms.map((t) => (
            <View key={t.label} style={{ marginTop: 10 }}>
              <Text style={s.hud}>{t.label}</Text>
              <Text style={s.body}>{t.body}</Text>
            </View>
          ))}
        </View>

        <View style={s.footer} fixed>
          <Text>{model.footer}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${String(pageNumber)} of ${String(totalPages)}`} />
        </View>
      </Page>
    </Document>
  );
}

/** The proposal as a PDF file. */
export async function renderProposalPdf(view: ProposalView, brand: PdfBrand): Promise<Uint8Array> {
  registerFonts();
  const model = await printableModel(proposalPdfModel(view, brand));
  const buffer = await renderToBuffer(<ProposalDocument model={model} brand={brand} />);
  return new Uint8Array(buffer);
}
