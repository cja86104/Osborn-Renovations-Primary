/**
 * Online payments (Phase 5A spec §7): Pay opens Stripe's page for the ledger's amount, and syncPayment records where a
 * payment stands by asking Stripe, whoever prompted it (a message, the cron, closing a page), so neither order nor
 * repeats matter. Postgres decides who may pay, how much, and what may follow what (0050).
 */
import type Stripe from "stripe";
import { z } from "zod";
import type { ServerCtx } from "~/lib/auth/session.server";
import { getServerEnv } from "~/lib/env.server";
import { normalizeId } from "~/lib/ids";
import { stripeSettings } from "~/lib/stripe/client.server";
import { createSupabaseAdminClient, type AppSupabaseClient } from "~/lib/supabase/server.server";

export type PaymentStatus = "started" | "processing" | "succeeded" | "failed" | "expired";
export type StripeState = { status: PaymentStatus; bankCheckNeeded: boolean; intentId: string | null; chargeId: string | null; feeCents: number | null };

/** A payment as the ledger holds it, with what its page shows. */
export type PaymentRow = {
  id: string;
  status: PaymentStatus;
  method: string;
  sessionId: string | null;
  createdAt: string;
  amountCents: number;
  invoiceId: string;
  invoiceNumber: number;
  invoiceName: string;
  jobName: string;
  payerEmail: string | null;
  /** A quick job's link key (0053): its customer pays from /pay, with no login. Null for a contract's invoice. */
  payKey: string | null;
};

/** Money going back, as Stripe tells it. `refund` is this app's own refund, null for one made in Stripe. */
export type StripeRefund = { id: string | null; amountCents: number; status: "pending" | "succeeded" | "failed"; refund: string | null };
export type StripeDispute = { id: string; amountCents: number; outcome: "taken" | "won" };

/** Stripe and the ledger, apart so every step can be tested without either. */
export type StripePorts = {
  payment(paymentId: string): Promise<PaymentRow | null>;
  create(params: Stripe.Checkout.SessionCreateParams, idempotencyKey: string): Promise<Stripe.Checkout.Session>;
  /** With the payment intent, its charge and the charge's fee. */
  retrieve(sessionId: string): Promise<Stripe.Checkout.Session>;
  expire(sessionId: string): Promise<Stripe.Checkout.Session>;
  attach(paymentId: string, session: Stripe.Checkout.Session): Promise<void>;
  record(paymentId: string, state: StripeState): Promise<boolean>;
  /** Everything Stripe has given back, and everything taken back from it, for one payment. */
  refunds(intentId: string): Promise<Stripe.Refund[]>;
  disputes(intentId: string): Promise<Stripe.Dispute[]>;
  createRefund(params: Stripe.RefundCreateParams, idempotencyKey: string): Promise<Stripe.Refund>;
  /** The payment's refunds that Stripe never confirmed having. */
  unsentRefunds(paymentId: string): Promise<{ id: string; amountCents: number }[]>;
  recordRefund(paymentId: string, refund: StripeRefund): Promise<void>;
  recordDispute(paymentId: string, dispute: StripeDispute): Promise<void>;
};

/** How long Stripe's page stays open. */
const PAGE_OPEN_MS = 60 * 60 * 1000;
const EXPIRED: StripeState = { status: "expired", bankCheckNeeded: false, intentId: null, chargeId: null, feeCents: null };

// ───────────────────────── Reading Stripe ─────────────────────────

/** Where a payment stands, from its page. Throws on anything it doesn't know: a guess could lose or invent money. */
export function stripeState(session: Stripe.Checkout.Session): StripeState {
  const intent = session.payment_intent !== null && typeof session.payment_intent === "object" ? session.payment_intent : null;
  const charge = intent !== null && intent.latest_charge !== null && typeof intent.latest_charge === "object" ? intent.latest_charge : null;
  const balance = charge !== null && charge.balance_transaction !== null && typeof charge.balance_transaction === "object" ? charge.balance_transaction : null;
  const known = { bankCheckNeeded: false, intentId: intent?.id ?? null, chargeId: charge?.id ?? null, feeCents: balance?.fee ?? null };
  if (session.status === "open") return { ...known, status: "started" };
  if (session.status === "expired") return { ...known, status: "expired" };
  if (session.status === "complete") {
    if (session.payment_status === "paid" || intent?.status === "succeeded") return { ...known, status: "succeeded" };
    switch (intent?.status) {
      case "processing":
      case "requires_confirmation":
        return { ...known, status: "processing" };
      case "requires_action":
        // Bank details typed by hand: Stripe emails a link, and the homeowner has 10 days to confirm the account.
        return { ...known, status: "processing", bankCheckNeeded: intent.next_action?.type === "verify_with_microdeposits" };
      case "requires_payment_method":
      case "canceled":
        return { ...known, status: "failed" };
    }
  }
  throw new Error(`Stripe page ${session.id} is in a state this app doesn't know: ${String(session.status)}, ${session.payment_status}, ${intent?.status ?? "no payment"}`);
}

/** The page is still open and the last card tried on it was declined: the customer can use another there. */
export function declinedOn(session: Stripe.Checkout.Session): boolean {
  const intent = session.payment_intent;
  return session.status === "open" && intent !== null && typeof intent === "object" && intent.last_payment_error !== null;
}

/** Stripe took another amount than the ledger asked for: nothing is recorded, and the log says so on every try. */
export class StripeAmountError extends Error {
  override name = "StripeAmountError";
}

/** Where a payment stands, refused when money moved for anything but the ledger's amount in dollars. */
function standing(row: PaymentRow, session: Stripe.Checkout.Session): StripeState {
  const state = stripeState(session);
  if ((state.status === "processing" || state.status === "succeeded") && (session.amount_total !== row.amountCents || session.currency !== "usd")) {
    throw new StripeAmountError(`Stripe page ${session.id} isn't for payment ${row.id}'s amount.`);
  }
  return state;
}

const dollars = (what: string, currency: string) => {
  if (currency !== "usd") throw new StripeAmountError(`${what} isn't in dollars.`);
};

/** A Stripe refund as the ledger keeps it. Throws on a status this app doesn't know. */
export function refundState(r: Stripe.Refund): StripeRefund {
  dollars(`Refund ${r.id}`, r.currency);
  const own = z.uuid().safeParse(r.metadata?.refund_id);
  const base = { id: r.id, amountCents: r.amount, refund: own.success ? own.data : null };
  switch (r.status) {
    case "pending":
    case "requires_action":
      return { ...base, status: "pending" };
    case "succeeded":
      return { ...base, status: "succeeded" };
    case "failed":
    case "canceled":
      return { ...base, status: "failed" };
    default:
      throw new Error(`Refund ${r.id} is in a state this app doesn't know: ${String(r.status)}`);
  }
}

/**
 * A Stripe dispute as the ledger keeps it: the money was taken, or came back. Null while no money has moved: an
 * inquiry (`warning_`), or one Stripe's prevention stopped before it took anything.
 */
export function disputeState(d: Stripe.Dispute): StripeDispute | null {
  dollars(`Dispute ${d.id}`, d.currency);
  const taken = { id: d.id, amountCents: d.amount, outcome: "taken" } as const;
  switch (d.status) {
    case "warning_needs_response":
    case "warning_under_review":
    case "warning_closed":
      return null;
    case "prevented":
      return d.balance_transactions.reduce((sum, t) => sum + t.amount, 0) < 0 ? taken : null;
    case "needs_response":
    case "under_review":
    case "lost":
    case "appeal_needs_response":
    case "appeal_under_review":
      return taken;
    case "won":
      // Postgres puts back only what it had seen taken: an inquiry can be won too, and took nothing.
      return { ...taken, outcome: "won" };
    default:
      throw new Error(`Dispute ${d.id} is in a state this app doesn't know: ${String(d.status)}`);
  }
}

/** Sends one of this app's refunds to Stripe and records the answer; the same refund always asks with the same key. */
export async function sendRefund(ports: StripePorts, paymentId: string, intentId: string, refund: { id: string; amountCents: number }): Promise<"sent" | "refused"> {
  let made: Stripe.Refund;
  try {
    made = await ports.createRefund({ payment_intent: intentId, amount: refund.amountCents, metadata: { payment_id: paymentId, refund_id: refund.id } }, refund.id);
  } catch (error) {
    // Refused outright: there is no refund. Without an answer there may be one, and syncPayment finds or repeats it.
    if (!refusedByStripe(error)) throw error;
    await ports.recordRefund(paymentId, { id: null, amountCents: refund.amountCents, status: "failed", refund: refund.id });
    return "refused";
  }
  const state = refundState(made);
  await ports.recordRefund(paymentId, state);
  return state.status === "failed" ? "refused" : "sent";
}

/** Refunds and disputes of a received payment: records what Stripe has, then sends any refund it never got. */
async function syncMoneyBack(ports: StripePorts, paymentId: string, intentId: string): Promise<void> {
  const [made, disputed] = await Promise.all([ports.refunds(intentId), ports.disputes(intentId)]);
  for (const r of made) await ports.recordRefund(paymentId, refundState(r));
  for (const refund of await ports.unsentRefunds(paymentId)) await sendRefund(ports, paymentId, intentId, refund);
  for (const d of disputed) {
    const state = disputeState(d);
    if (state !== null) await ports.recordDispute(paymentId, state);
  }
}

/** Asks Stripe where a payment stands, its refunds and disputes included, and records it. A payment this installation doesn't have is ignored. Answers whether a card was just declined on a page still open, which ends nothing. */
export async function syncPayment(ports: StripePorts, paymentId: string, now: Date): Promise<{ declined: boolean }> {
  const row = await ports.payment(paymentId);
  if (row === null || (row.method !== "bank" && row.method !== "card")) return { declined: false };
  if (row.sessionId === null) {
    // Its page was never kept, so nobody has the address and nobody can pay it.
    if (row.status === "started" && now.getTime() - Date.parse(row.createdAt) > PAGE_OPEN_MS) await ports.record(row.id, EXPIRED);
    return { declined: false };
  }
  const session = await ports.retrieve(row.sessionId);
  const state = standing(row, session);
  await ports.record(row.id, state);
  if (state.status === "succeeded" && state.intentId !== null) await syncMoneyBack(ports, row.id, state.intentId);
  return { declined: declinedOn(session) };
}

/** Closes a payment's open page. When it was paid first, that is recorded instead and answered. */
export async function closeCheckout(ports: StripePorts, paymentId: string): Promise<"closed" | "paid" | "processing"> {
  const row = await ports.payment(paymentId);
  if (row === null) return "closed";
  let status = row.status;
  if (status === "started") {
    let state = EXPIRED;
    if (row.sessionId !== null) {
      try {
        state = standing(row, await ports.expire(row.sessionId));
      } catch (error) {
        // Stripe closes only an open page: it was paid or ran out in the meantime, or Stripe didn't answer.
        state = standing(row, await ports.retrieve(row.sessionId));
        if (state.status === "started") throw error;
      }
    }
    await ports.record(row.id, state);
    status = state.status;
  }
  return status === "succeeded" ? "paid" : status === "processing" ? "processing" : "closed";
}

// ───────────────────────── Pay ─────────────────────────

const REFUSALS = {
  not_billable: "This invoice can't be paid now. Reload the page, or call the office.",
  paid: "This invoice is already paid.",
  processing: "A payment for this invoice is already on its way.",
  cards_off: "Cards aren't taken for this invoice. Pay by bank transfer or check.",
  card_limit: "Cards aren't taken for this amount. Pay by bank transfer or check.",
  not_online: "This amount can't be paid online. Pay by check, or call the office.",
  too_many: "That's a lot of tries in a few minutes. Wait ten minutes, then try again.",
  busy: "Someone else is paying this invoice right now. Reload the page.",
} as const;
/** Every refusal in words; a quick job's customer has no invoice or portal to be told about. */
export type PayWords = Record<keyof typeof REFUSALS, string>;
export type StartAnswer = { ok: true; payment: string; sessionUrl: string | null } | { ok: false; close: string } | { ok: false; reason: Exclude<keyof typeof REFUSALS, "busy"> };

/** Everything here comes from the payment's own row, so asking again for the same payment asks for the same page. */
export function checkoutParams(row: PaymentRow, origin: string): Stripe.Checkout.SessionCreateParams {
  const page = row.payKey === null ? `${origin}/portal/invoices/${row.invoiceId}` : `${origin}/pay/${row.payKey}`;
  const metadata = { payment_id: row.id };
  return {
    mode: "payment",
    submit_type: "pay",
    allowed_payment_method_types: [row.method === "card" ? "card" : "us_bank_account"],
    line_items: [
      { quantity: 1, price_data: { currency: "usd", unit_amount: row.amountCents, product_data: row.payKey === null ? { name: `Invoice ${String(row.invoiceNumber)}: ${row.invoiceName}`, description: row.jobName } : { name: row.invoiceName } } },
    ],
    // Anyone holding a quick job's link can open its page, so the customer's email is never on it.
    ...(row.payerEmail === null || row.payKey !== null ? {} : { customer_email: row.payerEmail }),
    success_url: `${page}?back=1`,
    cancel_url: row.payKey === null ? page : `${page}?left=1`,
    expires_at: Math.floor((Date.parse(row.createdAt) + PAGE_OPEN_MS) / 1000),
    // The invoice is in dollars and is paid in dollars.
    adaptive_pricing: { enabled: false },
    metadata,
    payment_intent_data: { metadata },
  };
}

/** Stripe said no for good. A 409 means the same request is still being worked on, so it may yet go through. */
const refusedByStripe = (error: unknown) => error instanceof Error && "type" in error && error.type === "StripeInvalidRequestError" && !("statusCode" in error && error.statusCode === 409);

/** Opens Stripe's page for what `start` answers: the ledger's amount, one page per invoice. */
export async function startOnlinePaymentWith(ports: StripePorts, start: () => Promise<StartAnswer>, origin: string, now: Date, words: PayWords = REFUSALS): Promise<{ url: string } | { refused: string }> {
  // Closing another page, or one too old to open, is followed by a second try; more than that means someone else is tapping too.
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const answer = await start();
    if (!answer.ok) {
      if ("reason" in answer) return { refused: words[answer.reason] };
      const closed = await closeCheckout(ports, answer.close);
      if (closed !== "closed") return { refused: words[closed] };
      continue;
    }
    if (answer.sessionUrl !== null) return { url: answer.sessionUrl };
    const row = await ports.payment(answer.payment);
    if (row === null) throw new Error("the payment just started is gone");
    // Stripe opens a page for at least 30 minutes; one asked for again later than that starts afresh.
    if (now.getTime() - Date.parse(row.createdAt) > PAGE_OPEN_MS / 2 - 60_000) {
      await ports.record(row.id, EXPIRED);
      continue;
    }
    let session: Stripe.Checkout.Session;
    try {
      session = await ports.create(checkoutParams(row, origin), row.id);
    } catch (error) {
      // Refused outright: there is no page. Without an answer there may be one, and the same key finds it again.
      if (refusedByStripe(error)) await ports.record(row.id, EXPIRED);
      throw error;
    }
    if (session.url === null) throw new Error(`Stripe page ${session.id} has no address`);
    try {
      await ports.attach(row.id, session);
    } catch (error) {
      // Nobody has its address: close it, so nobody ever can pay on it.
      await ports.expire(session.id).catch(() => undefined);
      throw error;
    }
    return { url: session.url };
  }
  return { refused: words.busy };
}

// ───────────────────────── With Stripe and the database ─────────────────────────

export function stripePorts(admin: AppSupabaseClient, client: Stripe): StripePorts {
  const EXPAND = ["payment_intent.latest_charge.balance_transaction"];
  return {
    async payment(id) {
      const { data, error } = await admin
        .from("payments")
        .select("id, status, method, stripe_session_id, created_at, amount_cents, paid_by, invoice:invoices!payments_invoice_id_fkey(id, number, name, revision_id, link_key, job:jobs!invoices_job_id_fkey(name))")
        .eq("id", id)
        .maybeSingle();
      if (error !== null) throw new Error(`read a payment: ${error.message}`);
      if (data === null) return null;
      let payerEmail: string | null = null;
      if (data.paid_by !== null && data.invoice.revision_id !== null) {
        const signer = await admin
          .from("signing_requests")
          .select("signer_email")
          .eq("document_kind", "contract")
          .eq("document_id", data.invoice.revision_id)
          .eq("user_id", data.paid_by)
          .maybeSingle();
        if (signer.error !== null) throw new Error(`read who is paying: ${signer.error.message}`);
        payerEmail = signer.data?.signer_email ?? null;
      }
      return {
        id: data.id,
        status: paymentStatus.parse(data.status),
        method: data.method,
        sessionId: data.stripe_session_id,
        createdAt: data.created_at,
        amountCents: data.amount_cents,
        invoiceId: data.invoice.id,
        invoiceNumber: data.invoice.number,
        invoiceName: data.invoice.name,
        jobName: data.invoice.job.name,
        payerEmail,
        payKey: data.invoice.link_key,
      };
    },
    create: (params, idempotencyKey) => client.checkout.sessions.create(params, { idempotencyKey }),
    retrieve: (id) => client.checkout.sessions.retrieve(id, { expand: EXPAND }),
    expire: (id) => client.checkout.sessions.expire(id, { expand: EXPAND }),
    async attach(payment, session) {
      const { error } = await admin.rpc("attach_checkout_session", {
        p_payment: payment,
        p_session: session.id,
        p_url: session.url ?? "",
        p_expires_at: new Date(session.expires_at * 1000).toISOString(),
      });
      if (error !== null) throw new Error(`keep Stripe's page: ${error.message}`);
    },
    async record(payment, s) {
      const { data, error } = await admin.rpc("record_payment_state", {
        p_payment: payment,
        p_status: s.status,
        p_bank_check: s.bankCheckNeeded,
        ...(s.intentId === null ? {} : { p_intent: s.intentId }),
        ...(s.chargeId === null ? {} : { p_charge: s.chargeId }),
        ...(s.feeCents === null ? {} : { p_fee_cents: s.feeCents }),
      });
      if (error !== null) throw new Error(`record a payment: ${error.message}`);
      return data;
    },
    refunds: async (intentId) => (await client.refunds.list({ payment_intent: intentId, limit: 100 })).data.reverse(),
    disputes: async (intentId) => (await client.disputes.list({ payment_intent: intentId, limit: 100 })).data.reverse(),
    createRefund: (params, idempotencyKey) => client.refunds.create(params, { idempotencyKey }),
    async unsentRefunds(payment) {
      const { data, error } = await admin.from("refunds").select("id, amount_cents").eq("payment_id", payment).eq("status", "pending").is("stripe_refund_id", null).order("created_at");
      if (error !== null) throw new Error(`read refunds to send: ${error.message}`);
      return data.map((r) => ({ id: r.id, amountCents: r.amount_cents }));
    },
    async recordRefund(payment, r) {
      const { error } = await admin.rpc("record_refund_state", {
        p_payment: payment,
        p_amount_cents: r.amountCents,
        p_status: r.status,
        ...(r.id === null ? {} : { p_stripe_refund: r.id }),
        ...(r.refund === null ? {} : { p_refund: r.refund }),
      });
      if (error !== null) throw new Error(`record a refund: ${error.message}`);
    },
    async recordDispute(payment, d) {
      const { error } = await admin.rpc("record_dispute", { p_payment: payment, p_dispute: d.id, p_amount_cents: d.amountCents, p_outcome: d.outcome });
      if (error !== null) throw new Error(`record a dispute: ${error.message}`);
    },
  };
}

/** The payment behind a Stripe payment id: the ledger knows it, or Stripe's own note on it does. Null for neither. */
export async function paymentOfIntent(admin: AppSupabaseClient, client: Stripe, intentId: string): Promise<string | null> {
  const { data, error } = await admin.from("payments").select("id").eq("stripe_payment_intent_id", intentId).maybeSingle();
  if (error !== null) throw new Error(`find a payment: ${error.message}`);
  if (data !== null) return data.id;
  const id = z.uuid().safeParse((await client.paymentIntents.retrieve(intentId)).metadata.payment_id);
  return id.success ? id.data : null;
}

const paymentStatus = z.enum(["started", "processing", "succeeded", "failed", "expired"]);
const startAnswerSchema = z.union([
  z.object({ ok: z.literal(true), payment: z.uuid(), session_url: z.string().nullable() }),
  z.object({ ok: z.literal(false), close: z.uuid() }),
  z.object({ ok: z.literal(false), reason: z.enum(["not_billable", "paid", "processing", "cards_off", "card_limit", "not_online", "too_many"]) }),
]);

/** What `start_payment` and `start_quick_payment` answer. */
export function startAnswer(raw: unknown): StartAnswer {
  const a = startAnswerSchema.parse(raw);
  return a.ok ? { ok: true, payment: a.payment, sessionUrl: a.session_url } : a;
}

/** Pay (a homeowner who signed): where to send them, or why not. */
export async function startOnlinePayment(ctx: ServerCtx, invoiceId: string, method: "bank" | "card"): Promise<{ url: string } | { refused: string }> {
  const id = normalizeId(invoiceId);
  if (id === null) return { refused: REFUSALS.not_billable };
  const settings = stripeSettings();
  if (settings === null) return { refused: REFUSALS.not_online };
  return startOnlinePaymentWith(
    stripePorts(createSupabaseAdminClient(), settings.client),
    async () => {
      const { data, error } = await ctx.supabase.rpc("start_payment", { p_invoice: id, p_method: method });
      if (error?.code === "42501") return { ok: false, reason: "not_billable" };
      if (error !== null) throw new Error(`start a payment: ${error.message}`);
      return startAnswer(data);
    },
    new URL(getServerEnv().PUBLIC_ORIGIN).origin,
    new Date(),
  );
}

/**
 * Closes the pages homeowners have open on an invoice, or on any invoice of a contract, before it is voided or
 * cancelled (owner and office: the ledger's row rules show nobody else a payment). A page Stripe can't close now is
 * reported and left: Postgres refuses to void an invoice with one, and money that lands on a void invoice is reported
 * to the owners.
 */
export async function closeOpenPages(ctx: ServerCtx, of: { invoice: string } | { contract: string }): Promise<void> {
  const open = ctx.supabase.from("payments").select("id, invoice:invoices!payments_invoice_id_fkey!inner(contract_id)").eq("status", "started");
  const { data, error } = await ("invoice" in of ? open.eq("invoice_id", of.invoice) : open.eq("invoice.contract_id", of.contract));
  if (error !== null) throw new Error(`list open payment pages: ${error.message}`);
  if (data.length === 0) return;
  const settings = stripeSettings();
  if (settings === null) return;
  const ports = stripePorts(createSupabaseAdminClient(), settings.client);
  for (const { id } of data) {
    try {
      await closeCheckout(ports, id);
    } catch (failure) {
      console.error(`The page of payment ${id} couldn't be closed: ${failure instanceof Error ? failure.name : "unknown"}`);
    }
  }
}

/** The cron: asks Stripe about payments past their time, at most 20 a run, each on its own. */
export async function checkPayments(admin: AppSupabaseClient): Promise<{ checked: number; failed: number }> {
  const result = { checked: 0, failed: 0 };
  const settings = stripeSettings();
  if (settings === null) return result;
  const { data, error } = await admin.rpc("payments_to_check", { p_limit: 20 });
  if (error !== null) throw new Error(`list payments to check: ${error.message}`);
  const ports = stripePorts(admin, settings.client);
  for (const id of data) {
    try {
      await syncPayment(ports, id, new Date());
      result.checked += 1;
    } catch (failure) {
      result.failed += 1;
      console.error(`Payment ${id} couldn't be checked with Stripe: ${failure instanceof Error ? failure.name : "unknown"}`);
    }
  }
  return result;
}
