import { UNIT_LABELS } from "~/lib/estimate-math";
import { formatCents } from "~/lib/money";
import type { ProposalLine, ProposalOption, ProposalSection, ProposalView } from "~/lib/proposals";
import { cn } from "~/lib/utils";

const QTY = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

function includesText(option: ProposalOption): string {
  return option.includes
    .map((i) => (i.allowanceCents === null ? i.description : `${i.description} (allowance ${formatCents(i.allowanceCents)})`))
    .join(" · ");
}

function LineTag({ line }: { line: ProposalLine }) {
  const tag = line.kind === "allowance" ? "Allowance · you pick" : line.kind === "credit" ? "Credit" : line.specialOrder ? "Special order" : null;
  if (tag === null) return null;
  return <span className="hud mt-1 inline-block border border-line px-1.5 py-px text-[10px] text-accent">{tag}</span>;
}

/** Every line of an option with its price (the itemized view). */
function Lines({ lines }: { lines: ProposalLine[] }) {
  return (
    <ul className="m-0 list-none border-t border-line p-0">
      {lines.map((line, index) => (
        <li key={index} className="flex gap-3 border-b border-line px-3 py-2.5 last:border-b-0">
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold [overflow-wrap:anywhere] text-ink">{line.description}</div>
            {line.kind === "item" && !line.specialOrder ? (
              <div className="tabular font-hud text-[13px] text-ink-muted">
                {QTY.format(line.qtyMilli / 1000)} {UNIT_LABELS[line.unit]}
              </div>
            ) : (
              <LineTag line={line} />
            )}
          </div>
          <span className="tabular font-hud self-center text-[15px] text-ink">{formatCents(line.priceCents)}</span>
        </li>
      ))}
    </ul>
  );
}

type SectionProps = {
  section: ProposalSection;
  view: ProposalView;
  picked: string | undefined;
  onPick: (sectionId: string, optionId: string) => void;
  locked: boolean;
  /** False until the page runs in the browser: a choice made before then would be lost. */
  ready: boolean;
};

function ChoiceSection({ section, view, picked, onPick, locked, ready }: SectionProps) {
  const chosen = section.options.find((o) => o.id === picked);
  return (
    <section className="panel-cut border border-line-strong bg-surface/90" aria-labelledby={`s-${section.id}`}>
      <fieldset className="m-0 border-0 p-0" disabled={locked || !ready}>
        <div className="flex items-baseline justify-between gap-3 px-3 pt-3 pb-2">
          <legend id={`s-${section.id}`} className="float-left m-0 p-0 font-heading text-xl font-semibold text-ink">
            {section.name}
          </legend>
          <span className="hud text-[10px] text-ink-muted">{locked ? "Your choice" : "Choose one"}</span>
        </div>
        <div className={cn("clear-both grid gap-2 px-3 pb-3", view.priceView === "line_items" ? "grid-cols-3" : "lg:grid-cols-3")}>
          {section.options.map((option) => {
            const selected = option.id === picked;
            const recommended = option.id === section.recommendedOptionId;
            return (
              <label
                key={option.id}
                className={cn(
                  "flex cursor-pointer gap-2.5 border p-2.5 has-focus-visible:outline-2 has-focus-visible:outline-accent",
                  selected ? "border-accent bg-(--cc-raised)" : "border-line",
                  view.priceView === "line_items" && "flex-col items-center gap-0.5 text-center",
                )}
              >
                <input
                  type="radio"
                  name={`pick-${section.id}`}
                  value={option.id}
                  checked={selected}
                  onChange={() => {
                    onPick(section.id, option.id);
                  }}
                  className={cn("mt-1 size-[18px] shrink-0 accent-(--color-accent)", view.priceView === "line_items" && "sr-only")}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className={cn("flex flex-wrap items-center justify-between gap-x-2 gap-y-1 font-semibold text-ink", view.priceView === "line_items" && "justify-center")}>
                    <span>
                      {option.name}
                      {recommended && view.priceView === "line_items" && " ★"}
                    </span>
                    {recommended && view.priceView !== "line_items" && (
                      <span className="hud bg-accent px-1.5 py-0.5 text-[9px] text-accent-ink">Recommended</span>
                    )}
                    <span className="tabular font-hud">{formatCents(option.priceCents)}</span>
                  </span>
                  {view.priceView === "option_totals" && option.includes.length > 0 && (
                    <span className="text-[13px] leading-snug text-ink-muted [overflow-wrap:anywhere]">{includesText(option)}</span>
                  )}
                </span>
              </label>
            );
          })}
        </div>
        {view.priceView === "line_items" && chosen?.lines !== undefined && <Lines lines={chosen.lines} />}
      </fieldset>
    </section>
  );
}

function FixedSection({ section, view }: { section: ProposalSection; view: ProposalView }) {
  const option = section.options[0];
  if (option === undefined) return null;
  const allowance = option.includes.length === 1 && option.includes[0]?.allowanceCents !== null;
  return (
    <section className="panel-cut border border-line bg-surface/90" aria-labelledby={`s-${section.id}`}>
      <div className="flex flex-col gap-1.5 p-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id={`s-${section.id}`} className="m-0 font-heading text-xl font-semibold text-ink">
            {section.name}
          </h2>
          <span className="tabular font-hud text-[15px] text-ink">{formatCents(option.priceCents)}</span>
        </div>
        {allowance && <span className="hud self-start border border-line px-1.5 py-px text-[10px] text-accent">Allowance · you pick</span>}
        {view.priceView === "option_totals" && option.includes.length > 0 && (
          <p className="m-0 text-[13px] leading-snug text-ink-muted [overflow-wrap:anywhere]">{includesText(option)}</p>
        )}
      </div>
      {view.priceView === "line_items" && option.lines !== undefined && <Lines lines={option.lines} />}
    </section>
  );
}

/** The proposal's sections: a choice for each section with options, fixed scope for the rest (locked mockups). */
export function ProposalSections(props: { view: ProposalView; picks: Record<string, string>; onPick: (sectionId: string, optionId: string) => void; locked: boolean; ready: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      {props.view.sections.map((section) =>
        section.fixed ? (
          <FixedSection key={section.id} section={section} view={props.view} />
        ) : (
          <ChoiceSection key={section.id} section={section} view={props.view} picked={props.picks[section.id]} onPick={props.onPick} locked={props.locked} ready={props.ready} />
        ),
      )}
    </div>
  );
}
