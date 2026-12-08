import { data } from "react-router";
import { getServerEnv } from "~/lib/env.server";
import { deliverDue } from "~/lib/outbound/queue.server";
import { resendTransportFromEnv } from "~/lib/outbound/resend.server";
import { isCronAuthorized } from "~/lib/outbound/rules";
import { createSupabaseAdminClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/api.cron.outbound";

/** Vercel Cron (every 5 minutes): retries queued email. Requires Authorization: Bearer CRON_SECRET. */
export async function loader({ request }: Route.LoaderArgs) {
  const env = getServerEnv();
  if (!isCronAuthorized(request.headers.get("Authorization"), env.CRON_SECRET)) {
    return data({ error: "Unauthorized" }, { status: 401 });
  }
  const summary = await deliverDue(
    createSupabaseAdminClient(),
    { limit: 50, leaseSeconds: 120, publicOrigin: env.PUBLIC_ORIGIN },
    resendTransportFromEnv(),
  );
  return data(summary, { headers: { "Cache-Control": "no-store" } });
}
