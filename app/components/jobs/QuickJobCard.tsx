import type { ReactNode } from "react";
import { Form, Link } from "react-router";
import { Panel } from "~/components/command/Panel";
import { DayAndTime } from "~/components/jobs/QuickJobForm";
import { FaceTag } from "~/components/payments/FaceTag";
import { PaymentEntry } from "~/components/payments/PaymentsCard";
import { RecordPaymentForm } from "~/components/payments/RecordPaymentForm";
import { RefundForm, TakeBackForm } from "~/components/payments/RefundForm";
import { Button } from "~/components/ui/button";
import { CopyLink } from "~/components/ui/copy-link";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "~/components/ui/dialog";
import { fieldClass, Input } from "~/components/ui/input";
import { formatCents } from "~/lib/money";
import { stateOf } from "~/lib/payments";
import { firstNames, quickTag, type QuickCard, type QuickCardTexts, type QuickCardTotal } from "~/lib/quick-jobs";
import { cn } from "~/lib/utils";

const WIDE = "w-full rounded-none text-[13px] font-normal";
const NOTE = "m-0 text-[15px] leading-normal text-ink";
const LABEL = "text-[13px] text-ink-muted";

type Refusal = (about: "quick-total" | "quick-move" | "quick-call-off" | (string & {})) => ReactNode;

/**
 * The job panel's Quick job card (Phase 5B spec §5; locked mockup JobCard), in place of Contract and Payments: when,
 * who is going, the total and where the payment stands, and what owner and office can do about it.
 */
export function QuickJobCard({
  card,
  texts,
  local,
  link,
  jobStatus,
  complete,
  isOwner,
  busy,
  message,
  refusal,
}: {
  card: QuickCard;
  texts: QuickCardTexts;
  /** When it is, as the Change time boxes take it, in the company's time zone. */
  local: { day: string; time: string };
  /** The customer's payment page. */
  link: string | null;
  jobStatus: string;
  complete: boolean;
  isOwner: boolean;
  busy: boolean;
  message: ReactNode;
  refusal: Refusal;
}) {
  const tag = quickTag(card, jobStatus);
  const { total } = card;
  const who = firstNames(card.going);
  const customer = card.customerName === null ? "the customer" : firstNames([card.customerName]);
  const move = <MoveForm key={`move-${card.scheduledAt}`} local={local} who={who} many={card.going.length > 1} customer={customer} busy={busy} refusal={refusal("quick-move")} />;
  const callOff = <CallOffForm key="off" who={who} many={card.going.length > 1} hasLink={total !== null} busy={busy} refusal={refusal("quick-call-off")} />;
  const facts = (
    <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-2 border-t border-line pt-3.5 text-[15px]">
      <dt className="text-ink-muted">When</dt>
      <dd className="m-0 text-right">{texts.when}</dd>
      <dt className="text-ink-muted">Going</dt>
      <dd className="m-0 min-w-0 text-right [overflow-wrap:anywhere]">{card.going.length === 0 ? "Nobody from the crew" : card.going.join(", ")}</dd>
    </dl>
  );
  let body: ReactNode;
  if (texts.calledOff !== null) {
    body = <p className={cn(NOTE, "[overflow-wrap:anywhere]")}>{texts.calledOff}</p>;
  } else if (total === null) {
    body = (
      <>
        <Amount label="Total" amount="Not set" under={who === "" ? "Whoever goes types it at the house" : `${who} ${card.going.length > 1 ? "type" : "types"} it at the house`} />
        {facts}
        <TakePaymentLink jobId={card.jobId}>Take payment</TakePaymentLink>
        <div className="grid grid-cols-2 gap-2">
          {move}
          {callOff}
        </div>
      </>
    );
  } else {
    body = <WithTotal {...{ card, texts, total, link, facts, isOwner, busy, refusal, customer, complete, move, callOff }} />;
  }
  return (
    <Panel title="Quick job" headingId="quick-job" aside={<FaceTag tag={tag} />} className={tag.tone === "alert" ? "border-danger" : undefined}>
      <div className="flex flex-col gap-3.5">
        {message}
        {body}
      </div>
    </Panel>
  );
}

/** On to the screen crew use: type the total, or show the code (Task 5). */
function TakePaymentLink({ jobId, children }: { jobId: string; children: ReactNode }) {
  return (
    <Button asChild variant="accent" className="panel-cut h-auto min-h-12 w-full rounded-none py-2 font-semibold whitespace-normal">
      <Link to={`/office/jobs/${jobId}/pay`}>{children}</Link>
    </Button>
  );
}

function Amount({ label, amount, under }: { label: string; amount: string; under: string | null }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="hud text-[11px] text-ink-muted">{label}</span>
      <span className="tabular font-hud text-[32px] leading-tight font-semibold">{amount}</span>
      {under !== null && <span className="text-sm text-ink-muted [overflow-wrap:anywhere]">{under}</span>}
    </div>
  );
}

function WithTotal({
  card,
  texts,
  total,
  link,
  facts,
  isOwner,
  busy,
  refusal,
  customer,
  complete,
  move,
  callOff,
}: {
  card: QuickCard;
  texts: QuickCardTexts;
  total: QuickCardTotal;
  link: string | null;
  facts: ReactNode;
  isOwner: boolean;
  busy: boolean;
  refusal: Refusal;
  customer: string;
  complete: boolean;
  move: ReactNode;
  callOff: ReactNode;
}) {
  const state = stateOf(total);
  const settled = total.payments.filter((p) => p.status !== "started");
  const only = settled.length === 1 && settled[0]?.refunds.length === 0 && settled[0].reversals.length === 0 ? settled[0] : null;
  const untouched = total.paidCents === 0 && total.processingCents === 0 && total.overpaidCents === 0;
  const history = settled.length > 0 && !(only !== null && only.status === "succeeded" && total.balanceCents === 0) && (
    <details open={state === "overpaid"} className="border-t border-line pt-2">
      <summary className="flex min-h-11 cursor-pointer items-center text-[13px] text-accent underline underline-offset-4">Details{settled.length > 1 && ` · ${String(settled.length)} payments`}</summary>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {settled.map((p) => (
          <PaymentEntry key={p.id} payment={p} isOwner={isOwner} busy={busy} refusal={refusal(p.id)} payer={customer} />
        ))}
      </ul>
    </details>
  );

  if (total.balanceCents === 0) {
    const byHand = only !== null && only.method !== "card" && only.method !== "bank";
    return (
      <>
        <Amount label="Paid" amount={formatCents(total.amountCents)} under={texts.paid} />
        {facts}
        {state === "overpaid" && <p className={NOTE}>{isOwner ? "Refund the payment that wasn’t needed, below." : "An owner needs to refund this."}</p>}
        {only !== null && (
          <div className="grid auto-cols-fr grid-flow-col gap-2">
            {isOwner && only.refundableCents > 0 && <RefundForm key={`refund-${String(only.refunds.length)}`} payment={only} busy={busy} refusal={refusal(only.id)} payer={customer} />}
            {byHand && <TakeBackForm payment={only} busy={busy} refusal={refusal(only.id)} />}
          </div>
        )}
        {history}
      </>
    );
  }

  const late = state === "overdue" || state === "returned";
  const copy = link !== null && (
    <CopyLink url={link} label="The customer’s payment link" variant={late ? "accent" : "secondary"} buttonClassName={cn(WIDE, "min-h-12", late && "panel-cut font-semibold")} />
  );
  const record = (
    <RecordPaymentForm
      // A new entry closes the pop-up and starts the next one from the new balance.
      key={`${String(total.payments.length)}-${String(total.balanceCents)}-${state}`}
      invoice={total}
      jobId={card.jobId}
      today={card.today}
      busy={busy}
      refusal={refusal(total.id)}
      label="Record a check or cash"
    />
  );
  return (
    <>
      <Amount label={total.paidCents === 0 ? "To pay" : "Still to pay"} amount={formatCents(total.balanceCents)} under={late ? null : texts.set} />
      {state === "processing" ? (
        <p className={NOTE}>{`${customer}’s card payment is on its way.`}</p>
      ) : late ? (
        <p className={NOTE}>Text {customer} the link, or record a check when it comes.</p>
      ) : (
        total.livePayment !== null && <p className={NOTE}>{total.declined ? "A card was declined. They can try another on their phone." : `${customer} has the payment page open.`}</p>
      )}
      {!late && facts}
      {state !== "processing" && (
        <>
          {late ? (
            copy
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <TakePaymentLink jobId={card.jobId}>Show the code</TakePaymentLink>
              {copy}
            </div>
          )}
          {record}
          {untouched && (
            <div className="grid grid-cols-2 gap-2">
              <TotalForm key={total.id} total={total} busy={busy} refusal={refusal("quick-total")} />
              {!complete && move}
              {!complete && <div className="col-span-2">{callOff}</div>}
            </div>
          )}
        </>
      )}
      {history}
    </>
  );
}

function Actions({ keep, save, danger = false, busy }: { keep: string; save: string; danger?: boolean; busy: boolean }) {
  return (
    <DialogFooter>
      <DialogClose asChild>
        <Button type="button" variant="secondary">
          {keep}
        </Button>
      </DialogClose>
      <Button type="submit" variant={danger ? "secondary" : "accent"} className={danger ? "border-danger font-semibold text-danger" : "font-semibold"} disabled={busy}>
        {busy ? "Saving…" : save}
      </Button>
    </DialogFooter>
  );
}

function TotalForm({ total, busy, refusal }: { total: QuickCardTotal; busy: boolean; refusal: ReactNode }) {
  const now = formatCents(total.amountCents);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" disabled={busy} className={WIDE}>
          Change total
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Change the total</DialogTitle>
        <DialogDescription>The code and link for {now} stop working. Copy the new link, or scan a new code.</DialogDescription>
        <Form method="post" preventScrollReset className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="quick-total" />
          <input type="hidden" name="replaces" value={total.id} />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="quick-new-total" className={LABEL}>
              New total
            </label>
            <Input id="quick-new-total" name="total" inputMode="decimal" autoComplete="off" required defaultValue={now} className="tabular font-hud" />
          </div>
          {refusal}
          <Actions keep={`Keep ${now}`} save="Change total" busy={busy} />
        </Form>
      </DialogContent>
    </Dialog>
  );
}

function MoveForm({ local, who, many, customer, busy, refusal }: { local: { day: string; time: string }; who: string; many: boolean; customer: string; busy: boolean; refusal: ReactNode }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" disabled={busy} className={WIDE}>
          Change time
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>When?</DialogTitle>
        <Form method="post" preventScrollReset className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="quick-move" />
          <DayAndTime idPrefix="quick-move" day={local.day} time={local.time} />
          <DialogDescription>
            {who !== "" && `${who} ${many ? "are" : "is"} told. `}Call {customer} yourself: customers aren’t messaged.
          </DialogDescription>
          {refusal}
          <Actions keep="Keep it" save="Save time" busy={busy} />
        </Form>
      </DialogContent>
    </Dialog>
  );
}

function CallOffForm({ who, many, hasLink, busy, refusal }: { who: string; many: boolean; hasLink: boolean; busy: boolean; refusal: ReactNode }) {
  const what = [who === "" ? null : `${who} ${many ? "are" : "is"} told not to go.`, hasLink ? "The payment link stops working." : null].filter((v) => v !== null);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" disabled={busy} className={WIDE}>
          Call it off
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Call this job off?</DialogTitle>
        <DialogDescription>{what.length === 0 ? "It leaves the map." : what.join(" ")}</DialogDescription>
        <Form method="post" preventScrollReset className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="quick-call-off" />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="quick-why" className={LABEL}>
              Why
            </label>
            <textarea id="quick-why" name="reason" rows={2} required className={cn(fieldClass, "resize-y py-2")} />
          </div>
          {refusal}
          <Actions keep="Keep it" save="Call it off" danger busy={busy} />
        </Form>
      </DialogContent>
    </Dialog>
  );
}
