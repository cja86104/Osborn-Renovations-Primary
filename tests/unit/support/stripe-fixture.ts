import type Stripe from "stripe";
import type { PaymentRow, StripeDispute, StripePorts, StripeRefund } from "~/lib/stripe/payments.server";

export const PAYMENT = "2f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";
export const ATTACHED: PaymentRow = {
  id: PAYMENT, status: "started", method: "bank", sessionId: "cs_1", createdAt: "2027-03-04T15:00:00.000Z",
  amountCents: 682667, invoiceId: "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e", invoiceNumber: 1004, invoiceName: "Cabinets installed", jobName: "Kitchen remodel", payerEmail: "dana@example.test", payKey: null,
};

type Intent = { status: string; next?: string | null; fee?: number | null; charge?: string | null; error?: string };
/** A Checkout session as Stripe answers it, with only what this app reads. */
export function session(status: "open" | "complete" | "expired", paid: boolean, intent: Intent | null = null, id = "cs_1"): Stripe.Checkout.Session {
  return {
    id,
    status,
    payment_status: paid ? "paid" : "unpaid",
    url: status === "open" ? `https://checkout.example.test/${id}` : null,
    expires_at: 1804176000,
    amount_total: ATTACHED.amountCents,
    currency: "usd",
    metadata: { payment_id: PAYMENT },
    payment_intent:
      intent === null
        ? null
        : {
            id: "pi_1",
            status: intent.status,
            last_payment_error: intent.error === undefined ? null : { type: "card_error", code: intent.error },
            next_action: intent.next === undefined || intent.next === null ? null : { type: intent.next },
            latest_charge: intent.charge === null ? null : { id: intent.charge ?? "ch_1", balance_transaction: intent.fee === undefined || intent.fee === null ? null : { fee: intent.fee } },
          },
  } as unknown as Stripe.Checkout.Session;
}

/** A refund and a dispute as Stripe answers them, with only what this app reads. */
export const stripeRefund = (id: string, status: string, o: { amount?: number; own?: string; currency?: string } = {}): Stripe.Refund =>
  ({ id, status, amount: o.amount ?? 5000, currency: o.currency ?? "usd", metadata: o.own === undefined ? {} : { refund_id: o.own } }) as unknown as Stripe.Refund;
export const stripeDispute = (id: string, status: string, o: { amount?: number; moved?: number[]; currency?: string } = {}): Stripe.Dispute =>
  ({ id, status, amount: o.amount ?? ATTACHED.amountCents, currency: o.currency ?? "usd", balance_transactions: (o.moved ?? []).map((amount) => ({ amount })) }) as unknown as Stripe.Dispute;

export type Recorded = { payment: string; status: string; bankCheckNeeded: boolean; intentId: string | null; chargeId: string | null; feeCents: number | null };

/** Stripe and the ledger in memory: the ledger moves forward only, as record_payment_state does. */
export function stripeWorld(o: { row?: PaymentRow | null; now?: Stripe.Checkout.Session; expireFails?: boolean } = {}) {
  const world = {
    row: o.row === null ? null : { ...(o.row ?? ATTACHED) },
    now: o.now ?? session("open", false),
    calls: [] as string[],
    recorded: [] as Recorded[],
    created: [] as { params: Stripe.Checkout.SessionCreateParams; key: string }[],
    /** At Stripe: what it has given back and what was disputed. */
    refunds: [] as Stripe.Refund[],
    disputes: [] as Stripe.Dispute[],
    /** In the ledger: refunds not known to be at Stripe, and what was recorded. */
    unsent: [] as { id: string; amountCents: number }[],
    sentRefunds: [] as { params: Stripe.RefundCreateParams; key: string }[],
    moneyBack: [] as (StripeRefund | StripeDispute)[],
  };
  const ports: StripePorts = {
    payment: (id) => Promise.resolve(world.row !== null && id === world.row.id ? { ...world.row } : null),
    retrieve: (id) => { world.calls.push(`retrieve ${id}`); return Promise.resolve(world.now); },
    expire: (id) => {
      world.calls.push(`expire ${id}`);
      if (o.expireFails === true) return Promise.reject(new Error("not open"));
      world.now = session("expired", false);
      return Promise.resolve(world.now);
    },
    create: (params, key) => { world.created.push({ params, key }); return Promise.resolve(session("open", false)); },
    attach: (_payment, s) => { world.calls.push(`attach ${s.id}`); if (world.row !== null) world.row.sessionId = s.id; return Promise.resolve(); },
    record: (payment, state) => {
      const row = world.row;
      if (row === null) return Promise.resolve(false);
      const moves = row.status === "started" ? state.status !== "started" : row.status === "processing" ? state.status === "succeeded" || state.status === "failed" : row.status !== "succeeded" && state.status === "succeeded";
      if (moves) { row.status = state.status; world.recorded.push({ payment, ...state }); }
      return Promise.resolve(moves);
    },
    refunds: () => Promise.resolve([...world.refunds]),
    disputes: () => Promise.resolve([...world.disputes]),
    createRefund: (params, key) => {
      world.sentRefunds.push({ params, key });
      const made = world.refunds.find((r) => r.metadata?.refund_id === key) ?? stripeRefund(`re_${key}`, "pending", { amount: params.amount ?? 0, own: key });
      if (!world.refunds.includes(made)) world.refunds.push(made);
      return Promise.resolve(made);
    },
    unsentRefunds: () => Promise.resolve([...world.unsent]),
    recordRefund: (_payment, r) => { world.moneyBack.push(r); if (r.refund !== null) world.unsent = world.unsent.filter((u) => u.id !== r.refund); return Promise.resolve(); },
    recordDispute: (_payment, d) => { world.moneyBack.push(d); return Promise.resolve(); },
  };
  return { world, ports };
}
