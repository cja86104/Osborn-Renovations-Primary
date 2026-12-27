import { data, Link, Outlet, useMatch } from "react-router";
import { JobMapStage } from "~/components/command/map/JobMapStage";
import { Panel } from "~/components/command/Panel";
import { ChevronIcon, HouseIcon, LayersIcon, PinIcon } from "~/components/command/PanelIcons";
import { StatusBadge, StatusDot } from "~/components/command/StatusBadge";
import { LeadsHomePanels } from "~/components/leads/LeadsHomePanels";
import { NotificationsPanel } from "~/components/shell/NotificationsPanel";
import { EmptyState } from "~/components/shell/PageHeader";
import { requireArea } from "~/lib/auth/area-guard.server";
import type { RequiredSession } from "~/lib/auth/session.server";
import { getMapView } from "~/lib/company.server";
import { JOB_STATUSES, jobStatusLabel } from "~/lib/jobs";
import type { MapJob } from "~/lib/job-site";
import { jobOnMap } from "~/lib/map/job-filter";
import { leadsHome } from "~/lib/leads.server";
import { latestNotifications } from "~/lib/notifications.server";
import type { Route } from "./+types/office._home";

export function meta() {
  return [{ title: "Command Center" }];
}

/** How many jobs and notifications the home panels list (the mockup shows three of each). */
const RECENT_JOBS = 5;
const LATEST_NOTIFICATIONS = 3;

/** Jobs with a map pin, except Complete ones (spec 2026-12-09 §5.1); RLS limits them to what the person can see. */
async function mapJobs(session: RequiredSession): Promise<MapJob[]> {
  // The pin lives on the job's property (0024); the inner join leaves out jobs without a property.
  const { data: rows, error } = await session.supabase
    .from("jobs")
    .select("id, name, status, property:properties!inner(site_lat, site_lng)")
    .not("property.site_lat", "is", null)
    .neq("status", "complete")
    .order("created_at", { ascending: false });
  if (error !== null) throw error;
  return rows.flatMap((row) => {
    const { site_lat: lat, site_lng: lng } = row.property;
    // properties_site_complete (0024) keeps both coordinates set or both empty.
    if (lat === null || lng === null || !jobOnMap(row.status)) return [];
    return [{ id: row.id, name: row.name, status: row.status, lat, lng }];
  });
}

/** Exact job counts per status the user can see, in one request (0015 job_status_counts; no row limit applies). */
async function jobStatusCounts(session: RequiredSession): Promise<Map<string, number>> {
  const { data: rows, error } = await session.supabase.rpc("job_status_counts");
  if (error !== null) throw error;
  return new Map(rows.map((row) => [row.status, row.count]));
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const now = new Date();
  // Everything at once: the lead panels read the company's timezone alongside their own lookups (deep review).
  const [jobs, mapView, pinned, counts, latest, leads] = await Promise.all([
    session.supabase.from("jobs").select("id, name, status").order("created_at", { ascending: false }).limit(RECENT_JOBS),
    getMapView(session.supabase),
    mapJobs(session),
    jobStatusCounts(session),
    latestNotifications(session, LATEST_NOTIFICATIONS),
    leadsHome(session, now),
  ]);
  if (jobs.error !== null) throw jobs.error;
  return data(
    {
      jobs: jobs.data,
      mapView,
      mapJobs: pinned,
      statusCounts: JOB_STATUSES.map((status) => ({ status, label: jobStatusLabel(status), count: counts.get(status) ?? 0 })).filter(
        (s) => s.count > 0,
      ),
      latest,
      leads,
      nowIso: now.toISOString(),
    },
    { headers: session.headers },
  );
}

/**
 * The Command Center home. It is a layout: the job panel (/office/jobs/:jobId) opens over it as a child route, so
 * the map and panels stay loaded underneath and refresh after the panel saves (spec 2026-12-09 §5.2).
 */
export default function CommandCenterHome({ loaderData }: Route.ComponentProps) {
  const { jobs, mapView, mapJobs: pinned, statusCounts, latest, leads, nowIso } = loaderData;
  // While a job is open the home is covered; inert keeps keyboard and screen readers inside the panel.
  const jobOpen = useMatch("/office/jobs/:jobId") !== null;
  return (
    <>
      <div inert={jobOpen} className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        {/* The title bar shows "Command Center"; this gives the page its heading for screen readers. */}
        <h1 className="sr-only">Command Center</h1>
        {/* Phones: next steps today, lead counts and New lead come last, after the job panels (Chris, 13 Dec 2026). */}
        <LeadsHomePanels
          nextSteps={leads.nextSteps}
          visitsToday={leads.visitsToday}
          counts={leads.counts}
          overdue={leads.overdue}
          timeZone={leads.timeZone}
          nowIso={nowIso}
        />
        {/* Phone order: notifications, map, recent jobs, job status, then the lead panels. */}
        <div id="job-map" className="panel-cut order-2 min-w-0 scroll-mt-40 border border-line-strong bg-surface/60 lg:order-1">
          <JobMapStage mapView={mapView} jobs={pinned} covered={jobOpen} />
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
                    {/* Opens the job panel (spec 2026-12-09 §5.2); the town under the name arrives in Phase 7. */}
                    <Link
                      to={`/office/jobs/${job.id}`}
                      preventScrollReset
                      className="flex min-h-16 items-center gap-3 px-4 text-ink hover:bg-paper-deep"
                    >
                      <PinIcon />
                      <span className="min-w-0 flex-1 truncate text-[17px] font-medium">{job.name}</span>
                      <StatusBadge status={job.status} />
                      <ChevronIcon />
                    </Link>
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
      <Outlet />
    </>
  );
}
