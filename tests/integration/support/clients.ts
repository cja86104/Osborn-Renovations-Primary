import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "~/lib/database.types";
import { getTestEnv } from "./env";

export type TestClient = SupabaseClient<Database>;

const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

/** Secret-key client for fixtures only. Bypasses RLS: never use it to assert permissions. */
export function adminClient(): TestClient {
  const env = getTestEnv();
  return createClient<Database>(env.url, env.secretKey, noSession);
}

/** Publishable-key client with no session: an anonymous visitor. */
export function anonClient(): TestClient {
  const env = getTestEnv();
  return createClient<Database>(env.url, env.publishableKey, noSession);
}
