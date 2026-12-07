import { assertNotProduction } from "../../../scripts/lib/production-guard";

export type TestEnv = { url: string; publishableKey: string; secretKey: string };

const NAMES = ["TEST_SUPABASE_URL", "TEST_SUPABASE_PUBLISHABLE_KEY", "TEST_SUPABASE_SECRET_KEY"] as const;

export function readTestEnv(raw: Record<string, string | undefined>): TestEnv {
  const missing = NAMES.filter((name) => (raw[name] ?? "").trim() === "");
  if (missing.length > 0) {
    throw new Error(`Integration tests need ${missing.join(", ")} in .env (Osborn Testing project).`);
  }
  const url = (raw.TEST_SUPABASE_URL ?? "").trim();
  assertNotProduction(url, "TEST_SUPABASE_URL");
  return {
    url,
    publishableKey: (raw.TEST_SUPABASE_PUBLISHABLE_KEY ?? "").trim(),
    secretKey: (raw.TEST_SUPABASE_SECRET_KEY ?? "").trim(),
  };
}

let cached: TestEnv | undefined;

/** Call at the top of every integration file's beforeAll. */
export function getTestEnv(): TestEnv {
  cached ??= readTestEnv(process.env);
  return cached;
}
