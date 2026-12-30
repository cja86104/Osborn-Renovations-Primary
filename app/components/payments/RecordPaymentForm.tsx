import { useRef, useState, type ReactNode } from "react";
import { Form, useSubmit } from "react-router";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { formatCents } from "~/lib/money";
import { METHOD_WORDS, shortDay, type InvoiceRow } from "~/lib/payments";

const LABEL = "hud text-[10px] text-ink-muted";
const METHODS = [
  ["check", "Check"],
  ["cash", "Cash"],
  ["other", "Other"],
] as const;
type Method = (typeof METHODS)[number][0];

/**
 * Record a payment (locked mockup Forms): a check, cash or other money, all or part of what is owed, with a photo that
 * goes straight to storage first. While a payment is on its way online there is only an explanation, so nobody pays
 * twice.
 */
export function RecordPaymentForm({ invoice, jobId, today, busy, refusal, label = "Record a payment" }: { invoice: InvoiceRow; jobId: string; today: string; busy: boolean; refusal: ReactNode; label?: string }) {
  const id = `record-${invoice.id}`;
  const number = String(invoice.number);
  const moving = invoice.payments.find((p) => p.status === "processing");
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" disabled={busy} className="w-full rounded-none text-[13px] font-normal" aria-label={`${label} on invoice ${number}`}>
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent>
        {moving === undefined ? (
          <>
            <DialogTitle>Record a payment</DialogTitle>
            <DialogDescription>
              Invoice {number} · balance <span className="tabular font-hud">{formatCents(invoice.balanceCents)}</span>
            </DialogDescription>
            <Fields id={id} invoice={invoice} jobId={jobId} today={today} busy={busy} refusal={refusal} />
          </>
        ) : (
          <>
            <DialogTitle className="pr-8">Wait for the {moving.method === "bank" ? "bank transfer" : "card payment"}</DialogTitle>
            <DialogDescription>
              {moving.paidBy === null ? "A" : `${moving.paidBy}’s`} {METHOD_WORDS[moving.method]} of {formatCents(moving.amountCents)} started {shortDay(moving.startedOn)} and hasn’t cleared. A check can be recorded once it clears or
              fails, so nobody pays twice.
            </DialogDescription>
            <DialogClose asChild>
              <Button type="button" variant="secondary">
                Close
              </Button>
            </DialogClose>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Fields({ id, invoice, jobId, today, busy, refusal }: { id: string; invoice: InvoiceRow; jobId: string; today: string; busy: boolean; refusal: ReactNode }) {
  const [method, setMethod] = useState<Method>("check");
  const [photo, setPhoto] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // Kept so a refusal, and trying again, never uploads the same photo twice.
  const stored = useRef<{ file: File; id: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const submit = useSubmit();
  const working = busy || uploading;

  async function send(event: { currentTarget: HTMLFormElement; preventDefault(): void }) {
    if (photo === null) return;
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setFailed(null);
    setUploading(true);
    try {
      if (stored.current?.file !== photo) {
        const { uploadPhoto } = await import("~/lib/files/direct-upload.client");
        stored.current = { file: photo, id: await uploadPhoto({ jobId }, photo) };
      }
      values.set("fileId", stored.current.id);
      await submit(values, { method: "post", preventScrollReset: true });
    } catch (error) {
      setFailed(error instanceof Error ? error.message : "The photo couldn't be added. Please try again.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <Form
      method="post"
      preventScrollReset
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        void send(event);
      }}
    >
      <input type="hidden" name="intent" value="invoice-record" />
      <input type="hidden" name="invoiceId" value={invoice.id} />
      <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
        <legend className={LABEL}>Paid by</legend>
        <div className="grid grid-cols-3 gap-2">
          {METHODS.map(([value, label]) => (
            <label key={value} className="flex min-h-11 cursor-pointer items-center justify-center gap-2 border border-line-strong px-2 text-[15px] has-checked:border-accent has-checked:bg-accent/15">
              <input
                type="radio"
                name="method"
                value={value}
                checked={method === value}
                onChange={() => {
                  setMethod(value);
                }}
                className="accent-(--color-accent)"
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-amount`} className={LABEL}>
          Amount
        </label>
        <Input id={`${id}-amount`} name="amount" inputMode="decimal" autoComplete="off" required defaultValue={formatCents(invoice.balanceCents)} className="tabular font-hud" />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-day`} className={LABEL}>
          Date received
        </label>
        <Input id={`${id}-day`} name="receivedOn" type="date" required defaultValue={today} max={today} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-reference`} className={LABEL}>
          {method === "check" ? "Check number" : "Reference (optional)"}
        </label>
        <Input id={`${id}-reference`} name="reference" autoComplete="off" required={method === "check"} />
      </div>
      <div className="flex flex-col gap-1.5">
        <span className={LABEL}>{method === "check" ? "Photo of the check (optional)" : "Photo (optional)"}</span>
        <Button type="button" variant="secondary" disabled={working} onClick={() => input.current?.click()} className="h-auto min-h-11 whitespace-normal [overflow-wrap:anywhere]">
          {photo === null ? "Take or choose a photo" : photo.name}
        </Button>
        {/* No name: the photo goes to storage on its own, and the form carries only its id. */}
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-label="Photo of the payment"
          onChange={(event) => {
            setPhoto(event.target.files?.[0] ?? null);
            setFailed(null);
          }}
        />
      </div>
      {failed !== null && <FormMessage tone="error">{failed}</FormMessage>}
      {refusal}
      <Button type="submit" variant="accent" className="panel-cut min-h-12 rounded-none font-semibold" disabled={working}>
        {uploading ? "Adding the photo…" : busy ? "Recording…" : "Record payment"}
      </Button>
    </Form>
  );
}
