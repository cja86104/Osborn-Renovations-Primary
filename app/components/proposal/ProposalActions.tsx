import { useState } from "react";
import { Form } from "react-router";
import { Button } from "~/components/ui/button";
import { formatCents } from "~/lib/money";
import type { ProposalView } from "~/lib/proposals";
import { charCount } from "~/lib/jobs";

/** The chosen option of each section with its price, in order (fixed sections included). */
export function pickedLines(view: ProposalView, picks: Record<string, string>): { label: string; priceCents: number }[] {
  return view.sections.flatMap((s) => {
    const option = s.fixed ? s.options[0] : s.options.find((o) => o.id === picks[s.id]);
    return option === undefined ? [] : [{ label: s.fixed ? s.name : `${s.name} · ${option.name}`, priceCents: option.priceCents }];
  });
}

/** Your total and the three actions: the phone's pinned bar and the desktop's side panel (locked mockups). */
export function ProposalSummary(props: {
  view: ProposalView;
  picks: Record<string, string>;
  totalCents: number | null;
  canAnswer: boolean;
  pdfHref: string | null;
  /** False until the page runs in the browser: these buttons only change what the screen shows. */
  ready: boolean;
  onAccept: () => void;
  onAsk: () => void;
  onDecline: () => void;
}) {
  const lines = pickedLines(props.view, props.picks);
  return (
    <aside
      aria-label="Your total"
      className="panel-cut sticky bottom-0 z-10 flex flex-col gap-3 border-t border-accent bg-surface p-3.5 lg:top-24 lg:bottom-auto lg:border lg:p-5"
    >
      <div className="flex items-end justify-between gap-3 lg:flex-col lg:items-start">
        <span className="hud text-[11px] text-ink-muted">Your total</span>
        <span className="tabular font-hud text-[28px] font-semibold text-ink lg:text-[40px] lg:leading-none">
          {props.totalCents === null ? "Pick your options" : formatCents(props.totalCents)}
        </span>
      </div>
      <ul className="m-0 hidden list-none flex-col gap-1.5 p-0 text-sm text-ink-muted lg:flex">
        {lines.map((l) => (
          <li key={l.label} className="flex justify-between gap-3">
            <span className="min-w-0 [overflow-wrap:anywhere]">{l.label}</span>
            <span className="tabular font-hud">{formatCents(l.priceCents)}</span>
          </li>
        ))}
      </ul>
      {props.canAnswer && (
        <div className="flex gap-2 lg:flex-col">
          <Button variant="secondary" className="min-h-12 flex-1 lg:order-2" onClick={props.onAsk} disabled={!props.ready}>
            Ask a question
          </Button>
          <Button variant="secondary" className="min-h-12 flex-1 lg:order-3" onClick={props.onDecline} disabled={!props.ready}>
            Decline
          </Button>
          <Button variant="accent" className="panel-cut min-h-12 flex-[1.4] font-semibold lg:order-1" onClick={props.onAccept} disabled={!props.ready || props.totalCents === null}>
            Accept…
          </Button>
        </div>
      )}
      {props.pdfHref !== null && (
        <a href={props.pdfHref} className="flex min-h-11 items-center gap-2 text-sm text-accent">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
          </svg>
          Download PDF
        </a>
      )}
    </aside>
  );
}

/** Accept: what they're accepting, the tick and their typed name (locked mockup Accept). */
export function AcceptForm(props: { view: ProposalView; picks: Record<string, string>; totalCents: number; busy: boolean; onBack: () => void }) {
  const [agreed, setAgreed] = useState(false);
  const [name, setName] = useState("");
  const nameOk = name.trim() !== "" && charCount(name.trim()) <= 120;
  return (
    <Form method="post" className="flex flex-col gap-4">
      <input type="hidden" name="intent" value="accept" />
      <input type="hidden" name="picks" value={JSON.stringify(props.picks)} />
      <input type="hidden" name="totalCents" value={String(props.totalCents)} />
      <div className="flex items-center gap-3">
        <Button variant="secondary" size="icon" aria-label="Back to the proposal" onClick={props.onBack}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M15 5 8 12l7 7" />
          </svg>
        </Button>
        <div className="flex flex-col">
          <span className="hud text-[10px] text-ink-muted">
            {props.view.title} · Version {props.view.versionNumber}
          </span>
          <h2 className="m-0 font-heading text-2xl font-medium text-ink italic">Accept the proposal</h2>
        </div>
      </div>
      <section className="panel-cut border border-line-strong bg-surface/90">
        <div className="border-b border-line px-3 py-2.5">
          <span className="hud text-[10px] text-ink-muted">What you&apos;re accepting</span>
        </div>
        <ul className="m-0 list-none p-0">
          {pickedLines(props.view, props.picks).map((l) => (
            <li key={l.label} className="flex justify-between gap-3 border-b border-line px-3 py-2.5 text-[15px] text-ink">
              <span className="min-w-0 [overflow-wrap:anywhere]">{l.label}</span>
              <span className="tabular font-hud">{formatCents(l.priceCents)}</span>
            </li>
          ))}
          <li className="flex items-baseline justify-between gap-3 p-3">
            <span className="hud text-[11px] text-accent">Total</span>
            <span className="tabular font-hud text-[26px] font-semibold text-ink">{formatCents(props.totalCents)}</span>
          </li>
        </ul>
      </section>
      <label className="flex items-start gap-3 border border-line-strong p-3 text-[15px] leading-normal text-ink">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => {
            setAgreed(e.currentTarget.checked);
          }}
          className="mt-0.5 size-[22px] shrink-0 accent-(--color-accent)"
        />
        <span>I accept this proposal: the work described, the options I picked and the total above.</span>
      </label>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="typed-name" className="hud text-[10px] text-ink-muted">
          Type your full name
        </label>
        <input
          id="typed-name"
          name="typedName"
          autoComplete="name"
          value={name}
          onChange={(e) => {
            setName(e.currentTarget.value);
          }}
          className="min-h-12 border border-line-strong bg-(--cc-deep) px-3 font-heading text-xl text-ink italic"
        />
      </div>
      <p className="m-0 text-[13px] leading-relaxed text-ink-muted">
        Accepting records your name, the options and prices, the date and time, and this device. The contract comes next. Nothing is charged today.
      </p>
      <Button type="submit" variant="accent" className="panel-cut min-h-13 text-base font-semibold" disabled={!agreed || !nameOk || props.busy}>
        {props.busy ? "Accepting…" : "Accept proposal"}
      </Button>
    </Form>
  );
}

/** Ask a question or decline, each a short form (locked mockup States). */
export function AnswerForm(props: { kind: "ask" | "decline"; busy: boolean; onCancel: () => void }) {
  const ask = props.kind === "ask";
  return (
    <Form method="post" className="panel-cut flex flex-col gap-2 border border-line-strong bg-surface/90 p-3.5">
      <input type="hidden" name="intent" value={props.kind} />
      <label htmlFor={`answer-${props.kind}`} className="text-[15px] text-ink">
        {ask ? (
          "What would you like to ask?"
        ) : (
          <>
            Reason <span className="text-ink-muted">(optional)</span>
          </>
        )}
      </label>
      <textarea
        id={`answer-${props.kind}`}
        name={ask ? "question" : "reason"}
        rows={ask ? 3 : 2}
        required={ask}
        className="resize-none border border-line-strong bg-(--cc-deep) p-2.5 text-[15px] text-ink"
      />
      {ask && <span className="text-xs text-ink-muted">The office will answer by phone or email.</span>}
      <div className="flex gap-2">
        <Button variant="ghost" className="min-h-11" onClick={props.onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant={ask ? "accent" : "secondary"} className="min-h-11 flex-1" disabled={props.busy}>
          {ask ? "Send question" : "Decline proposal"}
        </Button>
      </div>
    </Form>
  );
}
