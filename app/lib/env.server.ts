import { z } from "zod";

const SERVER_ENV_NAMES = [
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "PUBLIC_ORIGIN",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "CRON_SECRET",
] as const;

const nonEmpty = z.string().trim().min(1);

function isAllowedOrigin(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") return false;
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && url.hostname === "localhost";
}

const serverEnvSchema = z.object({
  SUPABASE_URL: z.url({ protocol: /^https$/ }),
  SUPABASE_PUBLISHABLE_KEY: nonEmpty,
  SUPABASE_SECRET_KEY: nonEmpty,
  PUBLIC_ORIGIN: nonEmpty.refine(isAllowedOrigin, "must be an https origin (http allowed only for localhost)"),
  RESEND_API_KEY: nonEmpty,
  EMAIL_FROM: nonEmpty.refine((v) => v.includes("@"), "must contain an email address"),
  CRON_SECRET: z.string().min(24, "must be at least 24 characters"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export class ConfigError extends Error {
  readonly missing: string[];
  readonly invalid: string[];

  constructor(missing: string[], invalid: string[]) {
    const parts: string[] = [];
    if (missing.length > 0) parts.push(`missing: ${missing.join(", ")}`);
    if (invalid.length > 0) parts.push(`invalid: ${invalid.join(", ")}`);
    super(`Server configuration error (${parts.join("; ")})`);
    this.name = "ConfigError";
    this.missing = missing;
    this.invalid = invalid;
  }
}

export function parseServerEnv(raw: Record<string, string | undefined>): ServerEnv {
  const missing = SERVER_ENV_NAMES.filter((name) => {
    const value = raw[name];
    return value === undefined || value.trim() === "";
  });
  const picked = Object.fromEntries(SERVER_ENV_NAMES.map((name) => [name, raw[name]]));
  const result = serverEnvSchema.safeParse(picked);
  if (result.success && missing.length === 0) return result.data;
  const invalid = result.success
    ? []
    : [...new Set(result.error.issues.map((issue) => String(issue.path[0])))].filter(
        (name) => !missing.includes(name as (typeof SERVER_ENV_NAMES)[number]),
      );
  throw new ConfigError([...missing], invalid);
}

let cached: ServerEnv | undefined;

export function getServerEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}

/** Stripe's keys and mode, or null while online payments aren't set up. */
export type StripeEnv = { secretKey: string; webhookSecret: string; mode: "test" | "live" };

/**
 * Both keys or neither. Test mode unless STRIPE_MODE is live, which only the production deployment may use; the secret
 * key has to be of that mode. Kept apart from the server environment, so a mistyped Stripe key stops online payments
 * and never the whole app.
 */
export function parseStripeEnv(raw: Record<string, string | undefined>): StripeEnv | null {
  const read = (name: string) => (raw[name] ?? "").trim();
  const secretKey = read("STRIPE_SECRET_KEY");
  const webhookSecret = read("STRIPE_WEBHOOK_SECRET");
  if (secretKey === "" && webhookSecret === "") return null;
  if (secretKey === "" || webhookSecret === "") throw new ConfigError([secretKey === "" ? "STRIPE_SECRET_KEY" : "STRIPE_WEBHOOK_SECRET"], []);
  const mode = read("STRIPE_MODE") || "test";
  if (mode !== "test" && mode !== "live") throw new ConfigError([], ["STRIPE_MODE"]);
  if (mode === "live" && raw.VERCEL_ENV !== "production") throw new ConfigError([], ["STRIPE_MODE"]);
  const invalid = [
    ...(new RegExp(`^(sk|rk)_${mode}_`).test(secretKey) ? [] : ["STRIPE_SECRET_KEY"]),
    ...(webhookSecret.startsWith("whsec_") ? [] : ["STRIPE_WEBHOOK_SECRET"]),
  ];
  if (invalid.length > 0) throw new ConfigError([], invalid);
  return { secretKey, webhookSecret, mode };
}
