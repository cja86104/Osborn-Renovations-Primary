import { data } from "react-router";
import { JobMapStage } from "~/components/command/map/JobMapStage";
import { Panel } from "~/components/command/Panel";
import { HouseIcon, LayersIcon, PinIcon } from "~/components/command/PanelIcons";
import { StatusBadge, StatusDot } from "~/components/command/StatusBadge";
import { NotificationsPanel } from "~/components/shell/NotificationsPanel";
import { EmptyState } from "~/components/shell/PageHeader";
import { requireArea } from "~/lib/auth/area-guard.server";
import type { RequiredSession } from "~/lib/auth/session.server";
import { getMapView } from "~/lib/company.server";
import { JOB_STATUSES, jobStatusLabel } from "~/lib/jobs";
import { latestNotifications } from "~/lib/notifications.server";
import type { Route } from "./+types/office._index";

export function meta() {
  return [{ title: "Command Center" }];
}

/** Statuses that count as active work on the job map. */
const ACTIVE_STATUSES = ["scheduled", "in_progress", "punch_list"];

/** How many jobs and notifications the home panels list (the mockup shows three of each). */
const RECENT_JOBS = 5;
const LATEST_NOTIFICATIONS = 3;

/** Exact job counts per status the user can see, in one request (0015 job_status_counts; no row limit applies). */
async function jobStatusCounts(session: RequiredSession): Promise<Map<string, number>> {
  const { data: rows, error } = await session.supabase.rpc("job_status_counts");
  if (error !== null) throw error;
  return new Map(rows.map((row) => [row.status, row.count]));
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const [jobs, mapView, counts, latest] = await Promise.all([
    session.supabase.from("jobs").select("id, name, status").order("created_at", { ascending: false }).limit(RECENT_JOBS),
    getMapView(session.supabase),
    jobStatusCounts(session),
    latestNotifications(session, LATEST_NOTIFICATIONS),
  ]);
  if (jobs.error !== null) throw jobs.error;
  return data(
    {
      jobs: jobs.data,
      mapView,
      activeJobCount: ACTIVE_STATUSES.reduce((sum, status) => sum + (counts.get(status) ?? 0), 0),
      statusCounts: JOB_STATUSES.map((status) => ({ status, label: jobStatusLabel(status), count: counts.get(status) ?? 0 })).filter(
        (s) => s.count > 0,
      ),
      latest,
    },
    { headers: session.headers },
  );
}

export default function CommandCenterHome({ loaderData }: Route.ComponentProps) {
  const { jobs, mapView, activeJobCount, statusCounts, latest } = loaderData;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      {/* The title bar shows "Command Center"; this gives the page its heading for screen readers. */}
      <h1 className="sr-only">Command Center</h1>
      {/* Phone order follows the mockup: notifications, map, recent jobs, job status. */}
      <div id="job-map" className="panel-cut order-2 min-w-0 scroll-mt-40 border border-line-strong bg-surface/60 lg:order-1">
        <JobMapStage mapView={mapView} activeJobCount={activeJobCount} />
      </div>

      <NotificationsPanel items={latest} viewAllTo="/office/notifications" className="order-1 lg:order-2" />

      <div className="order-3 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5 lg:col-span-2 lg:grid-cols-2">
        <Panel title="Recent Jobs" icon={<LayersIcon />} bodyClassName="p-0">
          {jobs.length === 0 ? (
            <div className="p-4">
              <EmptyState title="No jobs yet">Jobs you create will appear here.</EmptyState>
            </div>
          ) : (
            <ul className="m-0 list-none divide-y divide-line p-0">
              {jobs.map((job) => (
                <li key={job.id}>
                  {/* Plain rows until Phase 7 builds the job page; the chevron and the town arrive with it. */}
                  <div className="flex min-h-16 items-center gap-3 px-4">
                    <PinIcon />
                    <span className="min-w-0 flex-1 truncate text-[17px] font-medium">{job.name}</span>
                    <StatusBadge status={job.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Job Status" icon={<HouseIcon />}>
          {statusCounts.length === 0 ? (
            <p className="m-0 text-[15px] text-ink-muted">No jobs yet</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {statusCounts.map((s) => (
                <li key={s.status} className="flex items-center gap-3 text-[17px]">
                  <StatusDot status={s.status} />
                  <span className="flex-1">{s.label}</span>
                  <span className="hud tabular text-lg font-semibold">{s.count}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
