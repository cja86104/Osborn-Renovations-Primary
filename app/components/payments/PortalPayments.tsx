import { Link } from "react-router";
import { Panel } from "~/components/command/Panel";
import { FaceTag } from "~/components/payments/FaceTag";
import { ScheduleTrack } from "~/components/payments/ScheduleTrack";
import { homeownerSchedule, nextPayment, type MyPayments } from "~/lib/homeowner-payments";
import { formatCents } from "~/lib/money";
import { cn } from "~/lib/utils";

/**
 * Payments on the homeowner's home (Phase 5A spec §6, locked mockup Portal): paid to date, the next amount, and every
 * payment in the signed contract with where it stands. `named` adds the job for a contract that isn't on the project
 * the page shows.
 */
export function PortalPayments({ contract, online, named }: { contract: MyPayments; online: boolean; named: boolean }) {
  const { rows, segments, label } = homeownerSchedule(contract, online);
  const next = nextPayment(contract);
  return (
    <Panel title={named ? `Payments · ${contract.jobName}` : "Payments"} headingId={`payments-${contract.contractId}`}>
      <div className="flex flex-col gap-3.5">
        <dl className="m-0 grid grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <dt className="hud text-[11px] text-ink-muted">Paid to date</dt>
            <dd className="tabular m-0 font-hud text-[22px] leading-none font-semibold sm:text-[26px]">{formatCents(contract.paidCents)}</dd>
          </div>
          <div className="flex min-w-0 flex-col gap-1 border-l border-line-strong pl-4">
            <dt className="hud text-[11px] text-ink-muted">{next.label}</dt>
            <dd className="tabular m-0 font-hud text-[22px] leading-none font-semibold sm:text-[26px]">{formatCents(next.cents)}</dd>
          </div>
        </dl>
        <ScheduleTrack segments={segments} label={label} />
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {rows.map((row) => (
            <li key={row.place} className={cn("flex flex-col gap-2.5 border px-3 py-2.5", row.tag.tone === "alert" ? "border-danger" : row.pay ? "border-accent" : "border-line")}>
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[15px] font-semibold [overflow-wrap:anywhere]">{row.name}</span>
                  <span className="text-[13px] leading-snug whitespace-pre-line text-ink-muted [overflow-wrap:anywhere]">{row.line}</span>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className="tabular font-hud text-[15px] font-semibold">{formatCents(row.amountCents)}</span>
                  <FaceTag tag={row.tag} />
                </div>
              </div>
              {row.invoiceId !== null && (
                <Link
                  to={`/portal/invoices/${row.invoiceId}`}
                  aria-label={`${row.pay && online ? "View invoice and pay" : "View invoice"}, ${row.name}`}
                  className={cn(
                    "flex items-center justify-center px-3 text-center text-sm no-underline",
                    row.pay ? "panel-cut min-h-12 bg-accent font-semibold text-accent-ink hover:bg-accent/90" : "min-h-11 border border-line-strong text-ink hover:border-accent",
                  )}
                >
                  {row.pay && online ? "View invoice and pay" : "View invoice"}
                </Link>
              )}
            </li>
          ))}
        </ul>
        <p className="m-0 text-[13px] leading-normal text-ink-muted">
          Contract price <span className="tabular font-hud">{formatCents(contract.totalCents)}</span>.{" "}
          {contract.cancelled ? "The contract was cancelled, so nothing more will be billed." : "Changes to it are always in writing and signed by you."}
        </p>
      </div>
    </Panel>
  );
}
