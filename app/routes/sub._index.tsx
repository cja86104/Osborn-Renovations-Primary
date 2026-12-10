import { data } from "react-router";
import { Panel } from "~/components/command/Panel";
import { PinIcon } from "~/components/command/PanelIcons";
import { StatusBadge } from "~/components/command/StatusBadge";
import { ContactOfficePanel } from "~/components/shell/ContactOfficePanel";
import { NotificationsPanel } from "~/components/shell/NotificationsPanel";
import { requireArea } from "~/lib/auth/area-guard.server";
import { getBrand } from "~/lib/brand.server";
import { jobCardId, useOpenedJob } from "~/components/shell/useOpenedJob";
import { latestNotifications } from "~/lib/notifications.server";
import { jobParam } from "~/lib/search-params";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/sub._index";

export function meta() {
  return [{ title: "Your jobs" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "sub");
  // RLS limits jobs to the ones this person's company is on.
  const [jobs, brand, latest] = await Promise.all([
    session.supabase.from("jobs").select("id, name, status").order("created_at", { ascending: false }),
    getBrand(session.supabase),
    latestNotifications(session, 3),
  ]);
  if (jobs.error !== null) throw jobs.error;
  if (brand === null) throw data("The company isn't set up yet.", { status: 503, headers: session.headers });
  // ?job=<id> from a "You were added to …" notification: that job's card is brought into view and marked.
  const opened = jobParam(new URL(request.url));
  return data({ brand, jobs: jobs.data, latest, opened }, { headers: session.headers });
}

/**
 * The trade partner home (locked mockup). Phase 1 shows the jobs their company is on; "Your next visit",
 * "Your scope" and "Your paperwork" arrive with Phases 7, 10 and 11.
 */
export default function TradePartnerHome({ loaderData }: Route.ComponentProps) {
  const { brand, jobs, latest, opened } = loaderData;
  useOpenedJob(opened);
  return (
    <div className="flex flex-col gap-6">
      <h1 className="m-0 font-heading text-4xl leading-tight font-bold text-ink lg:text-6xl">Your jobs</h1>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="flex min-w-0 flex-col gap-5">
          {jobs.length === 0 ? (
            <p className="m-0 text-lg text-ink-muted">No jobs yet. The office will add you to a job here.</p>
          ) : (
            jobs.map((job) => (
              <Panel
                key={job.id}
                id={jobCardId(job.id)}
                title={job.name}
                icon={<PinIcon />}
                aside={<StatusBadge status={job.status} />}
                current={job.id === opened}
                className={cn(job.id === opened && "border-accent bg-accent/10")}
              >
                {/* The visit, scope and site notes for this job arrive with Phase 7 scheduling. */}
                <p className="m-0 text-[15px] text-ink-muted">Your company is on this job.</p>
              </Panel>
            ))
          )}
          <NotificationsPanel items={latest} viewAllTo="/sub/notifications" />
        </div>
        <ContactOfficePanel brand={brand} />
      </div>
    </div>
  );
}
