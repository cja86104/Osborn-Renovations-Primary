import { assertNotProduction } from "./production-guard.ts";

const NEEDED = [
  "TEST_SUPABASE_URL",
  "TEST_SUPABASE_PUBLISHABLE_KEY",
  "TEST_SUPABASE_SECRET_KEY",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "CRON_SECRET",
] as const;

/**
 * The server environment for local development and browser tests: Osborn Testing's keys under the
 * names the app reads, and the local origin. Production keys in the same file are never used.
 */
export function devEnvFrom(raw: Record<string, string | undefined>, port: number): Record<string, string> {
  const missing = NEEDED.filter((name) => (raw[name] ?? "").trim() === "");
  if (missing.length > 0) throw new Error(`Local development needs ${missing.join(", ")} in .env.local.`);
  const url = (raw.TEST_SUPABASE_URL ?? "").trim();
  assertNotProduction(url, "TEST_SUPABASE_URL");
  if ((raw.STRIPE_MODE ?? "").trim() === "live" || /^(sk|rk)_live_/.test((raw.STRIPE_SECRET_KEY ?? "").trim())) {
    throw new Error("Local development never uses live Stripe keys. Put the test ones in .env.local.");
  }
  return {
    SUPABASE_URL: url,
    SUPABASE_PUBLISHABLE_KEY: (raw.TEST_SUPABASE_PUBLISHABLE_KEY ?? "").trim(),
    SUPABASE_SECRET_KEY: (raw.TEST_SUPABASE_SECRET_KEY ?? "").trim(),
    PUBLIC_ORIGIN: `http://localhost:${String(port)}`,
    RESEND_API_KEY: (raw.RESEND_API_KEY ?? "").trim(),
    EMAIL_FROM: (raw.EMAIL_FROM ?? "").trim(),
    CRON_SECRET: (raw.CRON_SECRET ?? "").trim(),
  };
}
