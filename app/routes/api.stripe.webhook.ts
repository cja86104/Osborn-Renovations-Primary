import { data } from "react-router";
import { ConfigError } from "~/lib/env.server";
import { stripeSettings, type StripeSettings } from "~/lib/stripe/client.server";
import { handleStripeMessage, webhookPorts } from "~/lib/stripe/webhook.server";
import { createSupabaseAdminClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/api.stripe.webhook";

const answer = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/** Stripe's messages. Only Stripe can use it: the signature is checked on the body exactly as it arrived. */
export async function action({ request }: Route.ActionArgs) {
  if (request.method !== "POST") return answer(405);
  let settings: StripeSettings | null;
  try {
    settings = stripeSettings();
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    console.error(error.message);
    return answer(503);
  }
  if (settings === null) return answer(503);
  const body = await request.text();
  return answer(await handleStripeMessage(webhookPorts(createSupabaseAdminClient(), settings), body, request.headers.get("Stripe-Signature")));
}

/** Opening the address in a browser shows that it answers, and nothing else. */
export function loader() {
  return data({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
