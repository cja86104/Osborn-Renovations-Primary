import { useEffect, useState, type ReactNode, type SubmitEvent } from "react";
import { Form } from "react-router";
import { Wordmark } from "~/components/brand/Wordmark";
import { FaceTag } from "~/components/payments/FaceTag";
import { FormMessage } from "~/components/shell/AuthFrame";
import { SHELL_BACKGROUND } from "~/components/shell/ShellFrame";
import { Button } from "~/components/ui/button";
import { formatCents } from "~/lib/money";
import { methodName } from "~/lib/payments";
import { longDay, payFace, type QuickPayPage } from "~/lib/quick-jobs";
import type { Brand } from "~/lib/theme/wordmark";
import { useWatch } from "~/lib/use-watch";
import { cn } from "~/lib/utils";

const TEXT = "m-0 text-[15px] leading-normal text-ink";

export type QuickPayProps = {
  /** Null for a link with nothing behind it. */
  view: QuickPayPage | null;
  brand: Brand;
  legalName: string;
  /** When it was paid, in the company's time; null until then. */
  paidText: string | null;
  /** On the way back from Stripe after paying. */
  back: boolean;
  /** Stripe is connected. */
  online: boolean;
  error: string | null;
};

/**
 * What a customer sees behind a quick job's code or link (Phase 5B; locked mockups Pay and PayStates): what it is for,
 * the total and one button, then the receipt. Anyone holding the link can open it, so it never says who the customer is.
 */
export function QuickPay({ view, brand, legalName, paidText, back, online, error }: QuickPayProps) {
  const face = view === null ? null : payFace(view, { back, online });
  const slow = useWatch(face === "confirming");
  return (
    <div data-theme="command" className={cn("receipt flex min-h-dvh flex-col", SHELL_BACKGROUND)}>
      <header className="flex justify-center border-b border-line-strong px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-5">
        <Wordmark brand={brand} surface="dark" size="md" className="receipt-mark" />
        <span className="receipt-name hidden font-heading text-2xl">{brand.name}</span>
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-5 pt-8 pb-[max(1.75rem,env(safe-area-inset-bottom))]">
        {error !== null && <FormMessage tone="error">{error}</FormMessage>}
        {view === null || face === null ? (
          <Card title="Nothing to pay here" tag={{ label: "Not found", tone: "quiet" }} edge="border-line-strong">
            <p className={TEXT}>Check the link{brand.phone === null ? "." : <>, or call us at <Phone phone={brand.phone} />.</>}</p>
          </Card>
        ) : face === "pay" || face === "offline" ? (
          <>
            <div className="flex flex-col gap-2 pt-3 text-center">
              <h1 className="m-0 font-heading text-[31px] leading-tight font-semibold text-ink [overflow-wrap:anywhere]">{view.name}</h1>
              <span className="text-base text-ink-muted">{longDay(view.day)}</span>
            </div>
            <section aria-label="Payment" className="panel-cut flex flex-col gap-5 border border-accent bg-surface px-4.5 pt-7 pb-5.5">
              <div className="flex flex-col gap-2 text-center">
                <span className="hud text-xs text-ink-muted">{view.balanceCents < view.amountCents ? "Still to pay" : "Total"}</span>
                <span className="tabular font-hud text-[clamp(2.5rem,15vw,3.625rem)] leading-none font-semibold">{formatCents(view.balanceCents)}</span>
              </div>
              {face === "pay" ? (
                <>
                  <PayByCard large />
                  <p className="m-0 text-center text-[15px] leading-normal text-ink-muted">You pay on Stripe’s secure page, with a card, Apple Pay or Google Pay. No account needed.</p>
                </>
              ) : (
                <p className={cn(TEXT, "text-center")}>Cards can’t be taken here right now.{brand.phone !== null && " Please call us."}</p>
              )}
            </section>
            {brand.phone !== null && (
              <p className="mt-auto mb-0 text-center text-base leading-normal text-ink">
                Something not right? Call us at
                <br />
                <Phone phone={brand.phone} />
              </p>
            )}
          </>
        ) : face === "replaced" ? (
          <Card title="This total changed" tag={{ label: "Replaced", tone: "quiet" }} edge="border-line-strong">
            <p className={TEXT}>Scan the new code on the phone in front of you, or ask for the new link.</p>
          </Card>
        ) : face === "confirming" ? (
          <Card title={view.name} tag={{ label: "Confirming", tone: "quiet" }} edge="border-line-strong" cents={view.balanceCents}>
            <p role="status" className={TEXT}>
              {slow ? "This is taking longer than usual. Don’t pay again: this page says Paid once Stripe confirms it. Reload it in a few minutes." : "Confirming your payment. This page updates by itself."}
            </p>
          </Card>
        ) : face === "declined" ? (
          <Card title={view.name} tag={{ label: "Not paid", tone: "alert" }} edge="border-danger" cents={view.balanceCents}>
            <p role="status" className={TEXT}>Your card was declined, and nothing was charged. Try again, or use another card.</p>
            <PayByCard />
          </Card>
        ) : (
          <Card title={view.name} tag={{ label: "Paid", tone: "done" }} edge="border-success" cents={view.amountCents}>
            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-2 border-t border-line pt-3.5 text-[15px]">
              {paidText !== null && <Line label="Paid">{paidText}</Line>}
              {view.method !== null && <Line label="By">{methodName(view.method)}</Line>}
              {view.refundedCents > 0 && (
                <Line label="Refunded">
                  <span className="tabular font-hud">{formatCents(view.refundedCents)}</span>
                </Line>
              )}
              <Line label="Receipt">
                <span className="tabular font-hud">{view.number}</span>
              </Line>
              <Line label="To">{legalName}</Line>
            </dl>
            <p className={cn(TEXT, "print:hidden")}>Thank you. Keep this link: it’s your receipt.</p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                window.print();
              }}
              className="h-auto min-h-[46px] rounded-none bg-transparent py-2 text-[15px] print:hidden"
            >
              Print or save
            </Button>
          </Card>
        )}
      </main>
    </div>
  );
}

function Phone({ phone }: { phone: string }) {
  return (
    <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="tabular inline-flex min-h-11 items-center font-hud text-lg whitespace-nowrap text-accent">
      {phone}
    </a>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className="m-0 min-w-0 text-right [overflow-wrap:anywhere]">{children}</dd>
    </>
  );
}

function Card({ title, tag, edge, cents, children }: { title: string; tag: Parameters<typeof FaceTag>[0]["tag"]; edge: string; cents?: number; children: ReactNode }) {
  return (
    <section aria-labelledby="pay-title" className={cn("panel-cut border bg-surface", edge)}>
      <div className="flex items-center justify-between gap-2.5 border-b border-line px-4 py-3.5">
        <h1 id="pay-title" className="m-0 min-w-0 font-heading text-xl leading-tight font-semibold text-ink [overflow-wrap:anywhere]">
          {title}
        </h1>
        <FaceTag tag={tag} />
      </div>
      <div className="flex flex-col gap-3.5 p-4">
        {cents !== undefined && <span className="tabular font-hud text-4xl leading-none font-semibold">{formatCents(cents)}</span>}
        {children}
      </div>
    </section>
  );
}

function PayByCard({ large = false }: { large?: boolean }) {
  const [opening, setOpening] = useState(false);
  // Going back from Stripe can bring this page back exactly as it was left, still saying it is opening.
  useEffect(() => {
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) setOpening(false);
    };
    window.addEventListener("pageshow", shown);
    return () => {
      window.removeEventListener("pageshow", shown);
    };
  }, []);
  function submit(event: SubmitEvent<HTMLFormElement>) {
    if (opening) event.preventDefault();
    else setOpening(true);
  }
  return (
    // A plain page post, so it works before this page's code runs and leaves nothing pending behind Stripe's page.
    <Form method="post" reloadDocument onSubmit={submit} className="flex flex-col">
      <Button type="submit" variant="accent" aria-disabled={opening} className={cn("panel-cut h-auto rounded-none py-2 font-semibold", large ? "min-h-[60px] text-[19px]" : "min-h-[52px] text-base")}>
        {opening ? "Opening Stripe…" : "Pay by card"}
      </Button>
    </Form>
  );
}
