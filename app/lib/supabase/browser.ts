import { createBrowserClient } from "@supabase/ssr";
import type { PublicEnv } from "~/lib/env.public";
import type { Database } from "~/lib/database.types";

/** Browser-side client for the signed-in visitor. Configuration comes from the root loader's PublicEnv. */
export function createSupabaseBrowserClient(env: PublicEnv) {
  return createBrowserClient<Database>(env.supabaseUrl, env.supabasePublishableKey);
}
