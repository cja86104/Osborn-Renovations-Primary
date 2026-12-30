import { data } from "react-router";
import { requireUser } from "~/lib/auth/session.server";
import { geocodeAddress } from "~/lib/geocode.server";
import { jobAddressSchema } from "~/lib/job-site.server";
import type { Route } from "./+types/api.geocode";

/**
 * The job forms' small map asks here where an address is (spec 2026-12-10 §4); the Census service has no CORS, so
 * the server asks it. Owner and office only: they are the only ones who edit jobs. Answers a GeocodeResult.
 */
export async function action({ request }: Route.ActionArgs) {
  const session = await requireUser(request);
  session.headers.set("Cache-Control", "private, no-store");
  if (session.user.role !== "owner" && session.user.role !== "office") {
    return data({ error: "Only owner or office can look up job addresses." }, { status: 403, headers: session.headers });
  }
  if (request.method !== "POST") return data({ error: "Use POST." }, { status: 405, headers: session.headers });
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return data({ error: "Send the address as a form." }, { status: 400, headers: session.headers });
  }
  const body = jobAddressSchema.safeParse(Object.fromEntries(form));
  if (!body.success) return data({ error: body.error.issues[0]?.message ?? "Check the address." }, { status: 400, headers: session.headers });
  return data(await geocodeAddress(body.data), { headers: session.headers });
}

/** With no signal this reads as a lookup that didn't answer: thrown, it would replace the page and what was typed in it. */
export async function clientAction({ serverAction }: Route.ClientActionArgs) {
  try {
    return await serverAction();
  } catch (error) {
    // A redirect to sign in still goes there.
    if (error instanceof Response) throw error;
    return { status: "unavailable" as const };
  }
}
