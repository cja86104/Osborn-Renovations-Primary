import { Link } from "react-router";
import { JobTextBlock } from "~/components/jobs/JobTextBlock";
import { LineIcon } from "~/components/shell/LineIcons";
import { jobCardId } from "~/components/shell/useOpenedJob";
import { directionsUrl, formatPhone, telUrl } from "~/lib/leads";
import type { QuickTake } from "~/lib/quick-jobs";
import { cn } from "~/lib/utils";

export type TodayQuickJob = { take: QuickTake; /** "1:30 PM", with the day unless it is today. */ when: string; workDetails: string | null; crewNotes: string | null };

const ROW = "flex min-h-[60px] items-center gap-3 border-t border-brand-ink/20 py-2 text-brand-ink no-underline";
const LINK = "text-lg leading-snug font-semibold [overflow-wrap:anywhere]";
const UNDERLINED = "underline decoration-accent underline-offset-4";

/** A quick job on Today (Phase 5B spec §6; locked mockup Today): when, what's wrong, where, who, and Take payment. */
export function QuickJobToday({ job, opened }: { job: TodayQuickJob; opened: boolean }) {
  const { take, when, workDetails, crewNotes } = job;
  const { address } = take;
  const town = [address.city, [address.region, address.postalCode].filter((p) => p !== null && p !== "").join(" ")].filter((p) => p !== null && p !== "").join(", ");
  const id = jobCardId(take.jobId);
  const paid = take.total?.state === "paid";
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      aria-current={opened ? "true" : undefined}
      className={cn("panel-cut flex flex-col gap-3 border bg-brand px-4 pt-4 pb-5 text-brand-ink [--color-accent:var(--brand-accent-on-primary,#c9c9c9)]", opened ? "border-2 border-accent" : "border-accent/70")}
    >
      <div className="flex items-center justify-between gap-3 pr-3.5">
        <span className="hud text-xs font-semibold text-accent">{take.calledOff ? "Called off" : paid ? "Paid" : "Quick job"}</span>
        <span className={cn("tabular text-right font-hud text-xl font-semibold", take.calledOff && "line-through opacity-70")}>{when}</span>
      </div>
      <h2 id={`${id}-title`} className="m-0 font-heading text-[27px] leading-[1.15] font-semibold [overflow-wrap:anywhere]">
        {take.name}
      </h2>
      {take.calledOff && <p className="m-0 text-lg font-semibold">Don’t go.</p>}
      {workDetails !== null && <p className="m-0 text-[17px] leading-[1.45] whitespace-pre-line [overflow-wrap:anywhere]">{workDetails}</p>}
      {crewNotes !== null && <JobTextBlock label="Crew notes" text={crewNotes} />}
      <div>
        {address.line1 !== null && (
          <a
            href={directionsUrl({ address_line1: address.line1, address_line2: address.line2, city: address.city, region: address.region, postal_code: address.postalCode })}
            target="_blank"
            rel="noreferrer"
            className={ROW}
          >
            <LineIcon icon="job-map" className="size-[22px] shrink-0 text-accent" />
            <span className="flex min-w-0 flex-col gap-px">
              <span className={cn(LINK, UNDERLINED)}>
                {address.line1}
                {address.line2 !== null && address.line2 !== "" && `, ${address.line2}`}
              </span>
              <span className="text-[15px] opacity-85">{town === "" ? "directions" : `${town} · directions`}</span>
            </span>
          </a>
        )}
        {take.customerName !== null &&
          (take.customerPhone === null ? (
            <p className={cn(ROW, "m-0", LINK)}>{take.customerName}</p>
          ) : (
            <a href={telUrl(take.customerPhone)} className={ROW}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-accent">
                <path d="M6.5 3.5h3l1.5 4.5-2 1.5a12 12 0 0 0 5.5 5.5l1.5-2 4.5 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2Z" />
              </svg>
              <span className="flex min-w-0 flex-col gap-px">
                <span className={cn(LINK, UNDERLINED)}>{take.customerName}</span>
                <span className="text-[15px] opacity-85">{formatPhone(take.customerPhone)} · call</span>
              </span>
            </a>
          ))}
      </div>
      {!take.calledOff && !paid && (
        <Link to={`/field/jobs/${take.jobId}/pay`} className="flex min-h-[60px] items-center justify-center bg-accent px-3 py-2 text-xl font-semibold text-brand no-underline">
          Take payment
        </Link>
      )}
    </section>
  );
}
