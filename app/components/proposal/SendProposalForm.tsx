import { useState } from "react";
import { Form } from "react-router";
import { ProposalSections } from "~/components/proposal/ProposalSections";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "~/components/ui/sheet";
import { Textarea } from "~/components/ui/textarea";
import { formatCents } from "~/lib/money";
import { defaultPicks, pickedTotalCents, PRICE_VIEW_LABELS, PRICE_VIEWS, type PriceView, type ProposalView } from "~/lib/proposals";
import { cn } from "~/lib/utils";

const KEY = "hud text-[10px] text-ink-muted";
const PRICE_VIEW_NOTES: Record<PriceView, string> = {
  option_totals: "What's included, in words",
  line_items: "Qty, unit and price",
};

export type SendDefaults = {
  versionId: string;
  email: string;
  priceView: PriceView;
  expiresOn: string;
  expiryDays: number;
  /** What the homeowner would see, built from the version (prices only). */
  preview: ProposalView;
};

/**
 * Send to homeowner (locked mockup Main; spec §6.1): a sheet from the bottom on a phone, a panel at the side on a
 * desktop. Email, price view, payment schedule, approximate start and length and expiry; Preview shows the proposal
 * as the homeowner would see it with what is typed. Send freezes it; the email is held while homeowner messages are off.
 */
export function SendProposalForm({
  open,
  onClose,
  defaults,
  messagesOn,
  busy,
  error,
}: {
  open: boolean;
  onClose: () => void;
  defaults: SendDefaults;
  messagesOn: boolean;
  busy: boolean;
  error: string | null;
}) {
  const [priceView, setPriceView] = useState<PriceView>(defaults.priceView);
  const [paymentSchedule, setPaymentSchedule] = useState("");
  const [timing, setTiming] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const preview: ProposalView = {
    ...defaults.preview,
    priceView,
    paymentSchedule: paymentSchedule.trim() === "" ? null : paymentSchedule,
    timing: timing.trim() === "" ? null : timing,
  };
  const [picks, setPicks] = useState(() => defaultPicks(defaults.preview));
  const total = pickedTotalCents(preview, picks);
  const p = defaults.preview;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent side="bottom" data-theme="command" className="gap-0 bg-(--cc-deep) p-0 text-ink sm:inset-x-auto sm:right-6 sm:w-[30rem]">
        <div className="flex flex-col gap-0.5 border-b border-line px-4 py-3 pr-14">
          <span className={KEY}>
            Version {p.versionNumber} · {p.title} · {p.customerName}
          </span>
          <SheetTitle className="m-0 font-heading text-2xl font-medium italic">{previewing ? "Preview" : "Send to homeowner"}</SheetTitle>
          <SheetDescription className="sr-only">
            Sends this version to the homeowner as a proposal. It can&apos;t be changed after it is sent.
          </SheetDescription>
        </div>
        {/* The form stays mounted while previewing, so what was typed is kept and posted. */}
        <Form method="post" className="flex min-h-0 flex-1 flex-col" aria-label="Send to homeowner">
          <input type="hidden" name="intent" value="send-proposal" />
          <input type="hidden" name="versionId" value={defaults.versionId} />
          <div className={cn("flex flex-col gap-3.5 overflow-y-auto p-4", previewing && "hidden")}>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="send-email" className={KEY}>
                Homeowner email
              </label>
              <Input id="send-email" name="email" type="email" required defaultValue={defaults.email} autoComplete="off" className="min-h-12" />
            </div>
            <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
              <legend className={cn(KEY, "mb-1.5 p-0")}>Show the homeowner</legend>
              <div className="grid grid-cols-2 gap-1.5">
                {PRICE_VIEWS.map((v) => (
                  <label
                    key={v}
                    className={cn(
                      "flex min-h-14 cursor-pointer items-start gap-2 border px-2.5 py-2 text-[14px]",
                      priceView === v ? "border-accent bg-(--cc-raised) font-semibold" : "border-line text-ink-muted",
                    )}
                  >
                    <input
                      type="radio"
                      name="priceView"
                      value={v}
                      checked={priceView === v}
                      onChange={() => {
                        setPriceView(v);
                      }}
                      className="mt-0.5 accent-(--color-accent)"
                    />
                    <span>
                      {PRICE_VIEW_LABELS[v]}
                      <span className="block text-[12px] font-normal text-ink-muted">{PRICE_VIEW_NOTES[v]}</span>
                    </span>
                  </label>
                ))}
              </div>
              <span className="text-[12px] text-ink-muted">Default from Settings › Leads. Cost, markup and margin never show.</span>
            </fieldset>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="send-schedule" className={KEY}>
                Payment schedule
              </label>
              <Textarea
                id="send-schedule"
                name="paymentSchedule"
                rows={3}
                value={paymentSchedule}
                onChange={(e) => {
                  setPaymentSchedule(e.target.value);
                }}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="send-timing" className={KEY}>
                Approximate start and length
              </label>
              <Input
                id="send-timing"
                name="timing"
                value={timing}
                onChange={(e) => {
                  setTiming(e.target.value);
                }}
                className="min-h-12"
              />
            </div>
            <div className="flex items-end gap-2.5">
              <div className="flex flex-1 flex-col gap-1.5">
                <label htmlFor="send-expires" className={KEY}>
                  Expires on
                </label>
                <Input id="send-expires" name="expiresOn" type="date" required defaultValue={defaults.expiresOn} className="tabular min-h-12" />
              </div>
              <span className="flex-1 pb-1.5 text-[12px] text-ink-muted">
                {defaults.expiryDays === 1 ? "1 day" : `${String(defaults.expiryDays)} days`} from today, from Settings › Leads
              </span>
            </div>
            {!messagesOn && (
              <p className="m-0 border border-line-strong bg-surface px-3 py-2.5 text-[13px] leading-snug">
                Homeowner emails are off, so the email is held until they&apos;re switched on. Copy link works now.
              </p>
            )}
            {error !== null && <FormMessage tone="error">{error}</FormMessage>}
          </div>
          {previewing && (
            <div role="region" aria-label="Proposal preview" className="flex flex-col gap-3 overflow-y-auto p-4">
              <span className="hud text-[11px] text-accent">
                Proposal · Version {preview.versionNumber}
                {priceView === "line_items" && " · Itemized"}
              </span>
              <h3 className="m-0 font-heading text-2xl font-semibold">{preview.title}</h3>
              <ProposalSections
                view={preview}
                picks={picks}
                locked={false}
                ready
                onPick={(sectionId, optionId) => {
                  setPicks((current) => ({ ...current, [sectionId]: optionId }));
                }}
              />
              {total !== null && (
                <p className="m-0 flex items-baseline justify-between border-t border-line pt-2">
                  <span className={KEY}>Total</span>
                  <span className="tabular font-hud text-xl font-semibold">{formatCents(total)}</span>
                </p>
              )}
              {preview.paymentSchedule !== null && <p className="m-0 whitespace-pre-line text-[14px]">{preview.paymentSchedule}</p>}
              {preview.timing !== null && <p className="m-0 whitespace-pre-line text-[14px]">{preview.timing}</p>}
              <p className="m-0 text-[12px] text-ink-muted">Your terms and license numbers are added when it is sent.</p>
            </div>
          )}
          <div className="mt-auto flex gap-2 border-t border-accent bg-surface px-4 pt-2.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            <Button
              type="button"
              variant="secondary"
              className="min-h-12 flex-1"
              onClick={() => {
                setPreviewing((v) => !v);
              }}
            >
              {previewing ? "Back to the form" : "Preview"}
            </Button>
            <Button type="submit" variant="accent" className="panel-cut min-h-12 flex-[2] font-semibold" disabled={busy}>
              {busy ? "Sending…" : "Send proposal"}
            </Button>
          </div>
        </Form>
      </SheetContent>
    </Sheet>
  );
}
