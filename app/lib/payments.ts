/**
 * Invoices as the app shows them (Phase 5A; spec docs/superpowers/specs/2026-12-27-phase-5a-payments-design.md),
 * browser-safe: what an invoice's PDF is drawn from, the words screens and PDF share, and what the Payments card shows.
 */
import { contractDay, DUE_KINDS, type DueKind } from "~/lib/contracts";
import { formatCents } from "~/lib/money";
import { ProposalShapeError, refuseCostKeys, shapeParts } from "~/lib/proposals";

const { obj, arr, str, strOrNull, int, oneOf, bool } = shapeParts;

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

// ───────────────────────── Words shared with the homeowner's screens ─────────────────────────

export const METHODS = ["bank", "card", "check", "cash", "other"] as const;
export type PaymentMethod = (typeof METHODS)[number];
export const REVERSALS = ["returned", "disputed", "dispute_won", "taken_back"] as const;
export type ReversalKind = (typeof REVERSALS)[number];
export const INVOICE_STATES = ["review", "void", "overpaid", "processing", "paid", "refunded", "overdue", "part_paid", "sent"] as const;

export const METHOD_WORDS: Record<PaymentMethod, string> = { bank: "bank transfer", card: "card", check: "check", cash: "cash", other: "another way" };
export const methodName = (method: PaymentMethod) => {
  const words = METHOD_WORDS[method];
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

/** "Mar 4". */
export const shortDay = (day: string | null) => (day === null ? "" : contractDay(day).replace(/, \d{4}$/, ""));

/** How a tag looks: needs someone, something is wrong, done, on its way, or nothing to do. */
export type FaceTone = "act" | "alert" | "done" | "moving" | "quiet";

/** The contract bar: solid is paid, striped is on its way, outlined is due or still to come. */
export type TrackSegment = { state: "paid" | "processing" | "due" | "problem" | "next"; cents: number };

// ───────────────────────── The Payments card (office) ─────────────────────────

/** One payment in the contract's schedule; `sort` is its place, from 0. */
type ScheduledPayment = { sort: number; name: string; amountCents: number; dueKind: DueKind; dueOn: string | null; stage: string | null };

/** Money on an invoice as owner and office see it. Days are company calendar dates (YYYY-MM-DD). */
export type StaffPayment = {
  id: string;
  method: PaymentMethod;
  amountCents: number;
  status: "started" | "processing" | "succeeded" | "failed";
  bankCheckNeeded: boolean;
  startedOn: string;
  receivedOn: string | null;
  /** What Stripe charged for it. */
  feeCents: number | null;
  /** The check number or other reference. */
  reference: string | null;
  /** The photo of the check. */
  fileId: string | null;
  paidBy: string | null;
  recordedBy: string | null;
  /** What an owner can still refund, from Postgres. */
  refundableCents: number;
  reversals: { kind: ReversalKind; amountCents: number; on: string; reason: string | null; by: string | null }[];
  refunds: { id: string; amountCents: number; status: "pending" | "succeeded" | "failed"; on: string; reason: string; reference: string | null; by: string | null }[];
};

export type InvoiceRow = {
  id: string;
  number: number;
  state: (typeof INVOICE_STATES)[number];
  dueOn: string | null;
  sentOn: string | null;
  voidedOn: string | null;
  voidReason: string | null;
  /** Made while the company sends automatically: the server sends it. */
  automatic: boolean;
  emailHeld: boolean;
  /** Received and kept, up to the amount asked for. */
  paidCents: number;
  processingCents: number;
  /** Still to pay; nothing once the contract is cancelled. */
  balanceCents: number;
  overpaidCents: number;
  /** Given back or on its way back. */
  refundedCents: number;
  /** Oldest first; a page someone opened and left isn't here. */
  payments: StaffPayment[];
};

/** `returned`: the bank or a dispute took a payment back, and the amount is due again. */
export type PaymentState = "unbilled" | "returned" | InvoiceRow["state"];
export type PaymentRow = ScheduledPayment & { state: PaymentState; invoice: InvoiceRow | null };

export type PaymentsCard = {
  contractId: string;
  cancelled: boolean;
  totalCents: number;
  paidCents: number;
  processingCents: number;
  stillToPayCents: number;
  /** Homeowners who signed the contract: they get the invoices. */
  homeowners: string[];
  sendAutomatically: boolean;
  messagesOn: boolean;
  /** The company's date today. */
  today: string;
  rows: PaymentRow[];
};

function shapeStaffPayment(raw: unknown, path: string): StaffPayment {
  const o = obj(raw, path);
  return {
    id: str(o, "id", path),
    method: oneOf(o, "method", METHODS, path),
    amountCents: int(o, "amount_cents", path),
    status: oneOf(o, "status", ["started", "processing", "succeeded", "failed"], path),
    bankCheckNeeded: bool(o, "bank_check_needed", path),
    startedOn: str(o, "started_on", path),
    receivedOn: strOrNull(o, "received_on", path),
    feeCents: o.fee_cents === null ? null : int(o, "fee_cents", path),
    reference: strOrNull(o, "reference", path),
    fileId: strOrNull(o, "file_id", path),
    paidBy: strOrNull(o, "paid_by", path),
    recordedBy: strOrNull(o, "recorded_by", path),
    refundableCents: int(o, "refundable_cents", path),
    reversals: arr(o.reversals, `${path}.reversals`).map((v) => {
      const r = obj(v, `${path}.reversals`);
      return { kind: oneOf(r, "kind", REVERSALS, path), amountCents: int(r, "amount_cents", path), on: str(r, "on", path), reason: strOrNull(r, "reason", path), by: strOrNull(r, "by", path) };
    }),
    refunds: arr(o.refunds, `${path}.refunds`).map((v) => {
      const r = obj(v, `${path}.refunds`);
      return {
        id: str(r, "id", path),
        amountCents: int(r, "amount_cents", path),
        status: oneOf(r, "status", ["pending", "succeeded", "failed"], path),
        on: str(r, "on", path),
        reason: str(r, "reason", path),
        reference: strOrNull(r, "reference", path),
        by: strOrNull(r, "by", path),
      };
    }),
  };
}

/** One invoice with its payments, as owner and office see it: a contract's, or a quick job's total (0054). */
export function shapeInvoiceRow(raw: unknown, path: string): InvoiceRow {
  const o = obj(raw, path);
  return {
    id: str(o, "id", path),
    number: int(o, "number", path),
    state: oneOf(o, "state", INVOICE_STATES, path),
    dueOn: strOrNull(o, "due_on", path),
    sentOn: strOrNull(o, "sent_on", path),
    voidedOn: strOrNull(o, "voided_on", path),
    voidReason: strOrNull(o, "void_reason", path),
    automatic: bool(o, "send_when_ready", path),
    emailHeld: bool(o, "email_held", path),
    paidCents: int(o, "paid_cents", path),
    processingCents: int(o, "processing_cents", path),
    balanceCents: int(o, "balance_cents", path),
    overpaidCents: int(o, "overpaid_cents", path),
    refundedCents: int(o, "refunded_cents", path),
    payments: arr(o.payments, `${path}.payments`).map((v, i) => shapeStaffPayment(v, `${path}.payments[${String(i)}]`)),
  };
}

/** Checks and converts what `payments_card` answers (0050); every amount in it is Postgres's. */
export function shapePaymentsCard(raw: unknown): PaymentsCard {
  const C = "card";
  const o = obj(raw, C);
  return {
    contractId: str(o, "contract_id", C),
    cancelled: bool(o, "cancelled", C),
    totalCents: int(o, "total_cents", C),
    paidCents: int(o, "paid_cents", C),
    processingCents: int(o, "processing_cents", C),
    stillToPayCents: int(o, "still_to_pay_cents", C),
    homeowners: arr(o.homeowners, `${C}.homeowners`).map((v) => {
      if (typeof v !== "string") throw new ProposalShapeError(`${C}.homeowners must be names`);
      return v;
    }),
    sendAutomatically: bool(o, "send_automatically", C),
    messagesOn: bool(o, "messages_on", C),
    today: str(o, "today", C),
    rows: arr(o.rows, `${C}.rows`).map((v, i) => {
      const path = `${C}.rows[${String(i)}]`;
      const r = obj(v, path);
      const invoice = r.invoice === null ? null : shapeInvoiceRow(r.invoice, `${path}.invoice`);
      return {
        sort: int(r, "sort", path),
        name: str(r, "name", path),
        amountCents: int(r, "amount_cents", path),
        dueKind: oneOf(r, "due_kind", DUE_KINDS, path),
        dueOn: strOrNull(r, "due_on", path),
        stage: strOrNull(r, "stage", path),
        invoice,
        state: stateOf(invoice),
      };
    }),
  };
}

/** The payment that was last taken back by the bank or a dispute, while it still is. */
function cameBack(invoice: InvoiceRow): { payment: StaffPayment; kind: "returned" | "disputed"; on: string } | null {
  const payment = invoice.payments.filter((p) => p.status !== "started").at(-1);
  const last = payment?.reversals.at(-1);
  return payment !== undefined && last !== undefined && (last.kind === "returned" || last.kind === "disputed") ? { payment, kind: last.kind, on: last.on } : null;
}

export function stateOf(invoice: InvoiceRow | null): PaymentState {
  if (invoice === null) return "unbilled";
  // Part of it given back: still a paid invoice.
  if (invoice.state === "refunded" && invoice.refundedCents < invoice.paidCents) return "paid";
  const owed = invoice.state === "sent" || invoice.state === "overdue" || invoice.state === "part_paid";
  return owed && cameBack(invoice) !== null ? "returned" : invoice.state;
}

/** Sent and in force: homeowners can see it, and money can be recorded on it. */
export const isOpen = (invoice: InvoiceRow | null): invoice is InvoiceRow => invoice !== null && invoice.sentOn !== null && invoice.voidedOn === null;

const sentWhen = (day: string | null, today: string) => (day === today ? "sent today" : `sent ${shortDay(day)}`);
const by = (method: PaymentMethod) => (method === "other" ? "" : ` · ${METHOD_WORDS[method]}`);

/** The line under a payment's name: what it is waiting for, or how it ended. */
export function paymentLine(row: PaymentRow, today: string, cancelled: boolean): string {
  const { invoice } = row;
  if (invoice === null) {
    if (cancelled) return "Not billed before the contract was cancelled";
    if (row.dueKind === "at_stage") return `At this stage: ${row.stage ?? ""}`;
    if (row.dueKind === "on_signing" || row.dueOn === null) return "Due on signing · bills itself in a few minutes";
    return row.dueOn > today ? `Bills itself on ${contractDay(row.dueOn)}` : `Due ${contractDay(row.dueOn)} · bills itself in a few minutes`;
  }
  const number = `Invoice ${String(invoice.number)}`;
  const last = invoice.payments.filter((p) => p.status !== "started").at(-1);
  const failed = last?.status === "failed" ? ` · a ${last.method === "bank" ? "bank transfer" : "card payment"} didn’t go through` : "";
  switch (row.state) {
    case "void":
      return `${number} voided ${shortDay(invoice.voidedOn)}: ${invoice.voidReason ?? ""}`;
    case "returned": {
      const back = cameBack(invoice);
      if (back === null) return number;
      return `${back.kind === "returned" ? "Returned by the bank" : "Disputed"} ${shortDay(back.on)} · it had arrived ${shortDay(back.payment.receivedOn)}`;
    }
    case "overdue":
      // An invoice is due the day it is sent.
      return `${number} · sent and due ${shortDay(invoice.dueOn)}${failed}`;
    case "sent":
      return `${number} · ${sentWhen(invoice.sentOn, today)}${failed}`;
    case "part_paid":
      if (invoice.balanceCents === 0) return `${number} · ${formatCents(invoice.paidCents)} part paid before the contract was cancelled`;
      return `${number} · ${formatCents(invoice.balanceCents)} still to pay${failed}`;
    case "processing":
      if (last?.bankCheckNeeded === true) return `${number} · ${last.paidBy ?? "the homeowner"} still has to confirm a bank account`;
      return `${number} · ${last === undefined ? "payment" : METHOD_WORDS[last.method]} started ${shortDay(last?.startedOn ?? null)}`;
    case "paid":
    case "refunded": {
      const paid = invoice.payments.filter((p) => p.status === "succeeded").at(-1);
      return paid === undefined ? number : `Paid ${shortDay(paid.receivedOn)}${by(paid.method)} · invoice ${String(invoice.number)}${row.state === "paid" && invoice.refundedCents > 0 ? ` · ${formatCents(invoice.refundedCents)} refunded` : ""}`;
    }
    case "overpaid":
      return `${number} · ${formatCents(invoice.overpaidCents)} more than it asked for`;
    default:
      return invoice.automatic ? `${number} · sends itself in a few minutes` : `${number} · homeowners can’t see it yet`;
  }
}

type Tag = { label: string; tone: FaceTone };
export const STATE_TAGS: Record<PaymentState, Tag> = {
  unbilled: { label: "Not billed", tone: "quiet" },
  review: { label: "To review", tone: "act" },
  sent: { label: "Sent", tone: "act" },
  overdue: { label: "Overdue", tone: "alert" },
  returned: { label: "Due again", tone: "alert" },
  part_paid: { label: "Part paid", tone: "act" },
  processing: { label: "Processing", tone: "moving" },
  paid: { label: "Paid", tone: "done" },
  refunded: { label: "Refunded", tone: "quiet" },
  overpaid: { label: "Overpaid", tone: "alert" },
  void: { label: "Void", tone: "quiet" },
};

/** The card's own tag: whatever needs someone first. */
export function cardTag(rows: readonly PaymentRow[], today: string, cancelled: boolean): Tag {
  const some = (state: PaymentState) => rows.some((r) => r.state === state);
  if (some("overpaid")) return STATE_TAGS.overpaid;
  if (cancelled) return { label: "Cancelled", tone: "quiet" };
  if (some("returned")) return { label: "Needs you", tone: "alert" };
  if (some("overdue")) return STATE_TAGS.overdue;
  if (some("review")) return STATE_TAGS.review;
  if (rows.some((r) => r.state === "sent" && r.invoice?.dueOn === today)) return { label: "Due today", tone: "act" };
  for (const state of ["part_paid", "sent", "processing"] as const) if (some(state)) return STATE_TAGS[state];
  return rows.length > 0 && rows.every((r) => r.state === "paid" || r.state === "refunded") ? STATE_TAGS.paid : STATE_TAGS.unbilled;
}

const SEGMENTS: Record<PaymentState, TrackSegment["state"]> = {
  unbilled: "next",
  void: "next",
  review: "due",
  sent: "due",
  part_paid: "due",
  overdue: "problem",
  returned: "problem",
  processing: "processing",
  paid: "paid",
  refunded: "paid",
  overpaid: "paid",
};

export function trackOf(rows: readonly PaymentRow[]): { segments: TrackSegment[]; label: string } {
  const counts = (["paid", "refunded", "overpaid", "processing", "returned", "overdue", "part_paid", "review", "sent", "unbilled", "void"] as const).flatMap((state) => {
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
      return `${first.name} ${sentWhen(first.invoice?.sentOn ?? null, today)}`;
    case "overdue":
      return `${first.name} overdue since ${shortDay(first.invoice?.dueOn ?? null)}`;
    case "paid": {
      const paid = first.invoice?.payments.filter((p) => p.status === "succeeded").at(-1);
      return `${first.name} paid ${shortDay(paid?.receivedOn ?? null)}`.trimEnd();
    }
    case "processing":
      return `${first.name} on its way`;
    case "void":
      return `${first.name} voided`;
    default:
      return `${first.name} ${STATE_TAGS[first.state].label.toLowerCase()}`;
  }
}

/** One payment in the card's Details: what it was, and the smaller print under it. */
export function paymentEntry(p: StaffPayment): { title: string; lines: string[] } {
  const name = p.method === "other" ? "Payment" : methodName(p.method);
  const title =
    p.status === "succeeded"
      ? `${name}${p.method === "check" && p.reference !== null ? ` ${p.reference}` : ""}, received ${shortDay(p.receivedOn)}`
      : p.status === "processing"
        ? `${name}, started ${shortDay(p.startedOn)}`
        : p.status === "failed"
          ? `${name}, didn’t go through`
          : `${name}, payment page open since ${shortDay(p.startedOn)}`;
  const who = (by: string | null) => (by === null ? "" : ` by ${by}`);
  return {
    title,
    lines: [
      ...(p.paidBy === null ? [] : [`Paid by ${p.paidBy}`]),
      ...(p.recordedBy === null ? [] : [`Recorded by ${p.recordedBy}`]),
      ...(p.method !== "check" && p.reference !== null ? [`Reference: ${p.reference}`] : []),
      ...(p.feeCents === null ? [] : [`Stripe fee ${formatCents(p.feeCents)}`]),
      ...p.reversals.map((r) => `${REVERSAL_WORDS[r.kind]} ${shortDay(r.on)}${who(r.by)}: ${formatCents(r.amountCents)}${r.reason === null ? "" : `. ${r.reason}`}`),
      ...p.refunds.map((r) => `${REFUND_WORDS[r.status]} ${shortDay(r.on)}${who(r.by)}: ${formatCents(r.amountCents)}${r.reference === null ? "" : ` (${r.reference})`}. ${r.reason}`),
    ],
  };
}
const REFUND_WORDS = { pending: "Refund on its way, asked for", succeeded: "Refunded", failed: "Refund didn’t go through," } as const;
export const REVERSAL_WORDS: Record<ReversalKind, string> = {
  returned: "Returned by the bank",
  disputed: "Disputed",
  dispute_won: "Dispute won",
  taken_back: "Taken back",
};
