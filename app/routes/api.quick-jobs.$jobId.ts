import { data } from "react-router";
import { requireUser } from "~/lib/auth/session.server";
import type { TakeAnswer } from "~/lib/quick-jobs";
import { takePaymentScreen, takePaymentTotal, takeTotalSchema } from "~/lib/quick-jobs.server";
import type { Route } from "./+types/api.quick-jobs.$jobId";

const NO_STORE = "private, no-store";

/**
 * Where a quick job's payment stands, for Take payment (Phase 5B spec §6). Postgres decides who may ask: owner,
 * office, and active crew on that job. Anyone else, or someone just taken off it, is told only that it's gone.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireUser(request);
  session.headers.set("Cache-Control", NO_STORE);
  const screen = await takePaymentScreen(session, params.jobId);
  const answer: TakeAnswer = screen === null ? { kind: "gone" } : { kind: "screen", screen, refused: null };
  return data(answer, { headers: session.headers });
}

/** Sets or changes the total: `{ cents, replaces }` as JSON. */
export async function action({ request, params }: Route.ActionArgs) {
  const session = await requireUser(request);
  session.headers.set("Cache-Control", NO_STORE);
  if (request.method !== "POST") return data({ error: "Use POST." }, { status: 405, headers: session.headers });
  const body: unknown = await request.json().catch(() => null);
  const input = takeTotalSchema.safeParse(body);
  if (!input.success) return data({ error: "Check the total." }, { status: 400, headers: session.headers });
  return data(await takePaymentTotal(session, params.jobId, input.data), { headers: session.headers });
}
