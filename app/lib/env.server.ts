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
