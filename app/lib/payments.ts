/**
 * Invoices as the app shows them (Phase 5A; spec docs/superpowers/specs/2026-12-27-phase-5a-payments-design.md),
 * browser-safe: what an invoice's PDF is drawn from, the words screens and PDF share, and what the Payments card shows.
 */
import { contractDay, DUE_KINDS, type DueKind } from "~/lib/contracts";
import { ProposalShapeError, refuseCostKeys, shapeParts } from "~/lib/proposals";

const { obj, arr, str, strOrNull, int, oneOf } = shapeParts;

export type InvoiceView = {
  id: string;
  number: number;
  /** Payment `place` of `of` in the contract's schedule. */
  place: number;
  of: number;
  name: string;
  dueKind: DueKind;
  stage: string | null;
  jobName: string;
  address: string | null;
  homeowners: string[];
  amountCents: number;
  contractTotalCents: number;
  revision: number;
  /** Company calendar dates (YYYY-MM-DD). The invoice is due the day it is sent. */
  signedOn: string;
  day: string;
  /** As the signed contract names the company. */
  company: { legalName: string; identifiers: { label: string; value: string }[] };
};

/** What must never reach a homeowner: costs (as on proposals), and what a payment cost the company. */
function refuseFeeKeys(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((v, i) => {
      refuseFeeKeys(v, `${path}[${String(i)}]`);
    });
  } else if (value !== null && typeof value === "object") {
    for (const [key, v] of Object.entries(value)) {
      if (/(^|_)fees?(_|$)/i.test(key)) throw new ProposalShapeError(`${path}.${key} is not allowed`);
      refuseFeeKeys(v, `${path}.${key}`);
    }
  }
}

const P = "invoice";

/** Checks and converts what the PDF is drawn from; throws ProposalShapeError on anything else. */
export function shapeInvoiceView(raw: unknown): InvoiceView {
  refuseCostKeys(raw, P);
  refuseFeeKeys(raw, P);
  const o = obj(raw, P);
  const company = obj(o.company, `${P}.company`);
  return {
    id: str(o, "id", P),
    number: int(o, "number", P),
    place: int(o, "place", P),
    of: int(o, "of", P),
    name: str(o, "name", P),
    dueKind: oneOf(o, "due_kind", DUE_KINDS, P),
    stage: strOrNull(o, "stage", P),
    jobName: str(o, "job_name", P),
    address: strOrNull(o, "address", P),
    homeowners: arr(o.homeowners, `${P}.homeowners`).map((v, i) => {
      if (typeof v !== "string") throw new ProposalShapeError(`${P}.homeowners[${String(i)}] must be text`);
      return v;
    }),
    amountCents: int(o, "amount_cents", P),
    contractTotalCents: int(o, "contract_total_cents", P),
    revision: int(o, "revision", P),
    signedOn: str(o, "signed_on", P),
    day: str(o, "day", P),
    company: {
      legalName: str(company, "legal_name", P),
      identifiers: arr(company.identifiers, `${P}.company.identifiers`).map((v, i) => {
        const io = obj(v, `${P}.company.identifiers[${String(i)}]`);
        return { label: str(io, "label", P), value: str(io, "value", P) };
      }),
    },
  };
}

/** Why a payment is due, in a sentence. A stage is the contract's own words, so it is quoted as written. */
export function whyDue(p: { dueKind: DueKind; stage: string | null }): string {
  if (p.dueKind === "at_stage" && p.stage !== null) return `Due at this stage: ${p.stage.replace(/\.+$/, "")}.`;
  return p.dueKind === "on_date" ? "Due on the date in the contract." : "Due when the contract was signed.";
}

// ───────────────────────── The Payments card (office) ─────────────────────────

/** One payment in the contract's schedule; `sort` is its place, from 0. */
export type ScheduledPayment = { sort: number; name: string; amountCents: number; dueKind: DueKind; dueOn: string | null; stage: string | null };

/** An invoice as the card shows it. Days are company calendar dates (YYYY-MM-DD). */
export type InvoiceRow = {
  id: string;
  number: number;
  sort: number;
  status: "review" | "open" | "void";
  dueOn: string | null;
  sentDay: string | null;
  /** Made while the company sends automatically: the server sends it. */
  automatic: boolean;
  emailHeld: boolean;
  voidedDay: string | null;
  voidReason: string | null;
};

export type PaymentState = "unbilled" | "review" | "sent" | "overdue" | "void";
export type PaymentRow = ScheduledPayment & { state: PaymentState; invoice: InvoiceRow | null };

export type PaymentsCard = {
  contractId: string;
  cancelled: boolean;
  totalCents: number;
  /** Homeowners who signed the contract: they get the invoices. */
  homeowners: string[];
  sendAutomatically: boolean;
  messagesOn: boolean;
  /** The company's date today. */
  today: string;
  rows: PaymentRow[];
};

/** Each payment in the contract's order with its newest invoice: a new one is only made once the last was voided (0049). */
export function paymentRows(items: readonly ScheduledPayment[], invoices: readonly InvoiceRow[], today: string): PaymentRow[] {
  return [...items]
    .sort((a, b) => a.sort - b.sort)
    .map((item) => {
      const invoice = invoices.filter((i) => i.sort === item.sort).sort((a, b) => b.number - a.number)[0] ?? null;
      return { ...item, invoice, state: invoice === null ? "unbilled" : stateOf(invoice, today) };
    });
}

function stateOf(invoice: InvoiceRow, today: string): PaymentState {
  if (invoice.status !== "open") return invoice.status;
  return invoice.dueOn !== null && invoice.dueOn < today ? "overdue" : "sent";
}

/** "Mar 4". */
export const shortDay = (day: string | null) => (day === null ? "" : contractDay(day).replace(/, \d{4}$/, ""));
const sentWhen = (day: string | null, today: string) => (day === today ? "sent today" : `sent ${shortDay(day)}`);

/** The line under a payment's name: what it is waiting for. */
export function paymentLine(row: PaymentRow, today: string, cancelled: boolean): string {
  const { invoice } = row;
  if (invoice === null) {
    if (cancelled) return "Not billed before the contract was cancelled";
    if (row.dueKind === "at_stage") return `At this stage: ${row.stage ?? ""}`;
    if (row.dueKind === "on_signing" || row.dueOn === null) return "Due on signing · bills itself in a few minutes";
    return row.dueOn > today ? `Bills itself on ${contractDay(row.dueOn)}` : `Due ${contractDay(row.dueOn)} · bills itself in a few minutes`;
  }
  const number = `Invoice ${String(invoice.number)}`;
  switch (row.state) {
    case "void":
      return `${number} voided ${shortDay(invoice.voidedDay)}: ${invoice.voidReason ?? ""}`;
    case "overdue":
      // An invoice is due the day it is sent.
      return `${number} · sent and due ${shortDay(invoice.dueOn)}`;
    case "sent":
      return `${number} · ${sentWhen(invoice.sentDay, today)}`;
    default:
      return invoice.automatic ? `${number} · sends itself in a few minutes` : `${number} · homeowners can’t see it yet`;
  }
}

export type TagTone = "act" | "alert" | "quiet";
export const STATE_TAGS: Record<PaymentState, { label: string; tone: TagTone }> = {
  unbilled: { label: "Not billed", tone: "quiet" },
  review: { label: "To review", tone: "act" },
  sent: { label: "Sent", tone: "act" },
  overdue: { label: "Overdue", tone: "alert" },
  void: { label: "Void", tone: "quiet" },
};

/** The card's own tag: whatever needs someone first. */
export function cardTag(rows: readonly PaymentRow[], today: string, cancelled: boolean): { label: string; tone: TagTone } {
  if (cancelled) return { label: "Cancelled", tone: "quiet" };
  if (rows.some((r) => r.state === "overdue")) return STATE_TAGS.overdue;
  if (rows.some((r) => r.state === "review")) return STATE_TAGS.review;
  if (rows.some((r) => r.state === "sent" && r.invoice?.dueOn === today)) return { label: "Due today", tone: "act" };
  return rows.some((r) => r.state === "sent") ? STATE_TAGS.sent : STATE_TAGS.unbilled;
}

/** The contract bar: solid is paid, striped is on its way, outlined is due or still to come. */
export type TrackSegment = { state: "paid" | "processing" | "due" | "problem" | "next"; cents: number };
const SEGMENTS: Record<PaymentState, TrackSegment["state"]> = { unbilled: "next", void: "next", review: "due", sent: "due", overdue: "problem" };

export function trackOf(rows: readonly PaymentRow[]): { segments: TrackSegment[]; label: string } {
  const counts = (["overdue", "review", "sent", "unbilled", "void"] as const).flatMap((state) => {
    const n = rows.filter((r) => r.state === state).length;
    return n === 0 ? [] : [`${String(n)} ${STATE_TAGS[state].label.toLowerCase()}`];
  });
  return {
    segments: rows.map((r) => ({ state: SEGMENTS[r.state], cents: r.amountCents })),
    label: `${String(rows.length)} ${rows.length === 1 ? "payment" : "payments"}: ${counts.join(", ")}`,
  };
}

/** The Contract card's Billing line, from the first payment. */
export function billingLine(rows: readonly PaymentRow[], today: string): string | null {
  const first = rows[0];
  if (first === undefined) return null;
  switch (first.state) {
    case "unbilled":
      return `${first.name} can be billed`;
    case "review":
      return `${first.name} to review`;
    case "sent":
      return `${first.name} ${sentWhen(first.invoice?.sentDay ?? null, today)}`;
    case "overdue":
      return `${first.name} overdue since ${shortDay(first.invoice?.dueOn ?? null)}`;
    case "void":
      return `${first.name} voided`;
  }
}
