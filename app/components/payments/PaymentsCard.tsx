import type { ReactNode } from "react";
import { Form, Link } from "react-router";
import { Panel } from "~/components/command/Panel";
import { BillForm, VoidInvoiceForm } from "~/components/payments/BillingDialogs";
import { ScheduleTrack } from "~/components/payments/ScheduleTrack";
import { Button } from "~/components/ui/button";
import { CopyLink } from "~/components/ui/copy-link";
import { nameList } from "~/lib/contracts";
import { formatCents } from "~/lib/money";
import { cardTag, paymentLine, STATE_TAGS, trackOf, type PaymentRow, type PaymentsCard as Card, type TagTone } from "~/lib/payments";
import { cn } from "~/lib/utils";

const LINK = "flex min-h-11 items-center justify-center border border-line-strong px-2 text-center text-[13px] text-ink no-underline hover:border-accent";
const SMALL = "w-full rounded-none text-[13px] font-normal";
const NOTE = "m-0 text-[13px] leading-normal text-ink-muted";
const TONES: Record<TagTone, string> = { act: "bg-accent text-accent-ink", alert: "bg-danger text-paper", quiet: "border border-line-strong text-ink-muted" };

function Tag({ label, tone }: { label: string; tone: TagTone }) {
  return <span className={cn("hud shrink-0 px-1.5 py-0.5 text-[10px] whitespace-nowrap", TONES[tone])}>{label}</span>;
}

/**
 * The job panel's Payments card (Phase 5A spec §5; locked mockup PaymentsCard), on jobs whose contract is executed or
 * was cancelled after: each payment in the contract's order, billed, reviewed, sent, voided and billed again from here.
 */
export function PaymentsCard({
  card,
  links,
  busy,
  message,
  refusal,
}: {
  card: Card;
  /** Each sent invoice's address in the portal, by invoice. */
  links: Record<string, string>;
  busy: boolean;
  message: ReactNode;
  /** The last refusal, for the pop-up it was made from: a payment's place, or an invoice's id. */
  refusal: (about: string) => ReactNode;
}) {
  const tag = cardTag(card.rows, card.today, card.cancelled);
  const billed = card.rows.reduce((sum, r) => sum + (r.state === "sent" || r.state === "overdue" ? r.amountCents : 0), 0);
  const held = !card.cancelled && !card.sendAutomatically && card.rows.some((r) => r.state === "review");
  return (
    <Panel title="Payments" headingId="job-payments" aside={<Tag {...tag} />} className={tag.tone === "alert" ? "border-danger" : undefined}>
      <div className="flex flex-col gap-3">
        <dl className="m-0 flex items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <dt className="hud text-[11px] text-ink-muted">Sent to homeowners</dt>
            <dd className="tabular m-0 font-hud text-[28px] leading-none font-semibold">{formatCents(billed)}</dd>
          </div>
          <div className="flex flex-col gap-1 text-right">
            <dt className="hud text-[11px] text-ink-muted">Contract price</dt>
            <dd className="tabular m-0 font-hud text-lg leading-none">{formatCents(card.totalCents)}</dd>
          </div>
        </dl>
        <ScheduleTrack {...trackOf(card.rows)} />
        {message}
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {card.rows.map((row) => (
            <li key={row.sort} className={cn("flex flex-col gap-2.5 border px-3 py-2.5", row.state === "overdue" ? "border-danger" : row.state === "review" || row.state === "sent" ? "border-accent" : "border-line")}>
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[15px] font-semibold [overflow-wrap:anywhere]">{row.name}</span>
                  <span className="text-[13px] leading-snug whitespace-pre-line text-ink-muted [overflow-wrap:anywhere]">{paymentLine(row, card.today, card.cancelled)}</span>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className="tabular font-hud text-[15px] font-semibold">{formatCents(row.amountCents)}</span>
                  <Tag {...STATE_TAGS[row.state]} />
                </div>
              </div>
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
  if (card.cancelled) return null;
  if (invoice === null || row.state === "void") return <BillForm card={card} row={row} busy={busy} refusal={refusal(String(row.sort))} />;
  const number = String(invoice.number);
  const pdf = (label: string) => (
    <a href={`/office/invoices/${invoice.id}/pdf`} target="_blank" rel="noreferrer" className={LINK}>
      {label}
    </a>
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
        {card.messagesOn && (
          <Post intent="invoice-email" invoiceId={invoice.id}>
            <Button type="submit" variant="secondary" className={SMALL} disabled={busy} aria-label={`${invoice.emailHeld ? "Send" : "Resend"} email, invoice ${number}`}>
              {invoice.emailHeld ? "Send email" : "Resend email"}
            </Button>
          </Post>
        )}
        <div className={card.messagesOn ? undefined : "col-span-2"}>{voided}</div>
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

function Post({ intent, invoiceId, children }: { intent: string; invoiceId: string; children: ReactNode }) {
  return (
    <Form method="post" preventScrollReset>
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="invoiceId" value={invoiceId} />
      {children}
    </Form>
  );
}
