import { Form, Link } from "react-router";
import { Panel } from "~/components/command/Panel";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { fieldClass } from "~/components/ui/input";
import type { TemplateSummary } from "~/lib/cost-library";
import { type EstimateSummary, formatWholeCents } from "~/lib/estimates";
import { formatCents } from "~/lib/money";
import { cn } from "~/lib/utils";

/** A margin from a version's cost and price, one decimal: "19.6%"; "—" when there is no price. */
function marginText(costCents: number, priceCents: number): string {
  if (priceCents <= 0) return "—";
  const tenths = Math.round(((priceCents - costCents) * 1000) / priceCents);
  const sign = tenths < 0 ? "−" : "";
  const abs = Math.abs(tenths);
  return `${sign}${String(Math.floor(abs / 10))}.${String(abs % 10)}%`;
}

/** The figure lines under a version's total: the options range on the lead, the cost on the job (mockup Panels). */
function VersionFigures({
  summary,
  show,
}: {
  summary: EstimateSummary;
  show: "range" | "cost";
}) {
  const v = summary.latest;
  if (v === null) return null;
  const margin = `margin ${marginText(v.costCents, v.priceCents)}`;
  const detail =
    show === "cost"
      ? `Cost ${formatCents(v.costCents)} · ${margin}`
      : v.lowPriceCents !== v.highPriceCents
        ? `Options ${formatWholeCents(v.lowPriceCents)} – ${formatWholeCents(v.highPriceCents)} · ${margin}`
        : margin;
  return (
    <>
      <span className="tabular font-hud text-[28px] font-semibold">
        {formatCents(v.priceCents)}
      </span>
      <span className="tabular font-hud text-[13px] text-ink-muted">
        {detail}
      </span>
    </>
  );
}

type LeadEstimateProps = {
  summary: EstimateSummary | null;
  leadId: string;
  /** The lead is open (not won or lost): an estimate can be started. */
  open: boolean;
  templates: TemplateSummary[];
  busy: boolean;
  message: { ok?: string; error?: string } | null;
};

/**
 * The lead panel's Estimate card (locked mockup Panels): the latest version and its recommended total with Open
 * estimate, or Start blank estimate and Start from template when there is none. Starting moves the lead to Estimating.
 */
export function LeadEstimateCard({
  summary,
  leadId,
  open,
  templates,
  busy,
  message,
}: LeadEstimateProps) {
  if (summary === null && !open) return null;
  const latest = summary?.latest ?? null;
  return (
    <Panel
      title="Estimate"
      headingId="lead-estimate"
      aside={
        latest !== null && (
          <span className="border border-line-strong px-1.5 text-[10px] text-accent">
            Version {latest.number}
          </span>
        )
      }
    >
      {summary === null ? (
        <div className="flex flex-col gap-2.5">
          <p className="m-0 text-[14px] text-ink-muted">
            Starting moves the lead to Estimating.
          </p>
          <Form method="post">
            <input type="hidden" name="intent" value="start-estimate" />
            <Button
              type="submit"
              variant="accent"
              className="panel-cut min-h-12 w-full text-[15px]"
              disabled={busy}
            >
              Start blank estimate
            </Button>
          </Form>
          {templates.length > 0 && (
            <Form method="post" className="flex flex-col gap-2.5">
              <input type="hidden" name="intent" value="start-estimate" />
              <label
                htmlFor="start-template"
                className="hud text-[10px] text-ink-muted"
              >
                Or start from a template
              </label>
              <select
                id="start-template"
                name="templateId"
                className={cn(fieldClass, "min-h-12")}
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.trade === null ? t.name : `${t.name} · ${t.trade}`}
                  </option>
                ))}
              </select>
              <Button
                type="submit"
                variant="secondary"
                className="min-h-11"
                disabled={busy}
              >
                Start from template
              </Button>
              <p className="m-0 text-[12px] text-ink-muted">
                Library lines take today&apos;s prices. Lines whose item changed
                are marked “check the price”.
              </p>
            </Form>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {latest === null ? (
            <span className="text-[14px] text-ink-muted">
              No version saved yet.
            </span>
          ) : (
            <>
              <span className="hud text-[10px] text-ink-muted">
                Recommended
              </span>
              <VersionFigures summary={summary} show="range" />
              {summary.draftChanged && open && (
                <span className="text-[13px] text-accent">
                  Draft has unsaved changes
                </span>
              )}
            </>
          )}
          <Link
            to={`/office/leads/${leadId}/estimate`}
            className="panel-cut mt-1.5 flex min-h-12 items-center justify-center bg-accent text-[15px] font-semibold text-accent-ink no-underline"
          >
            Open estimate
          </Link>
        </div>
      )}
      {message?.error !== undefined && (
        <FormMessage tone="error">{message.error}</FormMessage>
      )}
    </Panel>
  );
}

/** The job panel's Estimate card (locked mockup Panels): the latest version, read-only; owner and office only. */
export function JobEstimateCard({
  summary,
  savedText,
}: {
  summary: EstimateSummary;
  savedText: string | null;
}) {
  const v = summary.latest;
  return (
    <Panel
      title="Estimate"
      headingId="job-estimate"
      aside={
        <span className="border border-line px-1.5 text-[10px]">Read-only</span>
      }
    >
      <div className="flex flex-col gap-2">
        {v === null ? (
          <span className="text-[14px] text-ink-muted">
            No version was saved.
          </span>
        ) : (
          <>
            <span className="text-[15px] font-semibold">
              {v.label === null
                ? `Version ${String(v.number)}`
                : `Version ${String(v.number)} · ${v.label}`}
            </span>
            {savedText !== null && (
              <span className="tabular font-hud text-[13px] text-ink-muted">
                {savedText}
              </span>
            )}
            <VersionFigures summary={summary} show="cost" />
          </>
        )}
        <Link
          to={
            v === null
              ? `/office/leads/${summary.leadId}/estimate`
              : `/office/leads/${summary.leadId}/estimate?version=${v.id}`
          }
          className="mt-1.5 flex min-h-11 items-center justify-center border border-line-strong text-[14px] text-ink no-underline hover:border-accent"
        >
          View estimate
        </Link>
        <p className="m-0 text-[12px] text-ink-muted">
          Owner and office only. Price changes from here are change orders.
        </p>
      </div>
    </Panel>
  );
}
