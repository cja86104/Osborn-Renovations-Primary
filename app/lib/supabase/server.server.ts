import { createServerClient, parseCookieHeader, serializeCookieHeader } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "~/lib/database.types";
import { getServerEnv } from "~/lib/env.server";
import { withReadLimit } from "~/lib/supabase/read-limit.server";
import { withRealErrors } from "~/lib/supabase/real-errors.server";

export type AppSupabaseClient = SupabaseClient<Database>;

/** Every client gives up a read that gets no answer and asks once more; fetch is looked up when it is used. */
const limitedFetch = withReadLimit((input, init) => fetch(input, init));

/**
 * A Supabase client acting as the visitor of this request (cookie session, publishable key).
 * Any cookies or cache headers it needs to send back are collected in `headers`; every response
 * built from this request must include them.
 */
export function createSupabaseServerClient(request: Request): { supabase: AppSupabaseClient; headers: Headers } {
  const env = getServerEnv();
  const headers = new Headers();
  const supabase = withRealErrors(createServerClient<Database>(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    global: { fetch: limitedFetch },
    cookies: {
      getAll() {
        return parseCookieHeader(request.headers.get("Cookie") ?? "");
      },
      setAll(cookies, cacheHeaders) {
        for (const { name, value, options } of cookies) {
          headers.append("Set-Cookie", serializeCookieHeader(name, value, options));
        }
        for (const [key, value] of Object.entries(cacheHeaders)) {
          headers.set(key, value);
        }
      },
    },
  }));
  return { supabase, headers };
}

/**
 * A session-less client with the publishable key, for data anonymous visitors may read (such as the
 * public company projection). It never touches the visitor's cookies, so it cannot race a session refresh.
 */
export function createSupabaseAnonClient(): AppSupabaseClient {
  const env = getServerEnv();
  return withRealErrors(createClient<Database>(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    global: { fetch: limitedFetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }));
}

/**
 * Secret-key client that bypasses row-level security. Only for: the outbound delivery worker,
 * the bootstrap script, and looking up an invitation by token hash.
 */
export function createSupabaseAdminClient(): AppSupabaseClient {
  const env = getServerEnv();
  return withRealErrors(createClient<Database>(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    global: { fetch: limitedFetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }));
}
