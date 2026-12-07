import type { ServerEnv } from "./env.server";

export type PublicEnv = {
  supabaseUrl: string;
  supabasePublishableKey: string;
  publicOrigin: string;
};

export function toPublicEnv(env: ServerEnv): PublicEnv {
  return {
    supabaseUrl: env.SUPABASE_URL,
    supabasePublishableKey: env.SUPABASE_PUBLISHABLE_KEY,
    publicOrigin: env.PUBLIC_ORIGIN,
  };
}
