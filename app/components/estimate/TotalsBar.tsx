import type { ReactNode } from "react";
import type { EstimateTotals } from "~/lib/estimate-math";
import { formatWholeCents } from "~/lib/estimates";
import { formatCents } from "~/lib/money";

/** A margin in basis points as the bar shows it: 2000 → "20.0%"; "—" when there is no price. */
function marginText(bps: number | null): string {
  if (bps === null) return "—";
  const sign = bps < 0 ? "−" : "";
  // Tenths of a percent, rounded half up: 1999 → 20.0%, 1949 → 19.5%.
  const tenths = Math.round(Math.abs(bps) / 10);
  return `${sign}${String(Math.floor(tenths / 10))}.${String(tenths % 10)}%`;
}

/** A company overhead rate as a percent: 1000 → "10%", 1250 → "12.5%". */
function overheadText(bps: number): string {
  const text = marginText(bps);
  return text.endsWith(".0%") ? `${text.slice(0, -3)}%` : text;
}

type TotalsBarProps = {
  totals: EstimateTotals | null;
  overheadBps: number | null;
  /** Save draft and Save version on a phone (the desktop has them in the page header), or nothing when read-only. */
  phoneActions: ReactNode;
};

/**
 * The totals (locked mockups Main and BuilderDesktop): on a phone a bar pinned above the bottom navigation with the
 * price, then cost, margin and the options range; on a desktop a panel beside the sections with every figure. Owner
 * and office only: the homeowner never sees cost or margin.
 */
export function TotalsBar({ totals, overheadBps, phoneActions }: TotalsBarProps) {
  const range =
    totals !== null && totals.lowPriceCents !== totals.highPriceCents
      ? `${formatWholeCents(totals.lowPriceCents)} – ${formatWholeCents(totals.highPriceCents)}`
      : null;
  const afterOverhead = overheadBps === null || totals === null ? null : marginText(totals.marginAfterOverheadBps);
  return (
    <section
      aria-label="Estimate totals"
      className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 -mx-4 flex flex-col gap-2 border-t border-accent bg-(--cc-deep)/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:panel-cut lg:static lg:mx-0 lg:gap-2.5 lg:border lg:border-accent lg:bg-surface/90 lg:p-4"
    >
      <div className="flex items-end justify-between gap-3 lg:flex-col lg:items-stretch">
        <div className="flex shrink-0 flex-col gap-0.5">
          <span className="hud whitespace-nowrap text-[11px] text-ink-muted">Price · recommended</span>
          <span className="tabular font-hud text-[26px] font-semibold lg:text-[34px]">
            {totals === null ? "—" : formatCents(totals.priceCents)}
          </span>
        </div>
        {totals === null ? (
          <span className="text-right text-[13px] text-danger">A line is past a limit. Edit it to see the totals.</span>
        ) : (
          <>
            {/* Phone: three short lines beside the price. */}
            <div className="tabular flex min-w-0 flex-col items-end gap-0.5 text-right font-hud text-[12px] text-ink-muted lg:hidden">
              <span className="whitespace-nowrap">Cost {formatCents(totals.costCents)}</span>
              <span>
                <span className="whitespace-nowrap">Margin {marginText(totals.marginBps)}</span>
                {afterOverhead !== null && <span className="whitespace-nowrap"> · after overhead {afterOverhead}</span>}
              </span>
              {range !== null && <span className="whitespace-nowrap">Options {range}</span>}
            </div>
            {/* Desktop: every figure. */}
            <dl className="m-0 hidden grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-[14px] lg:grid">
              <dt className="text-ink-muted">Cost</dt>
              <dd className="tabular m-0 text-right font-hud">{formatCents(totals.costCents)}</dd>
              <dt className="text-ink-muted">Markup</dt>
              <dd className="tabular m-0 text-right font-hud">{formatCents(totals.priceCents - totals.costCents)}</dd>
              <dt className="text-ink-muted">Margin</dt>
              <dd className="tabular m-0 text-right font-hud">{marginText(totals.marginBps)}</dd>
              <dt className="text-ink-muted">{overheadBps === null ? "After overhead" : `After overhead (${overheadText(overheadBps)})`}</dt>
              <dd className="tabular m-0 text-right font-hud">{afterOverhead ?? "Not set"}</dd>
              {range !== null && (
                <>
                  <dt className="text-ink-muted">All options</dt>
                  <dd className="tabular m-0 text-right font-hud">{range}</dd>
                </>
              )}
            </dl>
          </>
        )}
      </div>
      <p className="m-0 hidden text-[12px] text-ink-muted lg:block">Owner and office only. The homeowner never sees cost or margin.</p>
      {phoneActions !== null && <div className="lg:hidden">{phoneActions}</div>}
    </section>
  );
}
