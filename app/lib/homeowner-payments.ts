/**
 * What a homeowner sees of their payments (Phase 5A spec §6), browser-safe: the shapes of `invoice_for_homeowner` and
 * `my_payments` (0050), where an invoice stands in plain words, and the schedule on the portal home. Postgres works
 * out every amount and who may see or pay; nothing here adds up money.
 */
import { contractDay, DUE_KINDS, type DueKind } from "~/lib/contracts";
import { formatCents } from "~/lib/money";
import { METHOD_WORDS, methodName, METHODS, REVERSALS, shortDay, type FaceTone, type PaymentMethod, type ReversalKind, type TrackSegment } from "~/lib/payments";
import { ProposalShapeError, refuseCostKeys, shapeParts } from "~/lib/proposals";

const { obj, arr, str, strOrNull, int, oneOf, bool } = shapeParts;

const STATES = ["void", "overpaid", "processing", "paid", "refunded", "overdue", "part_paid", "sent"] as const;

type Reversal = { kind: ReversalKind; amountCents: number; on: string };
export type HomeownerPayment = {
  id: string;
  method: PaymentMethod;
  amountCents: number;
  status: "started" | "processing" | "succeeded" | "failed";
  /** Bank details were typed by hand: Stripe emailed them a link to confirm the account. */
  bankCheckNeeded: boolean;
  /** Company calendar dates (YYYY-MM-DD). */
  startedOn: string;
  receivedOn: string | null;
  reversals: Reversal[];
  refunds: { amountCents: number; pending: boolean; on: string }[];
};

/** An invoice's money, the same on its own page and in the schedule. */
export type HomeownerMoney = {
  id: string;
  number: number;
  name: string;
  amountCents: number;
  state: (typeof STATES)[number];
  dueOn: string | null;
  voidedOn: string | null;
  paidCents: number;
  balanceCents: number;
  /** Given back or on its way back. */
  refundedCents: number;
  /** Something is owed and nothing is on its way, on a contract still in force. Postgres checks again at Pay. */
  payable: boolean;
  /** Oldest first. */
  payments: HomeownerPayment[];
};

export type HomeownerInvoice = HomeownerMoney & {
  /** Payment `place` of `of` in the contract's schedule. */
  place: number;
  of: number;
  dueKind: DueKind;
  stage: string | null;
  jobId: string;
  jobName: string;
  address: string | null;
  /** As the signed contract names the company. */
  company: string;
  pdfFileId: string | null;
  card: { offered: boolean; limitCents: number | null };
  contract: { totalCents: number; paidCents: number; cancelled: boolean };
};

export type MyPayments = {
  jobId: string;
  jobName: string;
  contractId: string;
  cancelled: boolean;
  totalCents: number;
  paidCents: number;
  rows: { place: number; name: string; amountCents: number; dueKind: DueKind; dueOn: string | null; stage: string | null; invoice: HomeownerMoney | null }[];
};

// ───────────────────────── Shapes ─────────────────────────

/** What a payment cost the company, and Stripe's ids and addresses, never reach a homeowner's page. */
function refuseStripeKeys(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((v, i) => {
      refuseStripeKeys(v, `${path}[${String(i)}]`);
    });
  } else if (value !== null && typeof value === "object") {
    for (const [key, v] of Object.entries(value)) {
      if (/(^|_)(fees?|stripe)(_|$)/i.test(key)) throw new ProposalShapeError(`${path}.${key} is not allowed`);
      refuseStripeKeys(v, `${path}.${key}`);
    }
  }
}

function shapePayment(raw: unknown, path: string): HomeownerPayment {
  const o = obj(raw, path);
  return {
    id: str(o, "id", path),
    method: oneOf(o, "method", METHODS, path),
    amountCents: int(o, "amount_cents", path),
    status: oneOf(o, "status", ["started", "processing", "succeeded", "failed"], path),
    bankCheckNeeded: bool(o, "bank_check_needed", path),
    startedOn: str(o, "started_on", path),
    receivedOn: strOrNull(o, "received_on", path),
    reversals: arr(o.reversals, `${path}.reversals`).map((v) => {
      const r = obj(v, `${path}.reversals`);
      return { kind: oneOf(r, "kind", REVERSALS, path), amountCents: int(r, "amount_cents", path), on: str(r, "on", path) };
    }),
    refunds: arr(o.refunds, `${path}.refunds`).map((v) => {
      const r = obj(v, `${path}.refunds`);
      return { amountCents: int(r, "amount_cents", path), pending: oneOf(r, "status", ["pending", "succeeded"], path) === "pending", on: str(r, "on", path) };
    }),
  };
}

function shapeMoney(raw: unknown, path: string, payable: (o: Record<string, unknown>) => boolean): HomeownerMoney {
  const o = obj(raw, path);
  return {
    id: str(o, "id", path),
    number: int(o, "number", path),
    name: str(o, "name", path),
    amountCents: int(o, "amount_cents", path),
    state: oneOf(o, "state", STATES, path),
    dueOn: strOrNull(o, "due_on", path),
    voidedOn: strOrNull(o, "voided_on", path),
    paidCents: int(o, "paid_cents", path),
    balanceCents: int(o, "balance_cents", path),
    refundedCents: int(o, "refunded_cents", path),
    payable: payable(o),
    payments: arr(o.payments, `${path}.payments`).map((v, i) => shapePayment(v, `${path}.payments[${String(i)}]`)),
  };
}

export function shapeHomeownerInvoice(raw: unknown): HomeownerInvoice {
  const P = "invoice";
  refuseCostKeys(raw, P);
  refuseStripeKeys(raw, P);
  const o = obj(raw, P);
  const card = obj(o.card, `${P}.card`);
  const contract = obj(o.contract, `${P}.contract`);
  return {
    ...shapeMoney(raw, P, () => bool(o, "payable", P)),
    place: int(o, "place", P),
    of: int(o, "of", P),
    dueKind: oneOf(o, "due_kind", DUE_KINDS, P),
    stage: strOrNull(o, "stage", P),
    jobId: str(o, "job_id", P),
    jobName: str(o, "job_name", P),
    address: strOrNull(o, "address", P),
    company: str(o, "company", P),
    pdfFileId: strOrNull(o, "pdf_file_id", P),
    card: { offered: bool(card, "offered", P), limitCents: card.limit_cents === null ? null : int(card, "limit_cents", P) },
    contract: { totalCents: int(contract, "total_cents", P), paidCents: int(contract, "paid_cents", P), cancelled: bool(contract, "cancelled", P) },
  };
}

export function shapeMyPayments(raw: unknown): MyPayments[] {
  refuseCostKeys(raw, "payments");
  refuseStripeKeys(raw, "payments");
  return arr(raw, "payments").map((v, i) => {
    const P = `payments[${String(i)}]`;
    const o = obj(v, P);
    const cancelled = bool(o, "cancelled", P);
    return {
      jobId: str(o, "job_id", P),
      jobName: str(o, "job_name", P),
      contractId: str(o, "contract_id", P),
      cancelled,
      totalCents: int(o, "total_cents", P),
      paidCents: int(o, "paid_cents", P),
      rows: arr(o.payments, `${P}.payments`).map((r, j) => {
        const path = `${P}.payments[${String(j)}]`;
        const n = obj(r, path);
        return {
          place: int(n, "place", path),
          name: str(n, "name", path),
          amountCents: int(n, "amount_cents", path),
          dueKind: oneOf(n, "due_kind", DUE_KINDS, path),
          dueOn: strOrNull(n, "due_on", path),
          stage: strOrNull(n, "stage", path),
          invoice:
            n.invoice === null
              ? null
              : shapeMoney(n.invoice, `${path}.invoice`, (m) => !cancelled && m.voided_on === null && int(m, "balance_cents", path) > 0 && int(m, "processing_cents", path) === 0),
        };
      }),
    };
  });
}

// ───────────────────────── Where an invoice stands ─────────────────────────

export type FaceKind = "void" | "bank_check" | "processing" | "confirming" | "paid" | "refunded" | "closed" | "failed" | "returned" | "overdue" | "part_paid" | "due";
export type InvoiceFace = { kind: FaceKind; tag: { label: string; tone: FaceTone }; note: string | null; pay: boolean };

/** The newest payment that matches. */
export const lastPayment = (payments: readonly HomeownerPayment[], matches: (p: HomeownerPayment) => boolean) => payments.filter(matches).at(-1);

const takenBack = (p: HomeownerPayment) => p.reversals.reduce((sum, r) => sum + (r.kind === "dispute_won" ? -r.amountCents : r.amountCents), 0);

function returnedNote(p: HomeownerPayment): string {
  const when = p.receivedOn === null ? "" : ` on ${shortDay(p.receivedOn)}`;
  const again = "so this amount is due again. Call the office if that’s a surprise.";
  switch (p.reversals.at(-1)?.kind) {
    case "returned":
      return `Your bank returned the payment we received${when}, ${again}`;
    case "taken_back":
      return `The ${p.method === "other" ? "payment" : METHOD_WORDS[p.method]} recorded${when} was taken back by the office, ${again}`;
    default:
      return `The payment we received${when} was disputed, ${again}`;
  }
}

/**
 * One invoice in the homeowner's words. `back` is the way home from Stripe's page: a page still open then is being
 * confirmed; at any other time it is only a page someone opened, and the invoice is still to pay.
 */
export function invoiceFace(invoice: HomeownerMoney, { back }: { back: boolean }): InvoiceFace {
  const settled = (kind: FaceKind, label: string, tone: FaceTone, note: string | null): InvoiceFace => ({ kind, tag: { label, tone }, note, pay: false });
  if (invoice.voidedOn !== null) {
    return settled("void", "Voided", "quiet", `This invoice was voided on ${contractDay(invoice.voidedOn)}, so there’s nothing to pay on it.`);
  }
  const moving = lastPayment(invoice.payments, (p) => p.status === "processing");
  if (moving !== undefined) {
    if (moving.bankCheckNeeded) {
      return settled("bank_check", "Check email", "act", "Stripe has emailed you a link to confirm this bank account. The payment starts once you do. You have 10 days.");
    }
    const note =
      moving.method === "bank"
        ? `Your bank transfer started on ${shortDay(moving.startedOn)}. It can take up to 4 business days to clear. There’s nothing more to do.`
        : `Your card payment started on ${shortDay(moving.startedOn)} and is being processed. There’s nothing more to do.`;
    return settled("processing", "Processing", "moving", note);
  }
  if (invoice.state === "paid") return settled("paid", "Paid", "done", null);
  if (invoice.state === "overpaid") return settled("paid", "Paid", "done", "We received more than this invoice asked for. The office will sort out the difference with you.");
  if (invoice.state === "refunded") {
    // Part of it given back: still a paid invoice.
    if (invoice.refundedCents < invoice.amountCents) return settled("paid", "Paid", "done", `${formatCents(invoice.refundedCents)} of it was refunded or is on its way back.`);
    return settled("refunded", "Refunded", "quiet", null);
  }
  if (back && invoice.payable && invoice.payments.some((p) => p.status === "started")) {
    return settled("confirming", "Confirming", "moving", "Confirming your payment with Stripe. This page updates by itself.");
  }
  if (!invoice.payable) return settled("closed", "Closed", "quiet", "The contract was cancelled, so nothing more is due on this invoice.");

  const open = (kind: FaceKind, label: string, tone: FaceTone, note: string | null): InvoiceFace => ({ kind, tag: { label, tone }, note, pay: true });
  const last = lastPayment(invoice.payments, (p) => p.status !== "started");
  if (last?.status === "failed") {
    const note =
      last.method === "bank"
        ? "Your bank didn’t complete the transfer, so nothing was taken. Check the account, or pay another way."
        : "The card payment didn’t go through, so nothing was taken. Try again, or pay another way.";
    return open("failed", "Not paid", "alert", note);
  }
  if (last !== undefined && takenBack(last) > 0) return open("returned", "Due again", "alert", returnedNote(last));
  if (invoice.state === "overdue") return open("overdue", "Overdue", "alert", null);
  if (invoice.state === "part_paid") return open("part_paid", "Part paid", "act", null);
  return open("due", invoice.dueOn === null ? "Due" : `Due ${contractDay(invoice.dueOn)}`, "act", null);
}

const REVERSAL_WORDS: Record<Reversal["kind"], string> = {
  returned: "Returned by the bank",
  disputed: "Disputed",
  dispute_won: "Dispute settled",
  taken_back: "Taken back by the office",
};

/** Money that came in and went back, oldest payment first. A page someone only opened, or a failure, moved nothing. */
export function paymentHistory(payments: readonly HomeownerPayment[]): { text: string; cents: number }[] {
  return payments
    .filter((p) => p.status === "succeeded")
    .flatMap((p) => [
      { text: `${p.method === "other" ? "Payment" : methodName(p.method)} received${p.receivedOn === null ? "" : ` ${shortDay(p.receivedOn)}`}`, cents: p.amountCents },
      ...p.reversals.map((r) => ({ text: `${REVERSAL_WORDS[r.kind]} ${shortDay(r.on)}`, cents: r.kind === "dispute_won" ? r.amountCents : -r.amountCents })),
      ...p.refunds.map((r) => ({ text: `${r.pending ? "Refund on its way, asked for" : "Refunded"} ${shortDay(r.on)}`, cents: -r.amountCents })),
    ]);
}

/** What Stripe can take in one payment (0050's start_payment holds the same limits). */
export const canPayOnline = (cents: number) => cents >= 50 && cents <= 99_999_999;

const PLACES = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
/** "The second payment in your signed contract." */
export function placeText({ place, of }: { place: number; of: number }): string {
  if (of === 1) return "The payment in your signed contract.";
  const word = PLACES[place - 1];
  return word === undefined ? `Payment ${String(place)} of ${String(of)} in your signed contract.` : `The ${word} payment in your signed contract.`;
}

// ───────────────────────── The schedule ─────────────────────────

export type ScheduleRow = { place: number; name: string; amountCents: number; line: string; tag: { label: string; tone: FaceTone }; invoiceId: string | null; pay: boolean };

const SEGMENTS: Record<FaceKind, { state: TrackSegment["state"]; word: string }> = {
  void: { state: "next", word: "voided" },
  closed: { state: "next", word: "closed" },
  paid: { state: "paid", word: "paid" },
  refunded: { state: "paid", word: "refunded" },
  processing: { state: "processing", word: "on its way" },
  bank_check: { state: "processing", word: "on its way" },
  confirming: { state: "processing", word: "on its way" },
  due: { state: "due", word: "due" },
  part_paid: { state: "due", word: "part paid" },
  failed: { state: "problem", word: "not paid" },
  returned: { state: "problem", word: "due again" },
  overdue: { state: "problem", word: "overdue" },
};

function invoiceLine(invoice: HomeownerMoney, kind: FaceKind): string {
  const due = invoice.dueOn === null ? "Due" : `Due ${contractDay(invoice.dueOn)}`;
  switch (kind) {
    case "paid":
    case "refunded": {
      const last = lastPayment(invoice.payments, (p) => p.status === "succeeded");
      if (last?.receivedOn == null) return "Paid";
      return `Paid ${shortDay(last.receivedOn)}${last.method === "other" ? "" : last.method === "cash" ? " in cash" : ` by ${METHOD_WORDS[last.method]}`}`;
    }
    case "processing":
    case "confirming":
      return "Your payment is on its way";
    case "bank_check":
      return "Confirm your bank account from Stripe’s email";
    case "void":
      return `Invoice ${String(invoice.number)} was voided`;
    case "closed":
      return "The contract was cancelled";
    default:
      return due;
  }
}

/** Every payment in the contract's order, with the bar's pieces and its words for a screen reader. */
export function homeownerSchedule(contract: MyPayments, online: boolean): { rows: ScheduleRow[]; segments: TrackSegment[]; label: string } {
  const words = new Map<string, number>();
  const segments: TrackSegment[] = [];
  const rows = contract.rows.map((r): ScheduleRow => {
    const base = { place: r.place, name: r.name, amountCents: r.amountCents };
    if (r.invoice === null) {
      const word = contract.cancelled ? "not billed" : "coming up";
      words.set(word, (words.get(word) ?? 0) + 1);
      segments.push({ state: "next", cents: r.amountCents });
      const line = r.dueKind === "at_stage" ? `At this stage: ${r.stage ?? ""}` : r.dueOn === null ? "Due on signing" : contractDay(r.dueOn);
      return { ...base, line, tag: { label: contract.cancelled ? "Not billed" : "Coming up", tone: "quiet" }, invoiceId: null, pay: false };
    }
    const face = invoiceFace(r.invoice, { back: false });
    const { state, word } = SEGMENTS[face.kind];
    words.set(word, (words.get(word) ?? 0) + 1);
    segments.push({ state, cents: r.amountCents });
    const tag = face.kind === "due" ? { label: online ? "Pay now" : "Due", tone: "act" as const } : face.tag;
    return { ...base, line: invoiceLine(r.invoice, face.kind), tag, invoiceId: r.invoice.id, pay: face.pay };
  });
  return {
    rows,
    segments,
    label: `${String(rows.length)} ${rows.length === 1 ? "payment" : "payments"}: ${[...words].map(([word, n]) => `${String(n)} ${word}`).join(", ")}`,
  };
}

/** The amount beside Paid to date: what is due, else what is on its way, else what comes next. */
export function nextPayment(contract: MyPayments): { label: string; cents: number } {
  const invoices = contract.rows.flatMap((r) => (r.invoice === null ? [] : [r.invoice]));
  const due = invoices.find((i) => i.payable);
  if (due !== undefined) return { label: due.dueOn === null ? "Due" : `Due ${shortDay(due.dueOn)}`, cents: due.balanceCents };
  const moving = invoices.find((i) => i.state === "processing");
  if (moving !== undefined) return { label: "On its way", cents: moving.balanceCents };
  const next = contract.cancelled ? undefined : contract.rows.find((r) => r.invoice === null);
  if (next !== undefined) return { label: next.dueOn === null ? "Next payment" : `Next, ${shortDay(next.dueOn)}`, cents: next.amountCents };
  return { label: "Left to pay", cents: 0 };
}
