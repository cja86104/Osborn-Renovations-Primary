import type { ReactNode } from "react";
import { Form } from "react-router";
import { Button } from "~/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "~/components/ui/dialog";
import { fieldClass } from "~/components/ui/input";
import { contractDay, nameList } from "~/lib/contracts";
import { formatCents } from "~/lib/money";
import type { PaymentRow, PaymentsCard } from "~/lib/payments";
import { cn } from "~/lib/utils";

/** Stage reached, Bill now and Bill again (locked mockup Forms): asks first, then makes the payment's invoice. */
export function BillForm({ card, row, busy, refusal }: { card: PaymentsCard; row: PaymentRow; busy: boolean; refusal: ReactNode }) {
  const again = row.state === "void";
  const stage = !again && row.dueKind === "at_stage" && row.stage !== null;
  const label = again ? "Bill again" : stage ? "Stage reached" : "Bill now";
  const early = !again && row.dueKind === "on_date" && row.dueOn !== null && row.dueOn > card.today;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant={stage ? "accent" : "secondary"} disabled={busy} className={stage ? "panel-cut min-h-12 w-full font-semibold" : "w-full rounded-none text-[13px] font-normal"} aria-label={`${label}: ${row.name}`}>
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle className="pr-8 [overflow-wrap:anywhere]">{stage ? `${(row.stage ?? "").replace(/[.?!]+$/, "")}?` : `Bill ${row.name} ${again ? "again" : "now"}?`}</DialogTitle>
        <DialogDescription>
          This makes an invoice for <span className="tabular font-hud">{formatCents(row.amountCents)}</span>.{" "}
          {card.sendAutomatically ? `It goes to ${nameList(card.homeowners)} at once, due today.` : "It waits here for you to review and send, and is due the day it is sent."}
          {early && ` The contract bills it on ${contractDay(row.dueOn ?? "")}.`}
        </DialogDescription>
        <Form method="post" preventScrollReset className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="invoice-bill" />
          <input type="hidden" name="contractId" value={card.contractId} />
          <input type="hidden" name="sort" value={row.sort} />
          {refusal}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="secondary">
                Not yet
              </Button>
            </DialogClose>
            <Button type="submit" variant="accent" className="font-semibold" disabled={busy}>
              Yes, bill it
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/** Void (locked mockup Forms): a reason, and the payment can be billed again by hand. */
export function VoidInvoiceForm({ invoice, homeowners, busy, refusal }: { invoice: NonNullable<PaymentRow["invoice"]>; homeowners: string[]; busy: boolean; refusal: ReactNode }) {
  const field = `void-${invoice.id}`;
  const number = String(invoice.number);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" disabled={busy} className="w-full rounded-none text-[13px] font-normal" aria-label={`Void invoice ${number}`}>
          Void
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Void invoice {number}?</DialogTitle>
        <DialogDescription>
          {invoice.status === "open" ? `${nameList(homeowners)} will see it as void.` : "It hasn’t been sent, so homeowners never see it."} You can bill this payment again by hand.
        </DialogDescription>
        <Form method="post" preventScrollReset className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="invoice-void" />
          <input type="hidden" name="invoiceId" value={invoice.id} />
          <div className="flex flex-col gap-1.5">
            <label htmlFor={field} className="hud text-[10px] text-ink-muted">
              Reason
            </label>
            <textarea id={field} name="reason" rows={2} required className={cn(fieldClass, "resize-y py-2")} />
          </div>
          {refusal}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="secondary">
                Keep it
              </Button>
            </DialogClose>
            <Button type="submit" variant="secondary" className="border-danger font-semibold text-danger" disabled={busy}>
              Void invoice
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
