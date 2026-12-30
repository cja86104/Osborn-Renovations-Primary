import { data } from "react-router";
import { QuickJobToday, type TodayQuickJob } from "~/components/field/QuickJobToday";
import { JobTextBlock } from "~/components/jobs/JobTextBlock";
import { jobCardId, useOpenedJob } from "~/components/shell/useOpenedJob";
import { requireArea } from "~/lib/auth/area-guard.server";
import type { RequiredSession } from "~/lib/auth/session.server";
import { getBrand } from "~/lib/brand.server";
import { formatDay } from "~/lib/clock";
import { jobStatusLabel } from "~/lib/jobs";
import { myCrewNotes } from "~/lib/jobs.server";
import { todayWhen } from "~/lib/quick-jobs";
import { myQuickJobs, quickJobToday } from "~/lib/quick-jobs.server";
import { jobParam } from "~/lib/search-params";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/field._index";

export function meta() {
  return [{ title: "Today" }];
}

type CrewLead = { name: string; phone: string | null };

/**
 * A phone job_contacts shared, or null. The generated type says string, but the function returns null wherever
 * the phone is withheld, so the value is taken as possibly null here.
 */
function sharedPhone(value: string | null): string | null {
  const phone = value?.trim() ?? "";
  return phone === "" ? null : phone;
}

/** The job's crew lead as this person may see them (0002 job_contacts: a crew lead's phone only reaches their crew). */
async function crewLeadOf(session: RequiredSession, jobId: string): Promise<CrewLead | null> {
  const { data: contacts, error } = await session.supabase.rpc("job_contacts", { p_job: jobId });
  if (error !== null) throw error;
  const lead = contacts.find((c) => c.job_role === "crew_lead" && c.user_id !== session.user.id);
  if (lead === undefined) return null;
  return { name: lead.display_name, phone: sharedPhone(lead.phone) };
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "field");
  // ?job=<id> from a "You were added to …" notification: that job's card is brought into view and marked.
  const opened = jobParam(new URL(request.url));
  // RLS limits jobs to the ones this person is on.
  const [toDo, jobs, brand] = await Promise.all([
    myQuickJobs(session),
    session.supabase.from("jobs").select("id, name, status, work_details").order("created_at", { ascending: false }),
    getBrand(session.supabase),
  ]);
  if (jobs.error !== null) throw jobs.error;
  if (brand === null) throw data("The company isn't set up yet.", { status: 503, headers: session.headers });
  // A finished job is off Today, or every small call ever done would stay there. One a notification opens still shows,
  // so "Called off, don't go" has something to open.
  const finished = jobs.data.find((job) => job.id === opened && job.status === "complete");
  const openedQuick = finished === undefined ? null : await quickJobToday(session, finished.id);
  const quick = openedQuick === null ? toDo : [openedQuick, ...toDo];
  const quickIds = new Set(quick.map((take) => take.jobId));
  const others = jobs.data.filter((job) => !quickIds.has(job.id) && (job.status !== "complete" || job.id === opened));
  const [notes, leads] = await Promise.all([
    myCrewNotes(session),
    Promise.all(others.map((job) => crewLeadOf(session, job.id))),
  ]);
  const now = new Date();
  const quickJobs: TodayQuickJob[] = quick.map((take) => ({
    take,
    when: todayWhen(take.scheduledAt, brand.timeZone, now),
    workDetails: jobs.data.find((job) => job.id === take.jobId)?.work_details ?? null,
    crewNotes: notes.get(take.jobId) ?? null,
  }));
  const cards = others.map((job, i) => ({
    id: job.id,
    name: job.name,
    status: job.status,
    lead: leads[i] ?? null,
    workDetails: job.work_details,
    crewNotes: notes.get(job.id) ?? null,
  }));
  return data({ day: formatDay(now, brand.timeZone), quickJobs, cards, opened }, { headers: session.headers });
}

/**
 * The crew "Today" screen (locked crew mockup). Phase 1 shows the date and the jobs this person is on, with quick jobs
 * first, soonest first (Phase 5B); the clock,
 * tasks, photos, voice notes, crew on site and daily log arrive with Phase 8.
 */
export default function FieldToday({ loaderData }: Route.ComponentProps) {
  const { day, quickJobs, cards, opened } = loaderData;
  useOpenedJob(opened);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="m-0 font-heading text-5xl leading-none font-bold text-ink">Today</h1>
        <p className="m-0 text-lg text-ink">{day}</p>
      </div>
      {quickJobs.map((job) => (
        <QuickJobToday key={job.take.jobId} job={job} opened={job.take.jobId === opened} />
      ))}
      {cards.length === 0 && quickJobs.length === 0 ? (
        <p className="m-0 text-lg text-ink-muted">No jobs yet. The office will add you to a job here.</p>
      ) : (
        cards.map((card) => (
          // Job cards in the title bar's navy (Chris, 9 Dec 2026: the cream card read too light), with the accent
          // adjusted for the primary as in the title bar; cut corners unchanged.
          <section
            key={card.id}
            id={jobCardId(card.id)}
            aria-labelledby={`${jobCardId(card.id)}-title`}
            aria-current={card.id === opened ? "true" : undefined}
            className={cn(
              "panel-cut relative border bg-brand text-brand-ink [--color-accent:var(--brand-accent-on-primary,#c9c9c9)]",
              card.id === opened ? "border-accent border-2" : "border-accent/70",
            )}
          >
            <header className="mx-4 flex min-h-14 items-center border-b border-accent/50 pt-3 pb-2">
              <h2 id={`${jobCardId(card.id)}-title`} className="m-0 font-heading text-2xl leading-tight font-normal [overflow-wrap:anywhere]">
                {card.name}
              </h2>
            </header>
            <div className="flex flex-col gap-2 p-4 text-[17px]">
              <p className="m-0">{jobStatusLabel(card.status)}</p>
              {card.lead !== null &&
                (card.lead.phone === null ? (
                  <p className="m-0 opacity-85">Crew lead: {card.lead.name}</p>
                ) : (
                  <a
                    href={`tel:${card.lead.phone.replace(/[^\d+]/g, "")}`}
                    className="inline-flex min-h-12 items-center font-semibold text-brand-ink underline decoration-accent underline-offset-4"
                  >
                    Crew lead: {card.lead.name} · {card.lead.phone}
                  </a>
                ))}
              {card.workDetails !== null && <JobTextBlock label="Work details" text={card.workDetails} />}
              {card.crewNotes !== null && <JobTextBlock label="Crew notes" text={card.crewNotes} />}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
