import { Link } from "react-router";
import { DirectionsIcon, IconLink, OutlineTag, OverdueTag, overdueLabel, PhoneIcon, PlusIcon } from "~/components/leads/LeadParts";
import { directionsUrl, formatLeadTime, leadStageLabel, telUrl, type LeadStage } from "~/lib/leads";
import type { LeadCard, VisitRow } from "~/lib/leads.server";

const PANEL = "panel-cut border border-line-strong bg-surface/90";

/**
 * The phone home's lead panels (spec §7.1): the person's own next steps and visits due today ("for you", overdue
 * first, in red), every open lead per stage with every overdue next step, then New lead. They sit at the bottom of
 * the phone home, below the job panels (Chris, 13 Dec 2026). Phones only; the desktop Command Center keeps its mockup.
 */
export function LeadsHomePanels({
  nextSteps,
  visitsToday,
  counts,
  overdue,
  timeZone,
  nowIso,
}: {
  nextSteps: LeadCard[];
  visitsToday: VisitRow[];
  counts: { stage: LeadStage; count: number }[];
  overdue: number;
  timeZone: string;
  nowIso: string;
}) {
  const now = new Date(nowIso);
  const items = nextSteps.length + visitsToday.length;
  return (
    <div className="order-4 flex flex-col gap-4 lg:hidden">
      <section className={PANEL} aria-labelledby="next-steps-today">
        <div className="flex items-baseline justify-between border-b border-line px-3.5 py-3">
          <h2 id="next-steps-today" className="m-0 font-heading text-[19px] font-semibold">
            Next steps today
          </h2>
          <span className="hud text-[10px] text-ink-muted">{items === 0 ? "All clear" : `${String(items)} for you`}</span>
        </div>
        {items === 0 ? (
          <p className="m-0 px-3.5 py-3 text-[15px] text-ink-muted">Nothing due today. Add a lead when the phone rings.</p>
        ) : (
          <ul className="m-0 list-none divide-y divide-line p-0">
            {nextSteps.map((lead) => (
              <li key={lead.id} className="flex items-center gap-2.5 px-3.5 py-3">
                <Link to={`/office/leads/${lead.id}`} className="min-w-0 flex-1 text-ink">
                  <span className="block truncate text-[16px] font-semibold">
                    {lead.nextStep} · {lead.name}
                  </span>
                  <span className="block truncate text-[13px] text-ink-muted">
                    {lead.description}
                    {lead.town === null ? "" : ` · ${lead.town}`}
                  </span>
                  {lead.overdue && lead.nextStepDue !== null ? (
                    <span className="mt-1 inline-block">
                      <OverdueTag>{overdueLabel(lead.nextStepDue, now)}</OverdueTag>
                    </span>
                  ) : (
                    lead.nextStepDue !== null && (
                      <span className="mt-1 block text-[12px] text-accent">{formatLeadTime(lead.nextStepDue, timeZone)}</span>
                    )
                  )}
                </Link>
              </li>
            ))}
            {visitsToday.map((visit) => (
              <li key={visit.id} className="flex items-center gap-2.5 px-3.5 py-3">
                <Link to={`/office/leads/${visit.leadId}`} className="min-w-0 flex-1 text-ink">
                  <span className="block text-[16px] font-semibold">
                    Site visit · {new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(visit.startsAt))}
                  </span>
                  <span className="block truncate text-[13px] text-ink-muted">
                    {visit.name}
                    {visit.address.address_line1 === null ? "" : ` · ${visit.address.address_line1}`}
                    {visit.address.city === null ? "" : `, ${visit.address.city}`}
                  </span>
                  <span className="mt-1 inline-block">
                    <OutlineTag>{visit.description}</OutlineTag>
                  </span>
                </Link>
                <IconLink href={directionsUrl(visit.address)} label={`Directions to ${visit.address.address_line1 ?? visit.name}`} external>
                  <DirectionsIcon />
                </IconLink>
                {visit.phone !== null && (
                  <IconLink href={telUrl(visit.phone)} label={`Call ${visit.name}`}>
                    <PhoneIcon />
                  </IconLink>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={`${PANEL} flex flex-col gap-2.5 px-3.5 py-3`} aria-labelledby="leads-counts">
        <div className="flex items-baseline justify-between">
          <h2 id="leads-counts" className="m-0 font-heading text-[19px] font-semibold">
            Leads
          </h2>
          <Link to="/office/leads" className="text-[14px] text-accent">
            Open leads
          </Link>
        </div>
        <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0">
          {counts.map((c) => (
            <li key={c.stage} className="border border-line p-2">
              <span className="hud block text-[9px] text-ink-muted">{c.stage === "proposal_sent" ? "Proposal" : leadStageLabel(c.stage)}</span>
              <span className="hud block text-[22px] font-semibold tabular">{c.count}</span>
            </li>
          ))}
          <li className="border border-danger p-2">
            <span className="hud block text-[9px] text-danger">Overdue</span>
            <span className="hud block text-[22px] font-semibold text-danger tabular">{overdue}</span>
          </li>
        </ul>
      </section>

      {/* Same look as the Leads board's New lead button. */}
      <Link
        to="/office/leads/new"
        className="panel-cut flex min-h-11 items-center gap-2 self-end bg-accent px-4 font-semibold text-accent-ink"
      >
        <PlusIcon />
        New lead
      </Link>
    </div>
  );
}
