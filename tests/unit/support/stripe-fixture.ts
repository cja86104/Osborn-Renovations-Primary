import type Stripe from "stripe";
import type { PaymentRow, StripePorts } from "~/lib/stripe/payments.server";

export const PAYMENT = "2f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";
export const ATTACHED: PaymentRow = {
  id: PAYMENT, status: "started", method: "bank", sessionId: "cs_1", createdAt: "2027-03-04T15:00:00.000Z",
  amountCents: 682667, invoiceId: "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e", invoiceNumber: 1004, invoiceName: "Cabinets installed", jobName: "Kitchen remodel", payerEmail: "dana@example.test",
};

type Intent = { status: string; next?: string | null; fee?: number | null; charge?: string | null };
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
            next_action: intent.next === undefined || intent.next === null ? null : { type: intent.next },
            latest_charge: intent.charge === null ? null : { id: intent.charge ?? "ch_1", balance_transaction: intent.fee === undefined || intent.fee === null ? null : { fee: intent.fee } },
          },
  } as unknown as Stripe.Checkout.Session;
}

export type Recorded = { payment: string; status: string; bankCheckNeeded: boolean; intentId: string | null; chargeId: string | null; feeCents: number | null };

/** Stripe and the ledger in memory: the ledger moves forward only, as record_payment_state does. */
export function stripeWorld(o: { row?: PaymentRow | null; now?: Stripe.Checkout.Session; expireFails?: boolean } = {}) {
  const world = {
    row: o.row === null ? null : { ...(o.row ?? ATTACHED) },
    now: o.now ?? session("open", false),
    calls: [] as string[],
    recorded: [] as Recorded[],
    created: [] as { params: Stripe.Checkout.SessionCreateParams; key: string }[],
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
  };
  return { world, ports };
}
