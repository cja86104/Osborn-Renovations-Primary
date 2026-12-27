import type { ReactNode } from "react";
import { Form } from "react-router";
import { Button } from "~/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "~/components/ui/dialog";
import { fieldClass, Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";

const LABEL = "hud text-[10px] text-ink-muted";

/** Withdraw, before execution (owner or office): a reason, and every link stops working. */
export function WithdrawContractForm({ contractId, busy, message }: { contractId: string; busy: boolean; message: ReactNode }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" className="rounded-none px-2 text-[13px] font-normal">
          Withdraw
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Withdraw this contract?</DialogTitle>
        <DialogDescription>Nobody can sign it after this, and signatures already given no longer count. You can prepare it again.</DialogDescription>
        <Form method="post" preventScrollReset className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="contract-withdraw" />
          <input type="hidden" name="contractId" value={contractId} />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="withdraw-reason" className={LABEL}>
              Reason
            </label>
            <textarea id="withdraw-reason" name="reason" rows={3} required className={cn(fieldClass, "resize-y py-2")} />
          </div>
          {message}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Keep it
              </Button>
            </DialogClose>
            <Button type="submit" variant="danger" disabled={busy}>
              Withdraw contract
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/** Cancel, after execution (owner only; locked mockup Panels): who agreed, why, and any settlement. */
export function CancelContractForm({ contractId, busy, message }: { contractId: string; busy: boolean; message: ReactNode }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" className="rounded-none px-2 text-[13px] font-normal">
          Cancel contract
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Cancel this contract?</DialogTitle>
        <DialogDescription>The signed contract and its PDF are kept. No payment can be requested under it after this.</DialogDescription>
        <Form method="post" preventScrollReset className="flex flex-col gap-2.5">
          <input type="hidden" name="intent" value="contract-cancel" />
          <input type="hidden" name="contractId" value={contractId} />
          <label htmlFor="cancel-agreed" className={LABEL}>
            Agreed by
          </label>
          <Input id="cancel-agreed" name="agreedBy" required autoComplete="off" />
          <label htmlFor="cancel-reason" className={LABEL}>
            Reason
          </label>
          <textarea id="cancel-reason" name="reason" rows={2} required className={cn(fieldClass, "resize-y py-2")} />
          <label htmlFor="cancel-settlement" className={LABEL}>
            Settlement (optional)
          </label>
          <textarea id="cancel-settlement" name="settlement" rows={2} className={cn(fieldClass, "resize-y py-2")} />
          {message}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Keep it
              </Button>
            </DialogClose>
            <Button type="submit" variant="secondary" className="border-danger font-semibold text-danger" disabled={busy}>
              Cancel contract
            </Button>
          </DialogFooter>
          <p className="m-0 text-xs text-ink-muted">Any refund is the owner&apos;s call.</p>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
