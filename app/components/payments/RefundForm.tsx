import type { ReactNode } from "react";
import { Form } from "react-router";
import { Button } from "~/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "~/components/ui/dialog";
import { fieldClass, Input } from "~/components/ui/input";
import { formatCents } from "~/lib/money";
import { METHOD_WORDS, shortDay, type StaffPayment } from "~/lib/payments";
import { cn } from "~/lib/utils";

const LABEL = "hud text-[10px] text-ink-muted";
const SMALL = "w-full rounded-none text-[13px] font-normal";

/** "check 2214", "bank transfer": which payment a pop-up is about. */
const nameOf = (p: StaffPayment) => (p.method === "other" ? "payment" : p.method === "check" && p.reference !== null ? `check ${p.reference}` : p.method === "cash" ? "cash payment" : p.method === "card" ? "card payment" : METHOD_WORDS[p.method]);

function whereItGoes(p: StaffPayment, payer: string): string {
  const whose = p.paidBy === null ? `${payer}’s` : `${p.paidBy}’s`;
  if (p.method === "bank") return `Goes back to ${whose} bank account through Stripe, usually within 3 business days. It can’t be undone, and it doesn’t make this amount due again.`;
  if (p.method === "card") return `Goes back to ${whose} card through Stripe, usually within 5 to 10 business days. It can’t be undone, and it doesn’t make this amount due again.`;
  return "Give the money back yourself, then record it here. It can’t be undone, and it doesn’t make this amount due again.";
}

/** Refund, for owners (locked mockup Forms): all or part of what one payment has left. */
export function RefundForm({ payment, busy, refusal, payer = "the homeowner" }: { payment: StaffPayment; busy: boolean; refusal: ReactNode; /** Who paid, when no signed-in person did. */ payer?: string }) {
  const id = `refund-${payment.id}`;
  const byHand = payment.method !== "bank" && payment.method !== "card";
  const before = payment.refunds.reduce((sum, r) => sum + (r.status === "failed" ? 0 : r.amountCents), 0);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" disabled={busy} className={SMALL} aria-label={`Refund the ${nameOf(payment)}`}>
          Refund
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle className="pr-8 [overflow-wrap:anywhere]">Refund the {nameOf(payment)}</DialogTitle>
        <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-[15px]">
          <dt className="text-ink-muted">Paid {shortDay(payment.receivedOn)}</dt>
          <dd className="tabular m-0 text-right font-hud">{formatCents(payment.amountCents)}</dd>
          <dt className="text-ink-muted">Refunded before</dt>
          <dd className="tabular m-0 text-right font-hud">{formatCents(before)}</dd>
          <dt className="text-ink-muted">Left to refund</dt>
          <dd className="tabular m-0 text-right font-hud">{formatCents(payment.refundableCents)}</dd>
        </dl>
        <Form method="post" preventScrollReset className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="payment-refund" />
          <input type="hidden" name="paymentId" value={payment.id} />
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-amount`} className={LABEL}>
              Amount to refund
            </label>
            <Input id={`${id}-amount`} name="amount" inputMode="decimal" autoComplete="off" required defaultValue={formatCents(payment.refundableCents)} className="tabular font-hud" />
          </div>
          {byHand && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-reference`} className={LABEL}>
                How it was given back
              </label>
              <Input id={`${id}-reference`} name="reference" autoComplete="off" required placeholder="Check number, or cash" />
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-reason`} className={LABEL}>
              Reason
            </label>
            <textarea id={`${id}-reason`} name="reason" rows={2} required className={cn(fieldClass, "resize-y py-2")} />
          </div>
          <DialogDescription>{whereItGoes(payment, payer)}</DialogDescription>
          {refusal}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="secondary">
                Keep it
              </Button>
            </DialogClose>
            <Button type="submit" variant="secondary" className="border-danger font-semibold text-danger" disabled={busy}>
              {busy ? "Refunding…" : byHand ? "Record the refund" : "Refund it"}
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/** Take back (locked mockup Forms): a check or cash recorded by mistake. */
export function TakeBackForm({ payment, busy, refusal }: { payment: StaffPayment; busy: boolean; refusal: ReactNode }) {
  const id = `take-back-${payment.id}`;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" disabled={busy} className={SMALL} aria-label={`Take back the ${nameOf(payment)}`}>
          Take back
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle className="pr-8 [overflow-wrap:anywhere]">Take back the {nameOf(payment)}?</DialogTitle>
        <DialogDescription>For a payment recorded by mistake. The entry stays, marked Taken back, and the owners are told.</DialogDescription>
        <Form method="post" preventScrollReset className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="payment-take-back" />
          <input type="hidden" name="paymentId" value={payment.id} />
          <div className="flex flex-col gap-1.5">
            <label htmlFor={id} className={LABEL}>
              Reason
            </label>
            <textarea id={id} name="reason" rows={2} required className={cn(fieldClass, "resize-y py-2")} />
          </div>
          {refusal}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="secondary">
                Keep it
              </Button>
            </DialogClose>
            <Button type="submit" variant="secondary" className="border-danger font-semibold text-danger" disabled={busy}>
              Take it back
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
