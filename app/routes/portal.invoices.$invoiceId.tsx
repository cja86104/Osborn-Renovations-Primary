import { data, Link, redirect, useActionData } from "react-router";
import { z } from "zod";
import { InvoicePay } from "~/components/payments/InvoicePay";
import { ScheduleTrack } from "~/components/payments/ScheduleTrack";
import { requireArea } from "~/lib/auth/area-guard.server";
import { getBrand } from "~/lib/brand.server";
import { canPayOnline, homeownerSchedule, invoiceFace, paymentHistory, placeText } from "~/lib/homeowner-payments";
import { invoiceForHomeowner, myPayments } from "~/lib/invoices.server";
import { formatCents } from "~/lib/money";
import { whyDue } from "~/lib/payments";
import { stripeStatus } from "~/lib/stripe/client.server";
import { startOnlinePayment } from "~/lib/stripe/payments.server";
import type { Route } from "./+types/portal.invoices.$invoiceId";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Invoice ${String(loaderData.invoice.number)} · ${loaderData.invoice.name}` }];
}

/** A homeowner's invoice (Phase 5A spec §6): only for those who signed its contract, and only once it is sent. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "portal");
  const [invoice, mine, brand] = await Promise.all([invoiceForHomeowner(session, params.invoiceId), myPayments(session), getBrand(session.supabase)]);
  if (invoice === null) throw data("This invoice isn't available.", { status: 404, headers: session.headers });
  if (brand === null) throw data("The company isn't set up yet.", { status: 503, headers: session.headers });
  return data(
    {
      invoice,
      contract: mine.find((c) => c.jobId === invoice.jobId) ?? null,
      phone: brand.phone,
      online: stripeStatus().state === "on",
      back: new URL(request.url).searchParams.get("back") === "1",
    },
    { headers: session.headers },
  );
}

const payForm = z.object({ method: z.enum(["bank", "card"]) });

/** Pay: on to Stripe's page for the balance Postgres answers, or back here with why not. */
export async function action({ request, params }: Route.ActionArgs) {
  const session = await requireArea(request, "portal");
  const refuse = (error: string, status: number) => data({ error }, { status, headers: session.headers });
  const form = payForm.safeParse(Object.fromEntries(await request.formData()));
  if (!form.success) return refuse("Choose how to pay.", 400);
  let answer: Awaited<ReturnType<typeof startOnlinePayment>>;
  try {
    answer = await startOnlinePayment(session, params.invoiceId, form.data.method);
  } catch (error) {
    // The kind of error only: Stripe's own words can name the person paying.
    console.error(`Payment page for invoice ${params.invoiceId} couldn't be opened: ${error instanceof Error ? error.name : "unknown"}`);
    return refuse("The payment page couldn't be opened, and nothing was taken. Try again in a minute, or pay by check.", 502);
  }
  if ("refused" in answer) return refuse(answer.refused, 409);
  return redirect(answer.url, { headers: session.headers });
}

const HEADING = "m-0 font-heading text-[21px] leading-tight font-semibold text-ink lg:text-2xl";

export default function HomeownerInvoicePage({ loaderData }: Route.ComponentProps) {
  const { invoice, contract, phone, online, back } = loaderData;
  const error = useActionData<typeof action>()?.error ?? null;
  const face = invoiceFace(invoice, { back });
  const history = paymentHistory(invoice.payments);
  const schedule = contract === null ? null : homeownerSchedule(contract, online);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:grid-rows-[auto_auto_1fr] lg:gap-x-12">
      <header className="flex min-w-0 flex-col gap-1.5">
        <Link to={`/portal?job=${invoice.jobId}`} className="inline-flex min-h-11 items-center self-start text-[15px] text-accent no-underline hover:underline">
          ← Your payments
        </Link>
        <span className="hud text-[11px] text-accent lg:text-xs">
          Invoice {invoice.number} · payment {invoice.place} of {invoice.of}
        </span>
        <h1 className="m-0 font-heading text-[34px] leading-tight font-semibold text-ink [overflow-wrap:anywhere] lg:text-5xl">{invoice.name}</h1>
        <span className="text-[15px] leading-normal text-ink-muted [overflow-wrap:anywhere]">
          {invoice.jobName}
          {invoice.address !== null && ` · ${invoice.address}`}
        </span>
      </header>

      <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <InvoicePay invoice={invoice} face={face} back={back} online={online} phone={phone} error={error} />
      </div>

      <div className="flex min-w-0 flex-col gap-7 lg:col-start-1 lg:row-span-2 lg:row-start-2">
        <section className="flex flex-col gap-2.5" aria-labelledby="invoice-for">
          <h2 id="invoice-for" className={HEADING}>
            What this is for
          </h2>
          <p className="m-0 max-w-[60ch] text-base leading-normal whitespace-pre-line text-ink [overflow-wrap:anywhere] lg:text-lg">
            {placeText(invoice)} {whyDue(invoice)}
          </p>
          <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 border-t border-line pt-3 text-[15px]">
            <dt className="text-ink-muted">Invoice amount</dt>
            <dd className="tabular m-0 text-right font-hud">{formatCents(invoice.amountCents)}</dd>
            {history.map((line, i) => (
              <div key={i} className="contents">
                <dt className="text-ink-muted">{line.text}</dt>
                <dd className="tabular m-0 text-right font-hud">{formatCents(line.cents)}</dd>
              </div>
            ))}
            {history.length === 0 && (
              <>
                <dt className="text-ink-muted">Paid on this invoice</dt>
                <dd className="tabular m-0 text-right font-hud">{formatCents(invoice.paidCents)}</dd>
              </>
            )}
            <dt className="font-semibold">Balance</dt>
            <dd className="tabular m-0 text-right font-hud font-semibold">{formatCents(invoice.balanceCents)}</dd>
          </dl>
        </section>

        {schedule !== null && (
          <section className="flex flex-col gap-2.5" aria-labelledby="contract-so-far">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h2 id="contract-so-far" className={HEADING}>
                Your contract so far
              </h2>
              <span className="text-[15px] text-ink-muted">
                <span className="tabular font-hud text-ink">{formatCents(invoice.contract.paidCents)}</span> paid of <span className="tabular font-hud">{formatCents(invoice.contract.totalCents)}</span>
              </span>
            </div>
            <ScheduleTrack segments={schedule.segments} label={schedule.label} />
            <ol className="m-0 hidden list-none grid-cols-3 gap-x-4 gap-y-5 p-0 lg:grid">
              {schedule.rows.map((row) => (
                <li key={row.place} className="flex min-w-0 flex-col gap-1">
                  <span className="text-base font-semibold [overflow-wrap:anywhere]">{row.name}</span>
                  <span className="tabular font-hud text-base">{formatCents(row.amountCents)}</span>
                  <span className="text-sm whitespace-pre-line text-ink-muted [overflow-wrap:anywhere]">{row.line}</span>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-start-3">
        {face.pay && online && canPayOnline(invoice.balanceCents) && (
          <section className="flex flex-col gap-1.5 border-t border-line pt-4" aria-labelledby="by-check">
            <h2 id="by-check" className={HEADING}>
              Paying by check
            </h2>
            <p className="m-0 text-[15px] leading-normal text-ink [overflow-wrap:anywhere]">
              Make it out to {invoice.company} and write invoice {invoice.number} on it. The office records it when it arrives.
            </p>
          </section>
        )}
        {invoice.pdfFileId !== null && (
          <a href={`/portal/invoices/${invoice.id}/pdf`} className="flex min-h-12 items-center justify-center border border-line-strong px-3 text-[15px] font-medium text-ink no-underline hover:border-accent">
            Download invoice (PDF)
          </a>
        )}
      </div>
    </div>
  );
}
