import { data, redirect } from "react-router";
import { TakePayment } from "~/components/payments/TakePayment";
import { requireArea } from "~/lib/auth/area-guard.server";
import { takePaymentPage } from "~/lib/quick-jobs.server";
import type { Route } from "./+types/office.jobs.$jobId.pay";

export function meta() {
  return [{ title: "Take payment · Command Center" }];
}

/** The page holds the customer's payment link: no cache keeps it. */
export function headers() {
  return { "Cache-Control": "private, no-store" };
}

/** Take payment for a quick job (Phase 5B spec §6) from the Quick job card. A job that isn't one goes to its panel. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const back = `/office/jobs/${params.jobId}`;
  const page = await takePaymentPage(session, params.jobId);
  if (page === null) throw redirect(back, { headers: session.headers });
  return data({ ...page, back }, { headers: session.headers });
}

export default function OfficeTakePayment({ loaderData }: Route.ComponentProps) {
  const { screen, phone, back } = loaderData;
  return <TakePayment key={screen.jobId} first={screen} phone={phone} back={back} crew={false} />;
}
