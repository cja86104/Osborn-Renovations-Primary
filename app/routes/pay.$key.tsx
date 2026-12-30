import { data, redirect, useActionData } from "react-router";
import { QuickPay } from "~/components/payments/QuickPay";
import { brandFrom } from "~/lib/brand.server";
import { formatDateTime } from "~/lib/clock";
import { getCompanyPublic } from "~/lib/company.server";
import { contractDay } from "~/lib/contracts";
import { PAY_HEADERS, payQuickJob, quickPayPage } from "~/lib/quick-jobs.server";
import { stripeStatus } from "~/lib/stripe/client.server";
import { createSupabaseAnonClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/pay.$key";

/**
 * A quick job's payment page (Phase 5B spec §7): whoever holds the link sees what it is for and the total, and pays by
 * card on Stripe's page with no login. Opening it never starts a payment: phones fetch a texted link to preview it.
 */
export function meta({ loaderData }: Route.MetaArgs) {
  const { view, brand } = loaderData;
  return [{ title: view === null ? brand.name : `${view.name} · ${brand.name}` }, { name: "robots", content: "noindex, nofollow" }];
}

export function headers() {
  return PAY_HEADERS;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const visitor = createSupabaseAnonClient();
  const [company, view] = await Promise.all([getCompanyPublic(visitor), quickPayPage(params.key)]);
  if (company === null) throw data("The company isn't set up yet.", { status: 503, headers: PAY_HEADERS });
  return data(
    {
      view,
      brand: brandFrom(company, (path) => visitor.storage.from("public-site").getPublicUrl(path).data.publicUrl),
      legalName: company.legal_name,
      paidText: view === null ? null : view.paidAt !== null ? formatDateTime(new Date(view.paidAt), company.timezone) : view.paidOn === null ? null : contractDay(view.paidOn),
      online: stripeStatus().state === "on",
      back: new URL(request.url).searchParams.get("back") === "1",
    },
    { status: view === null ? 404 : 200, headers: PAY_HEADERS },
  );
}

/** Pay by card: on to Stripe's page for the balance Postgres answers, or back here with why not. */
export async function action({ params }: Route.ActionArgs) {
  const refuse = (error: string, status: number) => data({ error }, { status, headers: PAY_HEADERS });
  let answer: Awaited<ReturnType<typeof payQuickJob>>;
  try {
    answer = await payQuickJob(params.key);
  } catch (error) {
    // The kind of error only: never the link, nor Stripe's own words.
    console.error(`A quick job's payment page couldn't be opened: ${error instanceof Error ? error.name : "unknown"}`);
    return refuse("The payment page couldn't be opened, and nothing was taken. Try again in a minute, or call us.", 502);
  }
  if ("refused" in answer) return refuse(answer.refused, 409);
  return redirect(answer.url, { headers: PAY_HEADERS });
}

export default function PayPage({ loaderData }: Route.ComponentProps) {
  const error = useActionData<typeof action>()?.error ?? null;
  return <QuickPay {...loaderData} error={error} />;
}
