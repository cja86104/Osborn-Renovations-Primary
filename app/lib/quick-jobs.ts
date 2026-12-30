/**
 * Quick jobs (Phase 5B), browser-safe: the shapes of what Postgres answers about one (0054) and where its payment
 * stands, for the customer's page and for whoever is going. Every amount is Postgres's; a field that isn't listed
 * here is refused, so a fee, a name or an email can't slip onto a screen that mustn't show it.
 */
import { formatClock } from "~/lib/clock";
import { formatCents } from "~/lib/money";
import { METHOD_WORDS, METHODS, shapeInvoiceRow, shortDay, STATE_TAGS, stateOf, type FaceTone, type InvoiceRow, type PaymentMethod } from "~/lib/payments";
import { ProposalShapeError, shapeParts } from "~/lib/proposals";

const { obj, arr, str, strOrNull, int, oneOf, bool } = shapeParts;

function only(o: Record<string, unknown>, allowed: readonly string[], path: string): void {
  const extra = Object.keys(o).filter((k) => !allowed.includes(k));
  if (extra.length > 0) throw new ProposalShapeError(`${path} holds more than it should: ${extra.join(", ")}`);
}

const methodOf = (o: Record<string, unknown>, path: string): PaymentMethod | null => (o.method === null ? null : oneOf(o, "method", METHODS, path));

export type QuickPay = {
  state: "open" | "processing" | "paid" | "replaced";
  /** What's wrong, as office wrote it. */
  name: string;
  /** Company calendar dates (YYYY-MM-DD). */
  day: string;
  number: number;
  amountCents: number;
  balanceCents: number;
  /** When a card went through; a check or cash has only its day. */
  paidAt: string | null;
  paidOn: string | null;
  method: PaymentMethod | null;
  refundedCents: number;
  /** The payment under way. For the server, which asks Stripe about it. */
  livePayment: string | null;
  /** The last card tried on the page that is still open was declined. */
  declined: boolean;
};

/** Checks and converts what `quick_pay_view` answers. */
export function shapeQuickPay(raw: unknown): QuickPay {
  const P = "quick pay";
  const o = obj(raw, P);
  only(o, ["state", "name", "day", "number", "amount_cents", "balance_cents", "paid_at", "paid_on", "method", "refunded_cents", "live_payment", "declined"], P);
  return {
    state: oneOf(o, "state", ["open", "processing", "paid", "replaced"], P),
    name: str(o, "name", P),
    day: str(o, "day", P),
    number: int(o, "number", P),
    amountCents: int(o, "amount_cents", P),
    balanceCents: int(o, "balance_cents", P),
    paidAt: strOrNull(o, "paid_at", P),
    paidOn: strOrNull(o, "paid_on", P),
    method: methodOf(o, P),
    refundedCents: int(o, "refunded_cents", P),
    livePayment: strOrNull(o, "live_payment", P),
    declined: bool(o, "declined", P),
  };
}

/** The customer's page: `opened` is whether Stripe's page is open for it. The payment's id stays on the server. */
export type QuickPayPage = Omit<QuickPay, "livePayment"> & { opened: boolean };
export type PayFace = "pay" | "confirming" | "declined" | "paid" | "replaced" | "offline";

/** Where the customer's page stands. `back`: on the way back from Stripe after paying, which proves nothing by itself. */
export function payFace(view: QuickPayPage, { back, online }: { back: boolean; online: boolean }): PayFace {
  if (view.state === "paid" || view.state === "replaced") return view.state;
  if (view.state === "processing") return "confirming";
  if (view.opened && view.declined) return "declined";
  if (view.opened && back) return "confirming";
  return online ? "pay" : "offline";
}

export type QuickTotal = {
  invoice: string;
  /** The link's key; null in Today's list, which has no link. */
  key: string | null;
  state: QuickPay["state"];
  amountCents: number;
  balanceCents: number;
  livePayment: string | null;
  declined: boolean;
  paidAt: string | null;
  paidOn: string | null;
  method: PaymentMethod | null;
};
export type QuickTake = {
  jobId: string;
  name: string;
  scheduledAt: string;
  calledOff: boolean;
  customerName: string | null;
  customerPhone: string | null;
  address: { line1: string | null; line2: string | null; city: string | null; region: string | null; postalCode: string | null };
  total: QuickTotal | null;
};

/** Checks and converts what `quick_job_for_taker` answers, and each job `my_quick_jobs` lists. */
export function shapeQuickTake(raw: unknown): QuickTake {
  const T = "quick job";
  const o = obj(raw, T);
  only(o, ["job_id", "name", "scheduled_at", "called_off", "customer_name", "customer_phone", "address", "total"], T);
  const a = obj(o.address, `${T}.address`);
  only(a, ["line1", "line2", "city", "region", "postal_code"], `${T}.address`);
  return {
    jobId: str(o, "job_id", T),
    name: str(o, "name", T),
    scheduledAt: str(o, "scheduled_at", T),
    calledOff: bool(o, "called_off", T),
    customerName: strOrNull(o, "customer_name", T),
    customerPhone: strOrNull(o, "customer_phone", T),
    address: { line1: strOrNull(a, "line1", T), line2: strOrNull(a, "line2", T), city: strOrNull(a, "city", T), region: strOrNull(a, "region", T), postalCode: strOrNull(a, "postal_code", T) },
    total: o.total === null ? null : shapeTotal(o.total, `${T}.total`),
  };
}

function shapeTotal(raw: unknown, path: string): QuickTotal {
  const o = obj(raw, path);
  only(o, ["invoice", "key", "state", "amount_cents", "balance_cents", "live_payment", "declined", "paid_at", "paid_on", "method"], path);
  return {
    invoice: str(o, "invoice", path),
    key: o.key === undefined ? null : str(o, "key", path),
    state: oneOf(o, "state", ["open", "processing", "paid", "replaced"], path),
    amountCents: int(o, "amount_cents", path),
    balanceCents: int(o, "balance_cents", path),
    livePayment: strOrNull(o, "live_payment", path),
    declined: bool(o, "declined", path),
    paidAt: strOrNull(o, "paid_at", path),
    paidOn: strOrNull(o, "paid_on", path),
    method: methodOf(o, path),
  };
}

export type QuickFace = "total" | "code" | "paying" | "declined" | "paid" | "called_off" | "cards_off";

/** What the screen of whoever is going shows. */
export function quickFace(take: QuickTake, { online }: { online: boolean }): QuickFace {
  if (take.calledOff) return "called_off";
  const { total } = take;
  if (total === null) return "total";
  if (total.state === "paid") return "paid";
  if (total.livePayment !== null) return total.declined ? "declined" : "paying";
  return online ? "code" : "cards_off";
}

const LONG_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
/** "Thursday, March 4, 2027", for a company calendar date. */
export const longDay = (day: string) => LONG_DAY.format(new Date(`${day}T12:00:00Z`));

// ───────────────────────── The Quick job card (owner and office) ─────────────────────────

export type QuickCardTotal = InvoiceRow & { amountCents: number; key: string; setBy: string | null; setAt: string; livePayment: string | null; declined: boolean };
export type QuickCard = {
  jobId: string;
  /** The company's date today. */
  today: string;
  scheduledAt: string;
  customerName: string | null;
  going: string[];
  calledOff: { at: string; by: string | null; reason: string } | null;
  total: QuickCardTotal | null;
};

/** Checks and converts what `quick_job_card` answers (0054). */
export function shapeQuickCard(raw: unknown): QuickCard {
  const C = "quick job card";
  const o = obj(raw, C);
  only(o, ["job_id", "today", "scheduled_at", "customer_name", "going", "called_off", "total"], C);
  const off = o.called_off === null ? null : obj(o.called_off, `${C}.called_off`);
  const total = o.total === null ? null : obj(o.total, `${C}.total`);
  return {
    jobId: str(o, "job_id", C),
    today: str(o, "today", C),
    scheduledAt: str(o, "scheduled_at", C),
    customerName: strOrNull(o, "customer_name", C),
    going: arr(o.going, `${C}.going`).map((v) => {
      if (typeof v !== "string") throw new ProposalShapeError(`${C}.going must be names`);
      return v;
    }),
    calledOff: off === null ? null : { at: str(off, "at", C), by: strOrNull(off, "by", C), reason: str(off, "reason", C) },
    total:
      total === null
        ? null
        : {
            ...shapeInvoiceRow(total, `${C}.total`),
            amountCents: int(total, "amount_cents", C),
            key: str(total, "key", C),
            setBy: strOrNull(total, "set_by", C),
            setAt: str(total, "set_at", C),
            livePayment: strOrNull(total, "live_payment", C),
            declined: bool(total, "declined", C),
          },
  };
}

/** "Thu, Mar 4, 1:30 PM" in the company's time zone. */
export function whenText(at: string, timeZone: string): string {
  const instant = new Date(at);
  const { time, meridiem } = formatClock(instant, timeZone);
  const day = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(instant);
  return `${day}, ${time} ${meridiem}`;
}
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
/** "Marcus", "Marcus and Ben": the people going, by first name. */
export function firstNames(names: readonly string[]): string {
  const first = names.map(firstName);
  return first.length < 2 ? (first[0] ?? "") : `${first.slice(0, -1).join(", ")} and ${first.at(-1) ?? ""}`;
}

const daysLate = (due: string, today: string) => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / 86_400_000);

/** The card's tag. `jobStatus` is the job's own, shown until there is a total. */
export function quickTag(card: QuickCard, jobStatus: string): { label: string; tone: FaceTone } {
  if (card.calledOff !== null) return { label: "Called off", tone: "quiet" };
  const { total } = card;
  if (total === null) return { label: jobStatus, tone: "quiet" };
  const state = stateOf(total);
  if (state === "sent") return { label: "Not paid", tone: "act" };
  if (state === "overdue" && total.dueOn !== null) {
    const days = daysLate(total.dueOn, card.today);
    return { label: `Overdue ${String(days)} ${days === 1 ? "day" : "days"}`, tone: "alert" };
  }
  return STATE_TAGS[state];
}

/** What the card writes out, on the server, in the company's time zone. `paidAt`: when a card payment went through. */
export function quickCardTexts(card: QuickCard, timeZone: string, paidAt: string | null) {
  const { total, calledOff } = card;
  const paid = total?.payments.filter((p) => p.status === "succeeded").at(-1);
  // Without the weekday: "Mar 4, 2:48 PM".
  const moment = (at: string) => whenText(at, timeZone).replace(/^\w+, /, "");
  const setToday = total !== null && whenText(total.setAt, timeZone).split(", ")[1] === shortDay(card.today);
  return {
    when: whenText(card.scheduledAt, timeZone),
    set: total === null ? null : `Set${total.setBy === null ? "" : ` by ${firstName(total.setBy)}`}, ${setToday ? moment(total.setAt).replace(/^.*?, /, "") : moment(total.setAt)}`,
    calledOff: calledOff === null ? null : `${calledOff.reason.replace(/[.\s]+$/, "")}. Called off${calledOff.by === null ? "" : ` by ${calledOff.by}`}, ${moment(calledOff.at).replace(/, [^,]*$/, "")}.`,
    paid:
      paid === undefined
        ? null
        : [
            paidAt === null ? shortDay(paid.receivedOn) : moment(paidAt),
            paid.method === "check" && paid.reference !== null ? `check ${paid.reference}` : METHOD_WORDS[paid.method],
            ...(paid.feeCents === null ? [] : [`Stripe fee ${formatCents(paid.feeCents)}`]),
            ...(paid.recordedBy === null ? [] : [`recorded by ${paid.recordedBy}`]),
          ].join(" · "),
  };
}
export type QuickCardTexts = ReturnType<typeof quickCardTexts>;
