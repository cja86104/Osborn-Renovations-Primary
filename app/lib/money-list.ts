/**
 * The Money screen (Phase 5A Task 8; locked mockups Money and MoneyPhone): every invoice across jobs. Browser-safe.
 * Balances and states are Postgres's (`money_list`, 0050); this only sorts, counts and totals the invoices.
 */
import { nameList } from "~/lib/contracts";
import { INVOICE_STATES, shortDay, STATE_TAGS, type FaceTone } from "~/lib/payments";
import { ProposalShapeError, shapeParts } from "~/lib/proposals";

const { obj, arr, str, strOrNull, int, oneOf, bool } = shapeParts;

export const MONEY_SHOWS = ["review", "open", "overdue", "processing", "paid"] as const;
export type MoneyShow = (typeof MONEY_SHOWS)[number];
export const SHOW_LABELS: Record<MoneyShow, string> = { review: "To review", open: "Open", overdue: "Overdue", processing: "Processing", paid: "Paid" };

/** Paid invoices shown at a time; Show more adds as many again. */
export const PAID_PAGE = 50;

type MoneyInvoice = {
  id: string;
  number: number;
  /** What it bills; "Quick job" for a quick job, whose name is the job's. */
  name: string;
  jobId: string;
  jobName: string;
  homeowners: string;
  state: (typeof INVOICE_STATES)[number];
  paidCents: number;
  balanceCents: number;
  processingCents: number;
  refundedCents: number;
  dueOn: string | null;
  lastReceivedOn: string | null;
};
export type MoneyRow = {
  id: string;
  number: number;
  name: string;
  jobId: string;
  jobName: string;
  homeowners: string;
  balanceCents: number;
  /** Null until it is sent: an invoice is due the day it is sent. */
  dueOn: string | null;
  tag: { label: string; tone: FaceTone };
};
export type MoneyPage = {
  owed: { cents: number; count: number };
  /** `days`: how late the oldest one is. */
  overdue: { cents: number; count: number; days: number };
  processing: { cents: number; count: number };
  review: { cents: number; count: number };
  counts: Record<MoneyShow, number>;
  /** All the invoices listed, whatever is shown. */
  total: number;
  rows: MoneyRow[];
  /** Paid invoices not shown yet. */
  hidden: number;
};

/** Checks and converts what `money_list` answers; throws ProposalShapeError on anything else. */
export function shapeMoneyList(raw: unknown): { today: string; invoices: MoneyInvoice[] } {
  const o = obj(raw, "money");
  return {
    today: str(o, "today", "money"),
    invoices: arr(o.invoices, "money.invoices").map((v, i) => {
      const path = `money.invoices[${String(i)}]`;
      const r = obj(v, path);
      return {
        id: str(r, "id", path),
        number: int(r, "number", path),
        name: bool(r, "quick", path) ? "Quick job" : str(r, "name", path),
        jobId: str(r, "job_id", path),
        jobName: str(r, "job_name", path),
        homeowners: nameList(
          arr(r.homeowners, `${path}.homeowners`).map((n) => {
            if (typeof n !== "string") throw new ProposalShapeError(`${path}.homeowners must be names`);
            return n;
          }),
        ),
        state: oneOf(r, "state", INVOICE_STATES, path),
        paidCents: int(r, "paid_cents", path),
        balanceCents: int(r, "balance_cents", path),
        processingCents: int(r, "processing_cents", path),
        refundedCents: int(r, "refunded_cents", path),
        dueOn: strOrNull(r, "due_on", path),
        lastReceivedOn: strOrNull(r, "last_received_on", path),
      };
    }),
  };
}

/** Where an invoice is listed. A void one with no money on it isn't: nobody has anything to do about it. */
const LISTED: Record<MoneyInvoice["state"], MoneyShow | null> = {
  review: "review",
  sent: "open",
  part_paid: "open",
  overdue: "overdue",
  processing: "processing",
  paid: "paid",
  refunded: "paid",
  overpaid: "paid",
  void: null,
};

/** What needs someone first: overpaid (an owner refunds it), overdue, due, to review, on its way, then paid. */
const ORDER: Record<MoneyInvoice["state"], number> = { overpaid: 0, overdue: 1, sent: 2, part_paid: 2, review: 3, processing: 4, paid: 5, refunded: 5, void: 6 };

/** Part paid with nothing left to pay: its contract was cancelled, so it is settled. */
const settled = (i: MoneyInvoice) => i.state === "paid" || i.state === "refunded" || (i.state === "part_paid" && i.balanceCents === 0);
const listedAs = (i: MoneyInvoice): MoneyShow | null => (settled(i) ? "paid" : LISTED[i.state]);
const orderOf = (i: MoneyInvoice): number => (settled(i) ? ORDER.paid : ORDER[i.state]);

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const daysText = (days: number) => `${String(days)} ${days === 1 ? "day" : "days"}`;
const sum = (invoices: readonly MoneyInvoice[], cents: (i: MoneyInvoice) => number) => invoices.reduce((total, i) => total + cents(i), 0);

function compare(a: MoneyInvoice, b: MoneyInvoice): number {
  const order = orderOf(a) - orderOf(b);
  if (order !== 0) return order;
  // Paid: the newest money first. Everything else: what has waited longest first.
  if (settled(a)) return (b.lastReceivedOn ?? "").localeCompare(a.lastReceivedOn ?? "") || b.number - a.number;
  return (a.dueOn ?? "").localeCompare(b.dueOn ?? "") || a.number - b.number;
}

function tagOf(i: MoneyInvoice, today: string): MoneyRow["tag"] {
  if (i.state === "overdue" && i.dueOn !== null) return { ...STATE_TAGS.overdue, label: `Overdue ${daysText(daysBetween(i.dueOn, today))}` };
  if (i.state === "sent" && i.dueOn === today) return { ...STATE_TAGS.sent, label: "Due today" };
  // Part of it given back: still a paid invoice, as on the job's Payments card.
  const paid = i.state === "paid" || (i.state === "refunded" && i.refundedCents < i.paidCents);
  if (paid) return { ...STATE_TAGS.paid, label: `Paid ${shortDay(i.lastReceivedOn)}`.trimEnd() };
  return STATE_TAGS[i.state];
}

/** The page: totals and counts over every invoice, and the rows for what is shown. `pages` of paid ones. */
export function moneyPage({ today, invoices }: ReturnType<typeof shapeMoneyList>, show: MoneyShow | null, pages: number): MoneyPage {
  const listed = invoices.filter((i) => listedAs(i) !== null).sort(compare);
  const group = (s: MoneyShow) => listed.filter((i) => listedAs(i) === s);
  const [review, overdue, processing] = [group("review"), group("overdue"), group("processing")];
  const owed = [...group("open"), ...overdue];
  const shown = show === null ? listed : group(show);
  // An overpaid one is always shown: it needs an owner.
  const hidden = new Set(shown.filter(settled).slice(pages * PAID_PAGE).map((i) => i.id));
  return {
    owed: { cents: sum(owed, (i) => i.balanceCents), count: owed.length },
    overdue: {
      cents: sum(overdue, (i) => i.balanceCents),
      count: overdue.length,
      days: Math.max(0, ...overdue.map((i) => (i.dueOn === null ? 0 : daysBetween(i.dueOn, today)))),
    },
    processing: { cents: sum(processing, (i) => i.processingCents), count: processing.length },
    review: { cents: sum(review, (i) => i.balanceCents), count: review.length },
    counts: { review: review.length, open: owed.length - overdue.length, overdue: overdue.length, processing: processing.length, paid: group("paid").length },
    total: listed.length,
    rows: shown
      .filter((i) => !hidden.has(i.id))
      .map((i) => ({
        id: i.id,
        number: i.number,
        name: i.name,
        jobId: i.jobId,
        jobName: i.jobName,
        homeowners: i.homeowners,
        balanceCents: i.balanceCents,
        dueOn: i.state === "review" ? null : i.dueOn,
        tag: tagOf(i, today),
      })),
    hidden: hidden.size,
  };
}

/** The line under each total. */
export function moneyLines(page: MoneyPage): { owed: string; overdue: string; processing: string; review: string } {
  const many = (n: number, one: string, more: string) => `${String(n)} ${n === 1 ? one : more}`;
  return {
    owed: page.owed.count === 0 ? "Nothing sent and unpaid" : `${many(page.owed.count, "invoice", "invoices")} sent and unpaid`,
    overdue: page.overdue.count === 0 ? "Nothing late" : `${String(page.overdue.count)} of them, ${page.overdue.count === 1 ? "" : "the oldest "}${daysText(page.overdue.days)} late`,
    processing: page.processing.count === 0 ? "Nothing clearing" : `${many(page.processing.count, "payment", "payments")} clearing`,
    review: page.review.count === 0 ? "Nothing waiting" : `${many(page.review.count, "invoice", "invoices")} waiting for you`,
  };
}
