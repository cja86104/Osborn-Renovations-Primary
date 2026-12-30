import { data, redirect } from "react-router";
import { TakePayment } from "~/components/payments/TakePayment";
import { requireArea } from "~/lib/auth/area-guard.server";
import { takePaymentPage } from "~/lib/quick-jobs.server";
import type { Route } from "./+types/field.jobs.$jobId.pay";

export function meta() {
  return [{ title: "Take payment" }];
}

/** The page holds the customer's payment link: no cache keeps it. */
export function headers() {
  return { "Cache-Control": "private, no-store" };
}

/** Take payment for a quick job (Phase 5B spec §6): crew on that job. Anyone else goes to Today. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "field");
  const back = "/field";
  const page = await takePaymentPage(session, params.jobId);
  if (page === null) throw redirect(back, { headers: session.headers });
  return data({ ...page, back }, { headers: session.headers });
}

export default function FieldTakePayment({ loaderData }: Route.ComponentProps) {
  const { screen, phone, back } = loaderData;
  return <TakePayment key={screen.jobId} first={screen} phone={phone} back={back} crew={true} />;
}
