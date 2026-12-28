import { useEffect, useState, type SubmitEvent } from "react";
import { Form, useRevalidator } from "react-router";
import { FaceTag } from "~/components/payments/FaceTag";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { contractDay } from "~/lib/contracts";
import { canPayOnline, lastPayment, type HomeownerInvoice, type InvoiceFace } from "~/lib/homeowner-payments";
import { formatCents } from "~/lib/money";
import { methodName } from "~/lib/payments";
import { cn } from "~/lib/utils";

const POLL_MS = 3_000;
const POLLS = 20;
const TEXT = "m-0 text-[15px] leading-normal text-ink";
const MUTED = "m-0 text-sm leading-normal text-ink-muted";

/**
 * Reloads the page's data every 3 seconds for up to a minute after the way back from Stripe, whose message can take a
 * moment. True once the minute has passed.
 */
function useWatch(active: boolean): boolean {
  const { revalidate } = useRevalidator();
  const [polls, setPolls] = useState(0);
  const over = polls >= POLLS;
  useEffect(() => {
    if (!active || over) return;
    const timer = window.setTimeout(() => {
      setPolls((n) => n + 1);
      void revalidate();
    }, POLL_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [active, over, polls, revalidate]);
  return active && over;
}

/**
 * The invoice's amount, where it stands, and the ways to pay it (Phase 5A spec §6; locked mockups Main, PortalDesktop
 * and PayStates).
 */
export function InvoicePay({
  invoice,
  face,
  back,
  online,
  phone,
  error,
}: {
  invoice: HomeownerInvoice;
  face: InvoiceFace;
  /** Just back from Stripe's page. */
  back: boolean;
  /** Stripe is connected. */
  online: boolean;
  phone: string | null;
  error: string | null;
}) {
  const slow = useWatch(back && (face.kind === "confirming" || face.kind === "processing"));
  const waiting = face.kind === "confirming";
  const due = face.pay || waiting || face.kind === "processing" || face.kind === "bank_check";
  const alert = face.tag.tone === "alert";
  const received = face.kind === "paid" || face.kind === "refunded" ? lastPayment(invoice.payments, (p) => p.status === "succeeded") : undefined;
  return (
    <section
      aria-labelledby="invoice-pay"
      className={cn("panel-cut flex flex-col gap-3.5 border bg-surface/90 p-4 sm:p-6", alert ? "border-danger" : face.tag.tone === "done" ? "border-success" : face.pay || face.kind === "bank_check" ? "border-accent" : "border-line-strong")}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="invoice-pay" className="hud m-0 text-[11px] font-semibold text-ink-muted">
          {face.pay ? "To pay" : face.kind === "bank_check" ? "Waiting for you" : due ? "On its way" : "Invoice amount"}
        </h2>
        <FaceTag tag={face.tag} />
      </div>
      <span className="tabular font-hud text-[40px] leading-none font-semibold lg:text-5xl">{formatCents(due ? invoice.balanceCents : invoice.amountCents)}</span>
      {alert && invoice.dueOn !== null && <p className={MUTED}>Due {contractDay(invoice.dueOn)}</p>}
      <div role="status" className="contents">
        {face.note !== null && (
          <p className={TEXT}>{slow && waiting ? "This is taking longer than usual. You can close this page: the payment shows here once Stripe confirms it." : face.note}</p>
        )}
      </div>
      {received !== undefined && (
        <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-sm">
          {received.receivedOn !== null && (
            <>
              <dt className="text-ink-muted">Received</dt>
              <dd className="tabular m-0 text-right font-hud">{contractDay(received.receivedOn)}</dd>
            </>
          )}
          <dt className="text-ink-muted">By</dt>
          <dd className="m-0 text-right">{methodName(received.method)}</dd>
          <dt className="text-ink-muted">Balance</dt>
          <dd className="tabular m-0 text-right font-hud">{formatCents(invoice.balanceCents)}</dd>
        </dl>
      )}
      {error !== null && <FormMessage tone="error">{error}</FormMessage>}
      {face.pay && <Ways invoice={invoice} online={online} phone={phone} />}
      {(face.kind === "void" || face.kind === "closed") && phone !== null && <p className={MUTED}>Questions? Call {phone}.</p>}
    </section>
  );
}

function Ways({ invoice, online, phone }: { invoice: HomeownerInvoice; online: boolean; phone: string | null }) {
  const [opening, setOpening] = useState<string | null>(null);
  // Going back from Stripe can bring this page back exactly as it was left, still saying it is opening.
  useEffect(() => {
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) setOpening(null);
    };
    window.addEventListener("pageshow", shown);
    return () => {
      window.removeEventListener("pageshow", shown);
    };
  }, []);
  if (!online || !canPayOnline(invoice.balanceCents)) {
    return (
      <p className={TEXT}>
        {online && "This amount can’t be paid online. "}Pay by check to {invoice.company} with invoice {invoice.number} written on it{phone === null ? "." : `, or call the office at ${phone}.`}
      </p>
    );
  }
  function submit(event: SubmitEvent<HTMLFormElement>) {
    if (opening !== null) {
      event.preventDefault();
      return;
    }
    const button = event.nativeEvent.submitter;
    // The buttons are never disabled here: the browser would leave the chosen one out of what it sends.
    setOpening(button instanceof HTMLButtonElement ? button.value : "bank");
  }
  const { offered, limitCents } = invoice.card;
  return (
    <>
      {/* A plain page post, so it works before this page's code runs and leaves nothing pending behind Stripe's page. */}
      <Form method="post" reloadDocument onSubmit={submit} className="flex flex-col gap-2" aria-label="Pay this invoice">
        <Button type="submit" name="method" value="bank" variant="accent" aria-disabled={opening !== null} className="panel-cut h-auto min-h-[54px] rounded-none py-2 text-[17px] font-semibold">
          {opening === "bank" ? "Opening Stripe…" : "Pay by bank transfer"}
        </Button>
        {offered && (
          <Button type="submit" name="method" value="card" variant="secondary" aria-disabled={opening !== null} className="h-auto min-h-[50px] rounded-none bg-transparent py-2 text-base">
            {opening === "card" ? "Opening Stripe…" : "Pay by card"}
          </Button>
        )}
      </Form>
      {!offered && limitCents !== null && <p className={TEXT}>Cards aren’t taken for payments over {formatCents(limitCents)}. You can pay by bank transfer or check.</p>}
      <p className={MUTED}>A bank transfer can take up to 4 business days to clear. You pay on Stripe’s secure page, then come back here.</p>
    </>
  );
}
