import { redirect } from "react-router";
import { homeOrSignIn } from "~/lib/auth/landing";
import { requireUser } from "~/lib/auth/session.server";
import { createSupabaseServerClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/_index";

/**
 * The bare "/" address has no page until the public website (Phase 2B). It sends a signed-in person to their own
 * area (owner and office the Command Center, homeowners the portal, subs the trade partner portal, crew the field)
 * and a signed-out visitor to sign-in. Every "go home" default in the app points here.
 */
export async function loader({ request }: Route.LoaderArgs) {
  const { supabase, headers } = createSupabaseServerClient(request);
  const { data: auth } = await supabase.auth.getUser();
  if (auth.user === null) throw redirect(homeOrSignIn(null), { headers });
  const session = await requireUser(request);
  throw redirect(homeOrSignIn(session.user.role), { headers: session.headers });
}
