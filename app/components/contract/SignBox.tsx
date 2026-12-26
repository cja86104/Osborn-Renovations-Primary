import { useState } from "react";
import { Form } from "react-router";
import { SignaturePad } from "~/components/contract/SignaturePad";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { charCount } from "~/lib/jobs";
import { formatCents } from "~/lib/money";
import { hasInk, strokesToPath, type Stroke } from "~/lib/signature-path";
import { cn } from "~/lib/utils";

const METHODS = [
  { value: "typed", label: "Type" },
  { value: "drawn", label: "Draw" },
] as const;

/**
 * Agree and sign (locked mockups SignPhone, ContractDesktop): the tick, then a typed name or a drawn signature. Sign
 * works once every marked section has its initials. The fingerprint sent is the one this page was loaded with, so a
 * contract replaced in the meantime is refused.
 */
export function SignBox(props: {
  signerName: string;
  totalCents: number;
  sha256: string;
  /** By the term's key, for every marked section; empty until filled in. */
  initials: Record<string, string>;
  /** Who signs after this, in words. */
  next: string;
  submitLabel: string;
  busy: boolean;
  /** False until the page runs in the browser: nothing typed or drawn before then would count. */
  ready: boolean;
  error: string | null;
}) {
  const [agreed, setAgreed] = useState(false);
  const [method, setMethod] = useState<"typed" | "drawn">("typed");
  const [name, setName] = useState("");
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const marked = Object.values(props.initials);
  const done = marked.filter((v) => v !== "").length;
  const typed = name.trim();
  const signed = method === "typed" ? typed !== "" && charCount(typed) <= 120 : hasInk(strokes);
  const missing =
    done < marked.length ? "Initial every marked section to sign." : !agreed ? "Tick the box to sign." : !signed ? (method === "typed" ? "Type your full name to sign." : "Draw your signature to sign.") : null;
  const locked = props.busy || !props.ready;

  return (
    <Form method="post" preventScrollReset className="panel-cut flex flex-col gap-3 border border-accent bg-surface/90 p-3.5 lg:p-[18px]" aria-labelledby="sign-heading">
      <input type="hidden" name="intent" value="sign" />
      <input type="hidden" name="sha256" value={props.sha256} />
      <input type="hidden" name="method" value={method} />
      <input type="hidden" name="initials" value={JSON.stringify(props.initials)} />
      <input type="hidden" name="drawing" value={method === "drawn" ? strokesToPath(strokes) : ""} />
      <input type="hidden" name="typedName" value={method === "typed" ? typed : props.signerName} />
      <div className="hidden flex-col gap-1 lg:flex">
        <span className="hud text-[10px] text-ink-muted">Contract price</span>
        <span className="tabular font-hud text-4xl leading-none font-semibold text-ink">{formatCents(props.totalCents)}</span>
      </div>
      <h2 id="sign-heading" className="m-0 font-heading text-[22px] leading-tight font-semibold text-ink">
        Sign as {props.signerName}
      </h2>
      {marked.length > 0 && (
        <span className="tabular font-hud text-xs text-ink-muted" aria-live="polite">
          {done} of {marked.length} {marked.length === 1 ? "section" : "sections"} initialed
        </span>
      )}
      {props.error !== null && <FormMessage tone="error">{props.error}</FormMessage>}
      <label className="flex min-h-11 items-start gap-2.5 text-sm leading-normal text-ink">
        <input
          type="checkbox"
          name="agreed"
          checked={agreed}
          disabled={locked}
          onChange={(e) => {
            setAgreed(e.currentTarget.checked);
          }}
          className="mt-0.5 size-5 shrink-0 accent-(--color-accent)"
        />
        I have read this contract and agree to it.
      </label>
      <fieldset className="m-0 grid grid-cols-2 gap-1.5 border-0 p-0" disabled={locked}>
        <legend className="sr-only">How to sign</legend>
        {METHODS.map((m) => (
          <label
            key={m.value}
            className={cn(
              "flex min-h-11 cursor-pointer items-center justify-center border text-sm font-semibold text-ink has-focus-visible:outline-2 has-focus-visible:outline-accent",
              method === m.value ? "border-accent bg-(--cc-raised)" : "border-line",
            )}
          >
            <input
              type="radio"
              name="sign-method"
              value={m.value}
              checked={method === m.value}
              onChange={() => {
                setMethod(m.value);
              }}
              className="sr-only"
            />
            {m.label}
          </label>
        ))}
      </fieldset>
      {method === "typed" ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="sign-name" className="text-xs text-ink-muted">
            Your full name
          </label>
          <input
            id="sign-name"
            autoComplete="name"
            value={name}
            disabled={locked}
            onChange={(e) => {
              setName(e.currentTarget.value);
            }}
            className="min-h-13 w-full min-w-0 border border-line-strong bg-(--cc-deep) px-3 font-display text-[26px] text-ink italic"
          />
        </div>
      ) : (
        <SignaturePad strokes={strokes} onChange={setStrokes} disabled={locked} />
      )}
      <Button type="submit" variant="accent" className="panel-cut min-h-12.5 text-base font-semibold whitespace-normal" disabled={locked || missing !== null} aria-describedby="sign-note">
        {props.busy ? "Signing…" : props.submitLabel}
      </Button>
      <span id="sign-note" className="text-xs leading-normal text-ink-muted">
        {missing !== null && <span className="text-accent">{missing} </span>}
        Your signature is recorded with the time, this device and a fingerprint of this exact contract. {props.next}
      </span>
    </Form>
  );
}
