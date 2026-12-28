/**
 * The invoice PDF (Phase 5A spec §9; locked mockup docs/design/2026-12-28-phase-5a-mockups/Pdf.dc.html), drawn with
 * React-PDF on the server like the contract's, made when the invoice is sent and stored once. One page: it shows the
 * payment as billed, never later payments. Drawn from one model; invoicePdfText lists its strings in order for the tests.
 */
import { Document, Image, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { contractDay, nameList } from "~/lib/contracts";
import { formatCents } from "~/lib/money";
import { whyDue, type InvoiceView } from "~/lib/payments";
import { contactLines, FONTS, mapTexts, PAPER, printableModel, printableText, registerFonts, type PdfBrand } from "~/lib/proposal-pdf.server";
import { accentOnLight, brandShades } from "~/lib/theme/brand";

/** `online` while homeowners can pay through the portal; its address is this installation's own. */
export type InvoicePayWays = { portalAddress: string; online: boolean };

type InvoicePdfModel = {
  company: string;
  contact: string[];
  number: string;
  title: string;
  job: string;
  meta: { label: string; value: string }[];
  billedTo: string[];
  payment: string;
  why: string;
  contract: string;
  amount: string;
  ways: { label: string; text: string }[];
};

const LABELS = { billedTo: "Billed to", item: "For", amount: "Amount", due: "Amount due", ways: "How to pay", footer: "Payments received after this invoice was sent show in your portal." } as const;

function invoicePdfModel(view: InvoiceView, brand: PdfBrand, ways: InvoicePayWays): InvoicePdfModel {
  const number = String(view.number);
  const hand = brand.addressLines.length > 0 ? "Mail it to the address above or hand it to the office." : "Hand it to the office.";
  return mapTexts(
    {
      company: brand.companyName,
      contact: [...contactLines(brand), ...view.company.identifiers.map((i) => `${i.label} ${i.value}`)],
      number: `Invoice ${number}`,
      title: view.name,
      job: view.address === null ? view.jobName : `${view.jobName} · ${view.address}`,
      // An invoice is due the day it is sent.
      meta: [{ label: "Sent", value: contractDay(view.day) }, { label: "Due", value: contractDay(view.day) }],
      billedTo: [nameList(view.homeowners), ...(view.address === null ? [] : [view.address])],
      payment: `Payment ${String(view.place)} of ${String(view.of)}: ${view.name}`,
      why: whyDue(view),
      contract: `Contract signed ${contractDay(view.signedOn)}, revision ${String(view.revision)}, price ${formatCents(view.contractTotalCents)}.`,
      amount: formatCents(view.amountCents),
      ways: [
        ...(ways.online ? [{ label: "Online", text: `Open this invoice in your homeowner portal at ${ways.portalAddress} and tap Pay.` }] : []),
        { label: "By check", text: `Make it out to ${view.company.legalName} and write invoice ${number} on it. ${hand}` },
      ],
    },
    printableText,
  );
}

/** Every string the PDF draws, in the order it draws them (the page number aside). */
export function invoicePdfText(view: InvoiceView, brand: PdfBrand, ways: InvoicePayWays): string[] {
  const m = invoicePdfModel(view, brand, ways);
  return [
    m.company, ...m.contact, m.number, m.title, m.job, ...m.meta.flatMap((x) => [x.label, x.value]),
    LABELS.billedTo, ...m.billedTo, LABELS.item, LABELS.amount, m.payment, m.why, m.contract, m.amount,
    LABELS.due, m.amount, LABELS.ways, ...m.ways.flatMap((w) => [w.label, w.text]), LABELS.footer,
  ];
}

function InvoiceDocument({ model: m, brand }: { model: InvoicePdfModel; brand: PdfBrand }) {
  const shades = brandShades(brand.primary);
  const accent = accentOnLight(brand.secondary);
  // A payment's name can be 120 characters; a long one gets a smaller heading, so the invoice stays one page.
  const titleSize = Array.from(m.title).length > 48 ? 18 : 28;
  const inkRule = { borderBottomWidth: 0.75, borderBottomColor: shades.ink };
  const s = StyleSheet.create({
    page: { backgroundColor: PAPER, color: shades.ink, fontFamily: FONTS.text, fontSize: 12, lineHeight: 1.3, paddingTop: 40, paddingBottom: 60, paddingHorizontal: 46 },
    letterhead: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", borderBottomWidth: 1.5, borderBottomColor: shades.ink, paddingBottom: 12, marginBottom: 24 },
    company: { fontFamily: FONTS.heading, fontWeight: 600, fontSize: 20, lineHeight: 1.3, letterSpacing: 2 },
    logo: { height: 40, objectFit: "contain" },
    contact: { fontSize: 10, color: shades.inkMuted, textAlign: "right" },
    hud: { fontFamily: FONTS.figures, fontWeight: 500, fontSize: 9.5, letterSpacing: 1.1, textTransform: "uppercase", color: accent },
    head: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 24 },
    title: { fontFamily: FONTS.heading, fontWeight: 600, fontSize: titleSize, lineHeight: 1.15, marginTop: 3, marginBottom: 5 },
    metaRow: { flexDirection: "row", fontFamily: FONTS.figures, fontWeight: 500, fontSize: 11 },
    metaLabel: { width: 38, color: shades.inkMuted },
    billed: { marginBottom: 24 },
    row: { flexDirection: "row", paddingVertical: 8, paddingHorizontal: 3 },
    grow: { flex: 1, paddingRight: 14 },
    strong: { fontWeight: 600 },
    money: { fontFamily: FONTS.figures, fontWeight: 500, textAlign: "right" },
    dueRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", paddingTop: 12, paddingHorizontal: 3, marginBottom: 30 },
    h2: { fontFamily: FONTS.heading, fontWeight: 600, fontSize: 16, lineHeight: 1.25 },
    due: { fontFamily: FONTS.figures, fontWeight: 500, fontSize: 22, lineHeight: 1.1 },
    way: { marginTop: 7 },
    footer: { position: "absolute", left: 46, right: 46, bottom: 26, flexDirection: "row", justifyContent: "space-between", fontSize: 9.5, color: shades.inkMuted, borderTopWidth: 0.75, borderTopColor: accent, paddingTop: 7 },
  });
  return (
    <Document title={`${m.number} · ${m.company}`} author={m.company}>
      <Page size="LETTER" style={s.page} wrap>
        <View style={s.letterhead}>
          {brand.logo === null ? (
            <Text style={s.company}>{m.company}</Text>
          ) : (
            <View>
              <Image style={s.logo} src={{ data: Buffer.from(brand.logo.data), format: brand.logo.format }} />
              <Text style={{ ...s.hud, color: shades.inkMuted, marginTop: 2 }}>{m.company}</Text>
            </View>
          )}
          <View>
            {m.contact.map((line, i) => (
              <Text key={String(i)} style={s.contact}>
                {line}
              </Text>
            ))}
          </View>
        </View>

        <View style={s.head}>
          <View style={{ maxWidth: "72%" }}>
            <Text style={s.hud}>{m.number}</Text>
            <Text style={s.title}>{m.title}</Text>
            <Text>{m.job}</Text>
          </View>
          <View>
            {m.meta.map((x) => (
              <View key={x.label} style={s.metaRow}>
                <Text style={s.metaLabel}>{x.label}</Text>
                <Text>{x.value}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={s.billed}>
          <Text style={s.hud}>{LABELS.billedTo}</Text>
          {m.billedTo.map((line, i) => (
            <Text key={String(i)}>{line}</Text>
          ))}
        </View>

        <View style={{ ...s.row, ...inkRule, paddingVertical: 5 }}>
          <Text style={{ ...s.grow, ...s.strong }}>{LABELS.item}</Text>
          <Text style={s.strong}>{LABELS.amount}</Text>
        </View>
        <View style={{ ...s.row, ...inkRule }}>
          <View style={s.grow}>
            <Text style={s.strong}>{m.payment}</Text>
            <Text>{m.why}</Text>
            <Text>{m.contract}</Text>
          </View>
          <Text style={s.money}>{m.amount}</Text>
        </View>
        <View style={s.dueRow}>
          <Text style={s.h2}>{LABELS.due}</Text>
          <Text style={s.due}>{m.amount}</Text>
        </View>

        <Text style={s.h2}>{LABELS.ways}</Text>
        {m.ways.map((w) => (
          <View key={w.label} style={s.way}>
            <Text style={s.strong}>{w.label}</Text>
            <Text>{w.text}</Text>
          </View>
        ))}

        <View style={s.footer} fixed>
          <Text>{LABELS.footer}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${String(pageNumber)} of ${String(totalPages)}`} />
        </View>
      </Page>
    </Document>
  );
}

/** The invoice as a PDF file. */
export async function renderInvoicePdf(view: InvoiceView, brand: PdfBrand, ways: InvoicePayWays): Promise<Uint8Array> {
  registerFonts();
  const model = await printableModel(invoicePdfModel(view, brand, ways));
  return new Uint8Array(await renderToBuffer(<InvoiceDocument model={model} brand={brand} />));
}
