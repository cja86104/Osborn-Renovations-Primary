/**
 * The contract PDFs (Phase 4 spec §11; locked mockups docs/design/2026-12-17-phase-4-mockups/Pdf.dc.html and
 * SigningRecord.dc.html), drawn with React-PDF on the server like the proposal's. One document, two states:
 *
 * - as sent (`signing` null): the full contract with empty initial and signature blocks; its bytes are what every
 *   signer's fingerprint names;
 * - executed: the same contract with the initials filled in, then a page with the signatures and the signing record.
 *
 * The page is drawn from one model (contractPdfModel), and contractPdfText lists the strings it draws in order, so the
 * tests can check its content. Never a cost, markup or margin: the ContractView it reads has none.
 */
import { Fragment } from "react";
import { Document, Image, Page, Path, renderToBuffer, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import type { ContractView, PaymentRow } from "~/lib/contracts";
import { formatCents } from "~/lib/money";
import { contactLines, FONTS, optionScope, PAPER, printableText, registerFonts, unprintableCharacters, type OptionScope, type PdfBrand } from "~/lib/proposal-pdf.server";
import { fitSignature } from "~/lib/signature-path";
import { accentOnLight, brandShades } from "~/lib/theme/brand";

export type ContractPdfSigner = {
  name: string;
  /** Null for the owner. */
  email: string | null;
  role: "homeowner" | "owner";
  method: "typed" | "drawn";
  typedName: string;
  /** SVG path data, for a drawn signature. */
  drawing: string | null;
  /** By the term's key. */
  initials: Record<string, string>;
  signedAt: string;
  ip: string | null;
  userAgent: string | null;
};
export type ContractPdfState = { templateNumber: number; signing: { signers: ContractPdfSigner[] } | null };

const SIGNATURE_WIDTH = 150;
const SIGNATURE_HEIGHT = 42;
const UNREADABLE_DRAWING = "Drawn signature on record";

type SignatureBlock = { drawing: string | null; written: string | null; caption: string; when: string | null };
type RecordRow = { name: string; contact: string; initials: string[]; signed: string; from: string; device: string | null };
type Term = { heading: string; text: string; /** One per homeowner, empty until signed; null when not marked. */ initials: string[] | null };

export type ContractPdfModel = {
  company: string;
  contact: string[];
  title: string;
  address: string | null;
  meta: { label: string; value: string }[];
  contractor: string[];
  homeowners: string[];
  work: { name: string; price: string }[];
  total: string;
  exclusions: string | null;
  payments: { name: string; due: string; amount: string }[];
  notes: string[];
  terms: Term[];
  scope: ({ heading: string } & OptionScope)[];
  /** Empty blocks at the end of the contract as sent. */
  blanks: SignatureBlock[];
  record: { executed: string[]; signatures: SignatureBlock[]; rows: RecordRow[]; sha256: string; statement: string } | null;
  heading: string;
  footer: string;
};

function format(iso: string, timeZone: string, options: Intl.DateTimeFormatOptions): string {
  // Node puts a narrow no-break space before AM and PM; the brand fonts have no such glyph.
  return new Intl.DateTimeFormat("en-US", { timeZone, ...options }).format(new Date(iso)).replace(/\u202f/g, " ");
}
const DAY: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" };
const companyDay = (day: string) => format(`${day}T12:00:00Z`, "UTC", DAY);

/** "Eastern" for America/New_York; a zone with no such name keeps the one it has. */
function zoneName(iso: string, timeZone: string): string {
  const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longGeneric" }).formatToParts(new Date(iso)).find((p) => p.type === "timeZoneName");
  return (part?.value ?? timeZone).replace(/ Time$/, "");
}

const BROWSERS: [RegExp, string][] = [
  [/Edg(?:A|iOS)?\//, "Edge"],
  [/OPR\//, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];
const DEVICES: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/Macintosh/, "Mac"],
  [/CrOS/, "Chromebook"],
  [/Linux/, "Linux"],
];

/** "Safari on iPhone" from a browser's user agent; what was recorded, shortened, when it isn't one we know. */
export function describeBrowser(userAgent: string | null): string | null {
  if (userAgent === null) return null;
  const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1];
  const device = DEVICES.find(([pattern]) => pattern.test(userAgent))?.[1];
  return browser === undefined || device === undefined ? userAgent.slice(0, 80) : `${browser} on ${device}`;
}

function dueText(row: PaymentRow): string {
  if (row.dueKind === "on_date" && row.dueOn !== null) return companyDay(row.dueOn);
  if (row.dueKind === "at_stage" && row.stage !== null) return row.stage;
  return "On signing";
}

function datesNote(view: ContractView): string | null {
  const start = view.startOn === null ? null : `starts about ${companyDay(view.startOn)}`;
  const finish = view.finishOn === null ? null : `finishes about ${companyDay(view.finishOn)}`;
  return start === null && finish === null ? null : `Work ${[start, finish].filter((v) => v !== null).join(" and ")}.`;
}

/** The homeowners in the order the contract names them, then the owner; throws when anyone hasn't signed. */
function inPartyOrder(view: ContractView, signers: ContractPdfSigner[]): ContractPdfSigner[] {
  const homeowners = view.parties.homeowners.map((h) => {
    const signer = signers.find((s) => s.role === "homeowner" && s.email === h.email);
    if (signer === undefined) throw new Error(`The executed contract is missing ${h.name}'s signature.`);
    return signer;
  });
  const owner = signers.find((s) => s.role === "owner");
  if (owner === undefined) throw new Error("The executed contract is missing the owner's signature.");
  return [...homeowners, owner];
}

/** The same value with every text in it made printable (printableText). */
function printable<T>(value: T): T {
  if (typeof value === "string") return printableText(value) as T;
  if (Array.isArray(value)) return value.map((v: unknown) => printable(v)) as T;
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]: [string, unknown]) => [k, printable(v)])) as T;
  return value;
}

export function contractPdfModel(view: ContractView, brand: PdfBrand, state: ContractPdfState): ContractPdfModel {
  return printable(buildModel(view, brand, state));
}

function buildModel(view: ContractView, brand: PdfBrand, state: ContractPdfState): ContractPdfModel {
  const { company, homeowners } = view.parties;
  const zone = brand.timezone;
  const signed = state.signing === null ? null : inPartyOrder(view, state.signing.signers);
  const heading = `${view.title} · revision ${String(view.revision)}`;
  const terms = view.warrantyTerms === null ? view.terms : [...view.terms, { key: "warranty", title: "Warranty", text: view.warrantyTerms, initial: false }];
  const caption = (role: "homeowner" | "owner", name: string) => (role === "homeowner" ? `${name} · homeowner` : `${name} · for ${company.legalName}`);

  /** "DM · § 2, § 3": each different set of initials with the sections it is on. */
  const initialsOf = (signer: ContractPdfSigner): string[] => {
    const sections = new Map<string, string[]>();
    view.terms.forEach((t, i) => {
      const initials = t.initial ? signer.initials[t.key] : undefined;
      if (initials !== undefined) sections.set(initials, [...(sections.get(initials) ?? []), `§ ${String(i + 1)}`]);
    });
    return [...sections].map(([initials, marks]) => `${initials} · ${marks.join(", ")}`);
  };

  let record: ContractPdfModel["record"] = null;
  if (signed !== null) {
    const last = signed.reduce((latest, s) => (Date.parse(s.signedAt) > Date.parse(latest) ? s.signedAt : latest), signed[0]?.signedAt ?? view.sentAt);
    const zoneLabel = zoneName(last, zone);
    record = {
      executed: [`Executed ${format(last, zone, DAY)}`, `${format(last, zone, { hour: "numeric", minute: "2-digit" })} ${zoneLabel}`],
      signatures: signed.map((s) => {
        const drawing = s.method === "drawn" && s.drawing !== null ? fitSignature(s.drawing, SIGNATURE_WIDTH, SIGNATURE_HEIGHT) : null;
        return {
          drawing,
          written: s.method === "typed" ? s.typedName : drawing === null ? UNREADABLE_DRAWING : null,
          caption: caption(s.role, s.name),
          when: `${s.method === "typed" ? "Typed" : "Drawn"} · ${format(s.signedAt, zone, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`,
        };
      }),
      rows: signed.map((s) => ({
        name: s.name,
        contact: s.email ?? "owner",
        initials: initialsOf(s),
        signed: `${format(s.signedAt, zone, DAY)} ${format(s.signedAt, zone, { hour: "numeric", minute: "2-digit", second: "2-digit" })}`,
        from: s.ip ?? "Not recorded",
        device: describeBrowser(s.userAgent),
      })),
      sha256: view.sha256,
      statement: `Signed electronically through ${company.legalName}'s portal. Each homeowner signed in with a link emailed to the address shown. Times are ${zoneLabel}.`,
    };
  }

  return {
    company: brand.companyName,
    contact: [...contactLines(brand), ...company.identifiers.map((i) => `${i.label} ${i.value}`)],
    title: view.title,
    address: view.address,
    meta: [
      { label: "Revision", value: String(view.revision) },
      { label: "Sent", value: format(view.sentAt, zone, DAY) },
      { label: "Template", value: `v${String(state.templateNumber)}` },
    ],
    contractor: [
      company.legalName,
      ...company.identifiers.map((i) => `${i.label} ${i.value}`),
      ...(company.insurer === null ? [] : [`Insured by ${company.insurer.name}, policy ${company.insurer.policy}`]),
    ],
    homeowners: homeowners.map((h) => `${h.name} · ${h.email}`),
    work: view.sections.flatMap((s) => s.options.map((o) => ({ name: `${s.name} · ${o.name}`, price: formatCents(o.priceCents) }))),
    total: formatCents(view.totalCents),
    exclusions: view.exclusions,
    payments: view.schedule.map((r) => ({ name: r.name, due: dueText(r), amount: formatCents(r.amountCents) })),
    notes: [
      datesNote(view),
      ...view.tradePartners.map((t) => (t.trade === "" ? `${t.name} is a trade partner on this job.` : `${t.trade} by ${t.name}.`)),
      view.paymentTerms,
    ].filter((v): v is string => v !== null),
    terms: terms.map((t, i) => ({
      heading: `${String(i + 1)} · ${t.title}`,
      text: t.text,
      initials: t.initial ? homeowners.map((_, at) => signed?.[at]?.initials[t.key] ?? "") : null,
    })),
    scope: view.sections.flatMap((s) => s.options.map((o) => ({ heading: `${s.name} · ${o.name}`, ...optionScope(o, view.priceView) }))),
    blanks:
      signed === null
        ? [...homeowners.map((h) => caption("homeowner", h.name)), caption("owner", "Owner")].map((c) => ({ drawing: null, written: null, caption: c, when: null }))
        : [],
    record,
    heading,
    footer: signed === null ? heading : `${heading} · executed`,
  };
}

const LABELS = {
  kind: "Home improvement contract",
  contractor: "Contractor",
  homeowners: "Homeowners",
  work: "The work and the price",
  total: "Contract price (fixed; changes by signed change order)",
  exclusions: "Not included",
  payments: "Payment schedule",
  paymentHead: ["Payment", "Due", "Amount"],
  terms: "Terms",
  initials: "Initials",
  scope: "What's included",
  signatures: "Signatures",
  signaturesAndRecord: "Signatures and signing record",
  record: "Signing record",
  recordHead: ["Signer", "Initials", "Signed", "From"],
  fingerprints: "Document fingerprints (SHA-256)",
  shown: "Each signer was shown, and signed, the contract as sent:",
  ownFingerprint: "This executed copy has its own fingerprint, recorded with it in the company's records.",
} as const;

/** Every string the PDF draws, in the order it draws them (page numbers aside; empty initial lines draw nothing). */
export function contractPdfText(view: ContractView, brand: PdfBrand, state: ContractPdfState): string[] {
  const m = contractPdfModel(view, brand, state);
  const blocks = (list: SignatureBlock[]) => list.flatMap((b) => [b.written, b.caption, b.when]).filter((v) => v !== null);
  return [
    m.company, ...m.contact, LABELS.kind, m.title, ...(m.address === null ? [] : [m.address]),
    ...m.meta.flatMap((x) => [x.label, x.value]),
    LABELS.contractor, ...m.contractor, LABELS.homeowners, ...m.homeowners,
    LABELS.work, ...m.work.flatMap((w) => [w.name, w.price]), LABELS.total, m.total,
    ...(m.exclusions === null ? [] : [LABELS.exclusions, m.exclusions]),
    LABELS.payments, ...LABELS.paymentHead, ...m.payments.flatMap((p) => [p.name, p.due, p.amount]),
    ...m.notes,
    LABELS.terms, ...m.terms.flatMap((t) => [t.heading, ...(t.initials === null ? [] : [LABELS.initials, ...t.initials.filter((i) => i !== "")]), t.text]),
    LABELS.scope, ...m.scope.flatMap((s) => [s.heading, ...s.items, ...s.rows.flatMap((r) => [r.description, r.qty, r.price])]),
    ...(m.blanks.length === 0 ? [] : [LABELS.signatures, ...blocks(m.blanks)]),
    ...(m.record === null
      ? []
      : [
          LABELS.signaturesAndRecord, m.heading, ...m.record.executed, ...blocks(m.record.signatures),
          LABELS.record, ...LABELS.recordHead,
          ...m.record.rows.flatMap((r) => [r.name, r.contact, ...r.initials, r.signed, r.from, ...(r.device === null ? [] : [r.device])]),
          LABELS.fingerprints, LABELS.shown, m.record.sha256, LABELS.ownFingerprint, m.record.statement,
        ]),
    m.footer,
  ];
}

/** Breaks a long email (or browser name) so it stays in its column: words are never hyphenated in these PDFs. */
function fitWord(text: string, max: number): string {
  return text.replace(new RegExp(`\\S{${String(max)}}(?=\\S)`, "g"), "$&\n");
}

function ContractDocument({ model: m, brand }: { model: ContractPdfModel; brand: PdfBrand }) {
  const shades = brandShades(brand.primary);
  const accent = accentOnLight(brand.secondary);
  const rule = { borderBottomWidth: 0.75, borderBottomColor: accent };
  const inkRule = { borderBottomWidth: 0.75, borderBottomColor: shades.ink };
  const s = StyleSheet.create({
    page: { backgroundColor: PAPER, color: shades.ink, fontFamily: FONTS.text, fontSize: 10, lineHeight: 1.25, paddingTop: 38, paddingBottom: 56, paddingHorizontal: 46 },
    letterhead: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", borderBottomWidth: 1.5, borderBottomColor: shades.ink, paddingBottom: 10, marginBottom: 14 },
    company: { fontFamily: FONTS.heading, fontWeight: 600, fontSize: 20, lineHeight: 1.3, letterSpacing: 2 },
    logo: { height: 36, objectFit: "contain" },
    contact: { fontSize: 9, color: shades.inkMuted, textAlign: "right" },
    hud: { fontFamily: FONTS.figures, fontWeight: 500, fontSize: 9, letterSpacing: 1.1, textTransform: "uppercase", color: accent },
    title: { fontFamily: FONTS.heading, fontWeight: 600, fontSize: 25, lineHeight: 1.15 },
    head: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 12 },
    metaRow: { flexDirection: "row", fontFamily: FONTS.figures, fontWeight: 500, fontSize: 9.5 },
    metaLabel: { width: 54, color: shades.inkMuted },
    parties: { flexDirection: "row", marginBottom: 12 },
    party: { flex: 1, paddingRight: 14 },
    block: { marginBottom: 11 },
    row: { flexDirection: "row", paddingVertical: 4.5, paddingHorizontal: 3 },
    grow: { flex: 1, paddingRight: 8 },
    due: { width: "38%", paddingRight: 8 },
    money: { fontFamily: FONTS.figures, fontWeight: 500, textAlign: "right", width: 90 },
    total: { fontFamily: FONTS.figures, fontWeight: 500, fontSize: 14, lineHeight: 1.2, textAlign: "right" },
    strong: { fontWeight: 600 },
    part: { marginBottom: 9 },
    termHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 3 },
    termTitle: { fontFamily: FONTS.heading, fontWeight: 600, fontSize: 13, lineHeight: 1.25, flex: 1, paddingRight: 12 },
    initials: { flexDirection: "row", alignItems: "flex-end" },
    initialsLabel: { fontSize: 8.5, color: shades.inkMuted },
    initialsLine: { width: 38, height: 15, marginLeft: 8, alignItems: "center", justifyContent: "flex-end", ...inkRule },
    initialsText: { fontFamily: FONTS.figures, fontWeight: 500, fontSize: 10 },
    scopeHead: { ...rule, paddingBottom: 2, marginBottom: 3, fontWeight: 600 },
    item: { marginLeft: 8, marginBottom: 1.5 },
    signatures: { flexDirection: "row", flexWrap: "wrap" },
    signature: { width: "33.33%", paddingRight: 14, marginBottom: 14 },
    signatureLine: { minHeight: SIGNATURE_HEIGHT + 4, justifyContent: "flex-end", paddingBottom: 2, marginBottom: 3, ...inkRule },
    small: { fontFamily: FONTS.figures, fontWeight: 500, fontSize: 8.5, color: shades.inkMuted },
    muted: { color: shades.inkMuted },
    record: { fontSize: 9 },
    fingerprint: { borderWidth: 0.75, borderColor: accent, padding: 9, marginBottom: 11, fontSize: 9 },
    footer: { position: "absolute", left: 46, right: 46, bottom: 26, flexDirection: "row", justifyContent: "space-between", fontFamily: FONTS.figures, fontWeight: 500, fontSize: 8.5, color: shades.inkMuted, borderTopWidth: 0.75, borderTopColor: accent, paddingTop: 6 },
  });
  const footer = (
    <View style={s.footer} fixed>
      <Text style={{ maxWidth: "85%" }}>{m.footer}</Text>
      <Text render={({ pageNumber, totalPages }) => `Page ${String(pageNumber)} of ${String(totalPages)}`} />
    </View>
  );
  const signatureBlocks = (list: SignatureBlock[]) => (
    <View style={s.signatures}>
      {list.map((b, i) => (
        <View key={String(i)} style={s.signature} wrap={false}>
          <View style={s.signatureLine}>
            {b.drawing !== null && (
              <Svg width={SIGNATURE_WIDTH} height={SIGNATURE_HEIGHT}>
                <Path d={b.drawing} fill="none" stroke={shades.ink} strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
            )}
            {b.written !== null && (
              <Text style={{ fontFamily: FONTS.signature, fontStyle: "italic", fontSize: b.written.length > 16 ? 15 : 22, lineHeight: 1.1 }}>{b.written}</Text>
            )}
          </View>
          <Text style={{ fontWeight: 600, fontSize: 9.5 }}>{b.caption}</Text>
          {b.when !== null && <Text style={s.small}>{b.when}</Text>}
        </View>
      ))}
    </View>
  );

  const scopeLines = (part: OptionScope) => [
    ...part.items.map((item, at) => (
      <Text key={`i-${String(at)}`} style={s.item}>
        {item}
      </Text>
    )),
    ...part.rows.map((r, at) => (
      <View key={`r-${String(at)}`} style={{ flexDirection: "row", marginLeft: 8, paddingVertical: 1.5 }} wrap={false}>
        <Text style={s.grow}>{r.description}</Text>
        <Text style={{ width: 90, ...s.small }}>{r.qty}</Text>
        <Text style={s.money}>{r.price}</Text>
      </View>
    )),
  ];

  return (
    <Document title={`${m.title} · contract · ${m.company}`} author={m.company}>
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
          <View style={{ maxWidth: "70%" }}>
            <Text style={s.hud}>{LABELS.kind}</Text>
            <Text style={s.title}>{m.title}</Text>
            {m.address !== null && <Text style={{ fontSize: 11, lineHeight: 1.25, marginTop: 3 }}>{m.address}</Text>}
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

        <View style={s.parties}>
          {[
            { label: LABELS.contractor, lines: m.contractor },
            { label: LABELS.homeowners, lines: m.homeowners },
          ].map((party) => (
            <View key={party.label} style={s.party}>
              <Text style={s.hud}>{party.label}</Text>
              {party.lines.map((line, i) => (
                <Text key={String(i)}>{fitWord(line, 42)}</Text>
              ))}
            </View>
          ))}
        </View>

        <View style={s.block}>
          <Text style={s.hud}>{LABELS.work}</Text>
          {m.work.map((w, i) => (
            <View key={String(i)} style={{ ...s.row, ...(i === m.work.length - 1 ? inkRule : rule) }} wrap={false}>
              <Text style={s.grow}>{w.name}</Text>
              <Text style={s.money}>{w.price}</Text>
            </View>
          ))}
          <View style={{ ...s.row, alignItems: "flex-end" }} wrap={false}>
            <Text style={{ ...s.grow, ...s.strong }}>{LABELS.total}</Text>
            <Text style={s.total}>{m.total}</Text>
          </View>
        </View>

        {m.exclusions !== null && (
          <View style={s.block}>
            <Text style={s.strong}>{LABELS.exclusions}</Text>
            <Text>{m.exclusions}</Text>
          </View>
        )}

        <View style={s.block}>
          <Text style={s.hud} minPresenceAhead={50}>
            {LABELS.payments}
          </Text>
          <View style={{ ...s.row, ...inkRule }} wrap={false}>
            <Text style={{ ...s.grow, ...s.strong }}>{LABELS.paymentHead[0]}</Text>
            <Text style={{ ...s.due, ...s.strong }}>{LABELS.paymentHead[1]}</Text>
            <Text style={{ width: 90, textAlign: "right", ...s.strong }}>{LABELS.paymentHead[2]}</Text>
          </View>
          {m.payments.map((p, i) => (
            <View key={String(i)} style={{ ...s.row, ...rule }} wrap={false}>
              <Text style={s.grow}>{p.name}</Text>
              <Text style={s.due}>{p.due}</Text>
              <Text style={s.money}>{p.amount}</Text>
            </View>
          ))}
        </View>

        {m.notes.length > 0 && (
          <View style={s.block}>
            {m.notes.map((note, i) => (
              <Text key={String(i)}>{note}</Text>
            ))}
          </View>
        )}

        {m.terms.map((t, i) => {
          const head = (
            <View wrap={false} minPresenceAhead={45} style={{ marginTop: i === 0 ? 0 : 9 }}>
              {i === 0 && <Text style={{ ...s.hud, marginBottom: 5 }}>{LABELS.terms}</Text>}
              <View style={s.termHead}>
                <Text style={s.termTitle}>{t.heading}</Text>
                {t.initials !== null && (
                  <View style={s.initials}>
                    <Text style={s.initialsLabel}>{LABELS.initials}</Text>
                    {t.initials.map((initials, at) => (
                      <View key={String(at)} style={s.initialsLine}>
                        {initials !== "" && <Text style={s.initialsText}>{initials}</Text>}
                      </View>
                    ))}
                  </View>
                )}
              </View>
            </View>
          );
          // A short term stays whole. A long one runs over the page: its heading and text sit directly on the page,
          // where React-PDF keeps a heading with the lines after it (inside another box it doesn't). The gap is above each
          // heading, never below the text: a gap that crosses the page's end moves the whole text and strands its heading.
          return t.text.length <= 600 && t.text.split("\n").length <= 8 ? (
            <View key={String(i)} wrap={false}>
              {head}
              <Text>{t.text}</Text>
            </View>
          ) : (
            <Fragment key={String(i)}>
              {head}
              <Text>{t.text}</Text>
            </Fragment>
          );
        })}

        {m.scope.map((part, i) => (
          <View key={String(i)} style={s.part}>
            {/* The headings stay with the first line of what they head. */}
            <View wrap={false}>
              {i === 0 && <Text style={{ ...s.hud, marginTop: 15, marginBottom: 5 }}>{LABELS.scope}</Text>}
              <Text style={s.scopeHead}>{part.heading}</Text>
              {scopeLines(part).slice(0, 1)}
            </View>
            {scopeLines(part).slice(1)}
          </View>
        ))}

        {m.blanks.length > 0 && (
          <View wrap={false} style={{ marginTop: 8 }}>
            <Text style={s.hud}>{LABELS.signatures}</Text>
            {signatureBlocks(m.blanks)}
          </View>
        )}
        {footer}
      </Page>

      {m.record !== null && (
        <Page size="LETTER" style={s.page} wrap>
          <View style={{ ...s.letterhead, marginBottom: 12 }}>
            <View style={{ maxWidth: "72%" }}>
              <Text style={s.hud}>{LABELS.signaturesAndRecord}</Text>
              <Text style={{ ...s.title, fontSize: 20 }}>{m.heading}</Text>
            </View>
            <View>
              {m.record.executed.map((line) => (
                <Text key={line} style={{ ...s.small, textAlign: "right" }}>
                  {line}
                </Text>
              ))}
            </View>
          </View>
          {signatureBlocks(m.record.signatures)}
          <View style={{ ...s.block, ...s.record }}>
            <Text style={s.hud}>{LABELS.record}</Text>
            <View style={{ ...s.row, ...inkRule }} wrap={false}>
              {LABELS.recordHead.map((h, i) => (
                <Text key={h} style={{ width: ["33%", "19%", "23%", "25%"][i] ?? "25%", ...s.strong }}>
                  {h}
                </Text>
              ))}
            </View>
            {m.record.rows.map((r, i) => (
              <View key={String(i)} style={{ ...s.row, ...rule }} wrap={false}>
                <View style={{ width: "33%", paddingRight: 8 }}>
                  <Text>{r.name}</Text>
                  <Text style={s.muted}>{fitWord(r.contact, 32)}</Text>
                </View>
                <View style={{ width: "19%", paddingRight: 6 }}>
                  {r.initials.map((line) => (
                    <Text key={line}>{line}</Text>
                  ))}
                </View>
                <Text style={{ width: "23%", paddingRight: 6 }}>{r.signed}</Text>
                <View style={{ width: "25%" }}>
                  <Text>{fitWord(r.from, 24)}</Text>
                  {r.device !== null && <Text style={s.muted}>{fitWord(r.device, 24)}</Text>}
                </View>
              </View>
            ))}
          </View>
          <View style={s.fingerprint} wrap={false}>
            <Text style={s.hud}>{LABELS.fingerprints}</Text>
            <Text>{LABELS.shown}</Text>
            <Text style={{ fontFamily: FONTS.figures, fontWeight: 500, marginVertical: 3 }}>{m.record.sha256}</Text>
            <Text style={s.muted}>{LABELS.ownFingerprint}</Text>
          </View>
          <Text style={{ ...s.muted, fontSize: 9 }}>{m.record.statement}</Text>
          {footer}
        </Page>
      )}
    </Document>
  );
}

/** The contract holds characters the brand fonts can't draw; printing it would put other letters in their place. */
export class UnprintableContractError extends Error {
  override name = "UnprintableContractError";
  constructor(readonly characters: string[]) {
    super(`The PDF can't print these characters: ${characters.join(" ")}`);
  }
}

/** Signer names, signatures and browsers come after the contract was checked: a character with no glyph becomes "?". */
async function printableSigner(signer: ContractPdfSigner): Promise<ContractPdfSigner> {
  const missing = await unprintableCharacters([signer.name, signer.typedName, signer.userAgent ?? ""]);
  const clean = (text: string) => missing.reduce((t, c) => t.replaceAll(c, "?"), printableText(text));
  return { ...signer, name: clean(signer.name), typedName: clean(signer.typedName), userAgent: signer.userAgent === null ? null : clean(signer.userAgent) };
}

/**
 * The contract as a PDF file: as sent, or executed. A contract with a character the fonts can't draw is refused as
 * sent (UnprintableContractError), so nobody signs a page that says something else; the executed copy always prints.
 */
export async function renderContractPdf(view: ContractView, brand: PdfBrand, state: ContractPdfState): Promise<Uint8Array> {
  if (state.signing === null) {
    const missing = await unprintableCharacters(contractPdfText(view, brand, state));
    if (missing.length > 0) throw new UnprintableContractError(missing);
  }
  const signing = state.signing === null ? null : { signers: await Promise.all(state.signing.signers.map(printableSigner)) };
  const model = contractPdfModel(view, brand, { ...state, signing });
  registerFonts();
  return new Uint8Array(await renderToBuffer(<ContractDocument model={model} brand={brand} />));
}
