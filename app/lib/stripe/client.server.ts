/** Stripe for this installation (Phase 5A spec §10): server only; its keys come from the environment and are never shown. */
import Stripe from "stripe";
import { ConfigError, parseStripeEnv } from "~/lib/env.server";

export type StripeSettings = { client: Stripe; webhookSecret: string; mode: "test" | "live" };

let cached: StripeSettings | null | undefined;

/** Null while neither key is set; throws ConfigError when the keys don't fit together. */
export function stripeSettings(): StripeSettings | null {
  if (cached === undefined) {
    const env = parseStripeEnv(process.env);
    cached =
      env === null
        ? null
        : {
            // The API version is pinned here, so upgrading the package never changes what Stripe answers unnoticed.
            client: new Stripe(env.secretKey, { apiVersion: "2026-12-16.endive", maxNetworkRetries: 2, timeout: 10_000 }),
            webhookSecret: env.webhookSecret,
            mode: env.mode,
          };
  }
  return cached;
}

export type StripeStatus = { state: "off" } | { state: "on"; mode: "test" | "live" } | { state: "broken"; names: string[] };

/** For Settings · Payments: whether online payments are connected, and which settings to fix when they aren't right. */
export function stripeStatus(): StripeStatus {
  try {
    const settings = stripeSettings();
    return settings === null ? { state: "off" } : { state: "on", mode: settings.mode };
  } catch (error) {
    if (error instanceof ConfigError) return { state: "broken", names: [...error.missing, ...error.invalid] };
    throw error;
  }
}
