import { redirect } from "react-router";
import { z } from "zod";
import { safeRedirectPath } from "~/lib/auth/redirects";
import { createSupabaseServerClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/auth.callback";

const otpType = z.enum(["email", "magiclink", "signup", "invite", "recovery", "email_change"]);

/**
 * Where email links land. Supports both Supabase link styles:
 *  - token_hash + type (works when the email is opened on another device), and
 *  - code (PKCE; same browser that requested the link).
 */
export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const next = safeRedirectPath(url.searchParams.get("next"), "/office");
  const { supabase, headers } = createSupabaseServerClient(request);

  const tokenHash = url.searchParams.get("token_hash");
  const type = otpType.safeParse(url.searchParams.get("type"));
  const code = url.searchParams.get("code");

  let ok = false;
  if (tokenHash !== null && tokenHash.length <= 500 && type.success) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type.data });
    ok = error === null;
  } else if (code !== null && code.length <= 500) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    ok = error === null;
  }

  if (!ok) throw redirect("/auth/sign-in?reason=link-expired", { headers });
  throw redirect(next, { headers });
}
