import type { ReactNode } from "react";
import { Form, Link } from "react-router";
import { Panel } from "~/components/command/Panel";
import { BillForm, VoidInvoiceForm } from "~/components/payments/BillingDialogs";
import { FaceTag } from "~/components/payments/FaceTag";
import { RecordPaymentForm } from "~/components/payments/RecordPaymentForm";
import { RefundForm, TakeBackForm } from "~/components/payments/RefundForm";
import { ScheduleTrack } from "~/components/payments/ScheduleTrack";
import { Button } from "~/components/ui/button";
import { CopyLink } from "~/components/ui/copy-link";
import { nameList } from "~/lib/contracts";
import { formatCents } from "~/lib/money";
import { cardTag, isOpen, paymentEntry, paymentLine, STATE_TAGS, trackOf, type PaymentRow, type PaymentsCard as Card, type StaffPayment } from "~/lib/payments";
import { cn } from "~/lib/utils";

const LINK = "flex min-h-11 items-center justify-center border border-line-strong px-2 text-center text-[13px] text-ink no-underline hover:border-accent";
const SMALL = "w-full rounded-none text-[13px] font-normal";
const NOTE = "m-0 text-[13px] leading-normal text-ink-muted";

/**
 * The job panel's Payments card (Phase 5A spec §5; locked mockup PaymentsCard), on jobs whose contract is executed or
 * was cancelled after: each payment in the contract's order, billed, reviewed, sent, voided and billed again from here,
 * and the money on it: checks and cash recorded or taken back, and refunds, which only an owner sees.
 */
export function PaymentsCard({
  card,
  jobId,
  isOwner,
  links,
  busy,
  message,
  refusal,
}: {
  card: Card;
  jobId: string;
  isOwner: boolean;
  /** Each sent invoice's address in the portal, by invoice. */
  links: Record<string, string>;
  busy: boolean;
  message: ReactNode;
  /** The last refusal, for the pop-up it was made from: a payment's place in the schedule, an invoice's id or a payment's. */
  refusal: (about: string) => ReactNode;
}) {
  const tag = cardTag(card.rows, card.today, card.cancelled);
  const held = !card.cancelled && !card.sendAutomatically && card.rows.some((r) => r.state === "review");
  return (
    <Panel title="Payments" headingId="job-payments" aside={<FaceTag tag={tag} />} className={tag.tone === "alert" ? "border-danger" : undefined}>
      <div className="flex flex-col gap-3">
        <dl className="m-0 flex items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <dt className="hud text-[11px] text-ink-muted">Paid</dt>
            <dd className="tabular m-0 font-hud text-[28px] leading-none font-semibold">{formatCents(card.paidCents)}</dd>
          </div>
          <div className="flex flex-col gap-1 text-right">
            <dt className="hud text-[11px] text-ink-muted">Still to pay</dt>
            <dd className="tabular m-0 font-hud text-lg leading-none">{formatCents(card.stillToPayCents)}</dd>
          </div>
        </dl>
        <ScheduleTrack {...trackOf(card.rows)} />
        <p className={NOTE}>
          Contract price <span className="tabular font-hud">{formatCents(card.totalCents)}</span>
          {card.processingCents > 0 && (
            <>
              {" · "}
              <span className="tabular font-hud">{formatCents(card.processingCents)}</span> on its way
            </>
          )}
        </p>
        {message}
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {card.rows.map((row) => (
            <li key={row.sort} className={cn("flex flex-col gap-2.5 border px-3 py-2.5", STATE_TAGS[row.state].tone === "alert" ? "border-danger" : STATE_TAGS[row.state].tone === "act" ? "border-accent" : "border-line")}>
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[15px] font-semibold [overflow-wrap:anywhere]">{row.name}</span>
                  <span className="text-[13px] leading-snug whitespace-pre-line text-ink-muted [overflow-wrap:anywhere]">{paymentLine(row, card.today, card.cancelled)}</span>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className="tabular font-hud text-[15px] font-semibold">{formatCents(row.amountCents)}</span>
                  <FaceTag tag={STATE_TAGS[row.state]} />
                </div>
              </div>
              {row.state === "overpaid" && <p className={NOTE}>{isOwner ? "Refund the payment that wasn’t needed, below." : "An owner needs to refund this."}</p>}
              {row.state === "returned" && <p className={NOTE}>Homeowners see this amount as due again.</p>}
              <Money row={row} card={card} jobId={jobId} isOwner={isOwner} busy={busy} refusal={refusal} />
              <Actions card={card} row={row} link={row.invoice === null ? undefined : links[row.invoice.id]} busy={busy} refusal={refusal} />
            </li>
          ))}
        </ul>
        {held && (
          <p className={NOTE}>
            Invoices wait here because{" "}
            <Link to="/office/settings/payments" className="text-accent underline underline-offset-4">
              Settings · Payments
            </Link>{" "}
            is on hold for review.
          </p>
        )}
        {card.cancelled && <p className={NOTE}>The contract was cancelled, so nothing more can be billed.</p>}
      </div>
    </Panel>
  );
}

function Actions({ card, row, link, busy, refusal }: { card: Card; row: PaymentRow; link: string | undefined; busy: boolean; refusal: (about: string) => ReactNode }) {
  const { invoice } = row;
  if (card.cancelled) return isOpen(invoice) ? <InvoicePdf id={invoice.id} label="View PDF" /> : null;
  if (invoice === null || invoice.voidedOn !== null) return <BillForm card={card} row={row} busy={busy} refusal={refusal(String(row.sort))} />;
  if (invoice.balanceCents === 0) return <InvoicePdf id={invoice.id} label="View PDF" />;
  const number = String(invoice.number);
  const pdf = (label: string) => (
    <InvoicePdf id={invoice.id} label={label} />
  );
  const voided = <VoidInvoiceForm invoice={invoice} homeowners={card.homeowners} busy={busy} refusal={refusal(invoice.id)} />;
  if (row.state === "review") {
    return (
      <>
        <Post intent="invoice-send" invoiceId={invoice.id}>
          <Button type="submit" variant="accent" className="panel-cut h-auto min-h-12 w-full py-2 font-semibold whitespace-normal" disabled={busy}>
            Send to {nameList(card.homeowners)}
          </Button>
        </Post>
        <div className="grid grid-cols-2 gap-2">
          {pdf("Preview PDF")}
          {voided}
        </div>
      </>
    );
  }
  return (
    <>
      <div className="grid grid-cols-2 items-start gap-2">
        {link !== undefined && <CopyLink url={link} label={`Invoice ${number}'s link`} accessibleName={`Copy invoice ${number}'s link`} variant="secondary" buttonClassName="rounded-none text-[13px] font-normal" />}
        {pdf("View PDF")}
        {card.messagesOn && row.state !== "processing" && (
          <Post intent="invoice-email" invoiceId={invoice.id}>
            <Button type="submit" variant="secondary" className={SMALL} disabled={busy} aria-label={`${invoice.emailHeld ? "Send" : "Resend"} email, invoice ${number}`}>
              {invoice.emailHeld ? "Send email" : "Resend email"}
            </Button>
          </Post>
        )}
        {/* Postgres refuses to void an invoice with money on it or on its way. */}
        {(row.state === "sent" || row.state === "overdue") && <div className={card.messagesOn ? undefined : "col-span-2"}>{voided}</div>}
      </div>
      {invoice.emailHeld && (
        <p className={NOTE}>
          {card.messagesOn ? (
            "Homeowner emails were off when this was sent, so its email is held."
          ) : (
            <>
              Homeowner emails are off, so its email is held.{" "}
              <Link to="/office/settings/leads" className="text-accent underline underline-offset-4">
                Turn them on
              </Link>{" "}
              to send it from here, or copy the link.
            </>
          )}
        </p>
      )}
    </>
  );
}

function InvoicePdf({ id, label }: { id: string; label: string }) {
  return (
    <a href={`/office/invoices/${id}/pdf`} target="_blank" rel="noreferrer" className={LINK}>
      {label}
    </a>
  );
}

/** Record a payment while something is owed, and every payment so far under Details. */
function Money({ card, row, jobId, isOwner, busy, refusal }: { card: Card; row: PaymentRow; jobId: string; isOwner: boolean; busy: boolean; refusal: (about: string) => ReactNode }) {
  const { invoice } = row;
  if (invoice === null) return null;
  const recordable = !card.cancelled && isOpen(invoice) && invoice.balanceCents > 0;
  return (
    <>
      {recordable && (
        <RecordPaymentForm
          // A new entry closes the pop-up and starts the next one from the new balance.
          key={`${String(invoice.payments.length)}-${String(invoice.balanceCents)}-${row.state}`}
          invoice={invoice}
          jobId={jobId}
          today={card.today}
          busy={busy}
          refusal={refusal(invoice.id)}
        />
      )}
      {invoice.payments.length > 0 && (
        <details open={row.state === "overpaid"} className="border-t border-line pt-2">
          <summary className="flex min-h-11 cursor-pointer items-center text-[13px] text-accent underline underline-offset-4">
            Details{invoice.payments.length > 1 && ` · ${String(invoice.payments.length)} payments`}
          </summary>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {invoice.payments.map((p) => (
              <PaymentEntry key={p.id} payment={p} isOwner={isOwner} busy={busy} refusal={refusal(p.id)} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

/** One payment under Details, with what can still be done about it; also on the Quick job card. */
export function PaymentEntry({ payment, isOwner, busy, refusal, payer }: { payment: StaffPayment; isOwner: boolean; busy: boolean; refusal: ReactNode; payer?: string }) {
  const { title, lines } = paymentEntry(payment);
  const byHand = payment.method === "check" || payment.method === "cash" || payment.method === "other";
  const canTakeBack = byHand && payment.reversals.length === 0 && !payment.refunds.some((r) => r.status !== "failed");
  const canRefund = isOwner && payment.refundableCents > 0;
  return (
    <li className="flex flex-col gap-1.5 text-[13px]" data-payment={payment.id}>
      <div className="flex items-baseline justify-between gap-2.5">
        <span className="font-semibold [overflow-wrap:anywhere]">{title}</span>
        <span className="tabular shrink-0 font-hud">{formatCents(payment.amountCents)}</span>
      </div>
      {lines.map((line, i) => (
        <span key={i} className="leading-snug whitespace-pre-line text-ink-muted [overflow-wrap:anywhere]">
          {line}
        </span>
      ))}
      {payment.fileId !== null && (
        <a href={`/api/files/${payment.fileId}/url?open=1`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center self-start text-accent underline underline-offset-4">
          View the photo
        </a>
      )}
      {(canRefund || canTakeBack) && (
        <div className="grid grid-cols-2 gap-2">
          {canRefund && <RefundForm key={`refund-${String(payment.refunds.length)}`} payment={payment} busy={busy} refusal={refusal} {...(payer === undefined ? {} : { payer })} />}
          {canTakeBack && <TakeBackForm payment={payment} busy={busy} refusal={refusal} />}
        </div>
      )}
    </li>
  );
}

function Post({ intent, invoiceId, children }: { intent: string; invoiceId: string; children: ReactNode }) {
  return (
    <Form method="post" preventScrollReset>
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="invoiceId" value={invoiceId} />
      {children}
    </Form>
  );
}
