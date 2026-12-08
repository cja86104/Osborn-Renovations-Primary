import { redirect } from "react-router";
import { signOutThisDevice } from "~/lib/auth/session.server";
import { createSupabaseServerClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/auth.sign-out";

/** POST only, so a link or image elsewhere can't sign someone out. Signs out this device only. */
export async function action({ request }: Route.ActionArgs) {
  const { supabase, headers } = createSupabaseServerClient(request);
  await signOutThisDevice(supabase);
  throw redirect("/auth/sign-in", { headers });
}

export function loader() {
  throw redirect("/auth/sign-in");
}
