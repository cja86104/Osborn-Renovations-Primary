import { redirect } from "react-router";
import { createSupabaseServerClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/auth.sign-out";

/** POST only, so a link or image elsewhere can't sign someone out. */
export async function action({ request }: Route.ActionArgs) {
  const { supabase, headers } = createSupabaseServerClient(request);
  await supabase.auth.signOut();
  throw redirect("/auth/sign-in", { headers });
}

export function loader() {
  throw redirect("/auth/sign-in");
}
