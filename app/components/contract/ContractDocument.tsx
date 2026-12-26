import { InitialsField } from "~/components/contract/InitialsField";
import { datesText, dueText, numberedTerms, tradePartnerTexts, type ContractView } from "~/lib/contracts";
import { UNIT_LABELS } from "~/lib/estimate-math";
import { formatCents } from "~/lib/money";
import type { ProposalOption } from "~/lib/proposals";
import { cn } from "~/lib/utils";

const LABEL = "hud m-0 text-[11px] font-semibold text-ink-muted";
const CARD = "panel-cut flex flex-col gap-2.5 border border-line-strong bg-surface/90 p-3.5 lg:p-4";
const QTY = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

function names(list: string[]): string {
  return list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list.at(-1) ?? ""}`;
}

/** "Osborn Renovations LLC, PA HIC PA080439, and Dana Miller and Sam Miller, homeowners." */
export function partiesText(view: ContractView): string {
  const { company, homeowners } = view.parties;
  const contractor = [company.legalName, ...company.identifiers.map((i) => `${i.label} ${i.value}`)].join(", ");
  return `${contractor}, and ${names(homeowners.map((h) => h.name))}, ${homeowners.length === 1 ? "homeowner" : "homeowners"}.`;
}

/** What one part of the work includes, in the contract's price view. */
function Includes({ option }: { option: ProposalOption }) {
  if (option.lines !== undefined) {
    return (
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {option.lines.map((l, i) => (
          <li key={i} className="flex justify-between gap-3">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {l.description}{" "}
              <span className="tabular font-hud text-xs text-ink-muted">
                {QTY.format(l.qtyMilli / 1000)} {UNIT_LABELS[l.unit]}
              </span>
            </span>
            <span className="tabular font-hud">{formatCents(l.priceCents)}</span>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {option.includes.map((item, i) => (
        <li key={i} className="[overflow-wrap:anywhere]">
          {item.description}
          {item.allowanceCents !== null && ` · allowance ${formatCents(item.allowanceCents)}`}
        </li>
      ))}
    </ul>
  );
}

/**
 * The contract as a page (locked mockups SignPhone, ContractDesktop): the parties, the work and its price, the
 * payments, then the terms. It says what the PDF says, from the same frozen document. While `initials` is given, each
 * marked section has a box for the signer's initials.
 */
export function ContractDocument({
  view,
  initials,
  disabled = false,
  onInitials,
}: {
  view: ContractView;
  initials: Record<string, string> | null;
  disabled?: boolean;
  onInitials?: (key: string, value: string) => void;
}) {
  const { insurer } = view.parties.company;
  const dates = datesText(view);
  const also = [insurer === null ? null : `Insured by ${insurer.name}, policy ${insurer.policy}.`, ...tradePartnerTexts(view)].filter((v) => v !== null).join(" ");
  const parts = view.sections.flatMap((s) => s.options.map((option) => ({ id: s.id, label: `${s.name} · ${option.name}`, option })));
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <section className="flex flex-col gap-1.5" aria-labelledby="contract-between">
        <h2 id="contract-between" className={LABEL}>
          Between
        </h2>
        <p className="m-0 text-[15px] leading-normal text-ink [overflow-wrap:anywhere]">{partiesText(view)}</p>
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-2 xl:items-start">
        <section className={CARD} aria-labelledby="contract-work">
          <h2 id="contract-work" className={LABEL}>
            The work and the price
          </h2>
          <dl className="m-0 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 text-[15px] text-ink">
            {parts.map((p) => (
              <div key={p.id} className="contents">
                <dt className="[overflow-wrap:anywhere]">{p.label}</dt>
                <dd className="tabular m-0 text-right font-hud">{formatCents(p.option.priceCents)}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-line pt-2">
            <span className="font-semibold text-ink">Contract price</span>
            <span className="tabular font-hud text-2xl font-semibold text-ink">{formatCents(view.totalCents)}</span>
            <span className="w-full text-xs text-ink-muted">Fixed; changes by signed change order.</span>
          </div>
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm text-accent underline-offset-4 hover:underline">What&apos;s included in each</summary>
            <div className="flex flex-col gap-3 pb-1 text-sm text-ink">
              {parts.map((p) => (
                <div key={p.id} className="flex flex-col gap-1">
                  <h3 className="m-0 text-sm font-semibold">{p.label}</h3>
                  <Includes option={p.option} />
                </div>
              ))}
            </div>
          </details>
          {view.exclusions !== null && (
            <p className="m-0 text-[13px] leading-normal whitespace-pre-line text-ink-muted [overflow-wrap:anywhere]">
              <span className="text-ink">Not included:</span> {view.exclusions}
            </p>
          )}
        </section>

        <section className={CARD} aria-labelledby="contract-payments">
          <h2 id="contract-payments" className={LABEL}>
            Payments
          </h2>
          <ol className="m-0 flex list-none flex-col gap-1.5 p-0 text-[15px] text-ink">
            {view.schedule.map((r, i) => (
              <li key={i} className="flex justify-between gap-3 border-b border-line pb-1.5 last:border-b-0">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {r.name}
                  <span className="block text-xs text-ink-muted">{dueText(r)}</span>
                </span>
                <span className="tabular font-hud">{formatCents(r.amountCents)}</span>
              </li>
            ))}
          </ol>
          {dates !== null && <p className="m-0 text-[13px] text-ink-muted">{dates}</p>}
          {also !== "" && <p className="m-0 text-[13px] text-ink-muted [overflow-wrap:anywhere]">{also}</p>}
          {view.paymentTerms !== null && <p className="m-0 text-[13px] whitespace-pre-line text-ink-muted [overflow-wrap:anywhere]">{view.paymentTerms}</p>}
        </section>
      </div>

      <section className="flex flex-col gap-4" aria-labelledby="contract-terms">
        <h2 id="contract-terms" className={LABEL}>
          Terms
        </h2>
        {numberedTerms(view).map((t) => {
          const value = initials !== null && t.initial ? (initials[t.key] ?? "") : null;
          return (
            <article
              key={t.key}
              className={cn(
                "flex flex-col gap-2",
                value !== null && "border p-3 lg:flex-row lg:items-start lg:gap-5 lg:px-4 lg:py-3.5",
                value !== null && (value === "" ? "border-line-strong" : "border-accent"),
              )}
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <h3 className="m-0 font-heading text-lg font-semibold text-ink [overflow-wrap:anywhere] lg:text-xl">{t.heading}</h3>
                <p className="m-0 max-w-[72ch] text-[15px] leading-relaxed whitespace-pre-line text-ink [overflow-wrap:anywhere]">{t.text}</p>
              </div>
              {value !== null && (
                <InitialsField
                  section={t.heading}
                  value={value}
                  disabled={disabled}
                  onChange={(next) => {
                    onInitials?.(t.key, next);
                  }}
                />
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
