/**
 * Stripe's messages (Phase 5A spec §7.6–§7.8). A message only says that something happened to a payment: where the
 * payment stands is then asked of Stripe (syncPayment). Nothing a message holds is logged or stored but its id and type.
 */
import type Stripe from "stripe";
import { z } from "zod";
import type { StripeSettings } from "~/lib/stripe/client.server";
import { paymentOfIntent, stripePorts, syncPayment, type StripePorts } from "~/lib/stripe/payments.server";
import type { AppSupabaseClient } from "~/lib/supabase/server.server";

export type WebhookPorts = {
  settings: StripeSettings | null;
  /** True while the message still has work to do. */
  begin(id: string, type: string): Promise<boolean>;
  finish(id: string, error: string | null): Promise<void>;
  /** The payment behind one of Stripe's payment ids, null when it isn't one of ours. */
  paymentOfIntent(intentId: string): Promise<string | null>;
  payments: StripePorts;
};

/** What a message is about: a payment, or the Stripe payment id to find it by. Null when it names neither; undefined for a kind this app doesn't use. */
type About = { payment: string } | { intent: string } | null | undefined;
function aboutOf(event: Stripe.Event): About {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.async_payment_failed":
    case "checkout.session.expired": {
      const id = z.uuid().safeParse(event.data.object.metadata?.payment_id);
      return id.success ? { payment: id.data } : null;
    }
    case "charge.refunded":
    case "refund.updated":
    case "refund.failed":
    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed": {
      const intent = event.data.object.payment_intent;
      return intent === null ? null : { intent: typeof intent === "string" ? intent : intent.id };
    }
    default:
      return undefined;
  }
}

/** The answer Stripe gets: 400 not Stripe's, 503 not set up, 200 done, repeated or not for us, 500 send it again. */
export async function handleStripeMessage(ports: WebhookPorts, rawBody: string, signature: string | null): Promise<200 | 400 | 500 | 503> {
  const { settings } = ports;
  if (settings === null) return 503;
  let event: Stripe.Event;
  try {
    event = await settings.client.webhooks.constructEventAsync(rawBody, signature ?? "", settings.webhookSecret);
  } catch {
    console.warn("A message to the Stripe address was refused: its signature isn't valid.");
    return 400;
  }
  const about = aboutOf(event);
  if (about === undefined || event.livemode !== (settings.mode === "live")) return 200;
  try {
    if (!(await ports.begin(event.id, event.type))) return 200;
    const payment = about === null ? null : "payment" in about ? about.payment : await ports.paymentOfIntent(about.intent);
    // One about no payment here (Stripe's own test message, another app on the account) is only noted as arrived.
    if (payment !== null) await syncPayment(ports.payments, payment, new Date());
    await ports.finish(event.id, null);
    return 200;
  } catch (error) {
    // The kind of error only: its words could repeat what the message held.
    const kind = error instanceof Error ? error.name : "unknown";
    console.error(`Stripe message ${event.id} (${event.type}) couldn't be recorded: ${kind}. Stripe sends it again.`);
    await ports.finish(event.id, kind).catch(() => undefined);
    return 500;
  }
}

export function webhookPorts(admin: AppSupabaseClient, settings: StripeSettings): WebhookPorts {
  return {
    settings,
    async begin(id, type) {
      const { data, error } = await admin.rpc("begin_stripe_event", { p_id: id, p_type: type });
      if (error !== null) throw new Error(`begin a Stripe message: ${error.message}`);
      return data;
    },
    async finish(id, failure) {
      const { error } = await admin.rpc("finish_stripe_event", { p_id: id, ...(failure === null ? {} : { p_error: failure }) });
      if (error !== null) throw new Error(`finish a Stripe message: ${error.message}`);
    },
    paymentOfIntent: (intentId) => paymentOfIntent(admin, settings.client, intentId),
    payments: stripePorts(admin, settings.client),
  };
}

/** When the last message arrived, for Settings · Payments; null when none has. */
export async function lastStripeMessageAt(admin: AppSupabaseClient): Promise<string | null> {
  const { data, error } = await admin.from("stripe_events").select("received_at").order("received_at", { ascending: false }).limit(1).maybeSingle();
  if (error !== null) throw new Error(`read the last Stripe message: ${error.message}`);
  return data?.received_at ?? null;
}
