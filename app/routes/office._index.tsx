import { data, Link } from "react-router";
import { JobMapStage } from "~/components/command/map/JobMapStage";
import { Panel } from "~/components/command/Panel";
import { EmptyState, PageHeader } from "~/components/shell/PageHeader";
import { Badge } from "~/components/ui/badge";
import { ORG_ROLES, roleLabel, STAFF_ROLES } from "~/lib/auth/roles";
import { requireUser } from "~/lib/auth/session.server";
import { getMapView } from "~/lib/company.server";
import { JOB_STATUSES, jobStatusLabel } from "~/lib/jobs";
import { listNotifications, unreadCount } from "~/lib/notifications.server";
import { relativeTime } from "~/lib/relative-time";
import { shellThemeFor } from "~/lib/theme/shell-theme";
import type { Route } from "./+types/office._index";

export function meta() {
  return [{ title: "Home" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireUser(request);
  const isCommand = shellThemeFor(session.user.role) === "command";
  // One parallel batch: the Command Center's panel data does not wait for the jobs list.
  const [jobs, unread, stage] = await Promise.all([
    session.supabase.from("jobs").select("id, name, status").order("created_at", { ascending: false }).limit(50),
    unreadCount(session),
    isCommand ? loadStage(session) : Promise.resolve(null),
  ]);
  if (jobs.error !== null) throw jobs.error;
  const isOrg = (ORG_ROLES as readonly string[]).includes(session.user.role);
  return data(
    { firstName: session.user.displayName.split(" ")[0] ?? session.user.displayName, jobs: jobs.data, unread, isOrg, stage },
    { headers: session.headers },
  );
}

/** Statuses that count as active work on the job map. */
const ACTIVE_STATUSES = ["scheduled", "in_progress", "punch_list"];

type Tally = { key: string; label: string; count: number };

/** Counts per key, most first, labelled. */
function tally<K extends string>(values: K[], label: (value: K) => string): Tally[] {
  const counts = new Map<K, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()]
    .map(([key, count]) => ({ key, label: label(key), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** Exact number of jobs in one status (a count query, so no row limit applies). */
async function countJobs(session: Awaited<ReturnType<typeof requireUser>>, statuses: readonly string[]): Promise<number> {
  const { count, error } = await session.supabase.from("jobs").select("id", { count: "exact", head: true }).in("status", statuses);
  if (error !== null) throw error;
  return count ?? 0;
}

/** Everything the Command Center home shows besides the recent jobs list: map stage and side panels. */
async function loadStage(session: Awaited<ReturnType<typeof requireUser>>) {
  const [mapView, activeJobCount, perStatus, team, latest] = await Promise.all([
    getMapView(session.supabase),
    countJobs(session, ACTIVE_STATUSES),
    Promise.all(JOB_STATUSES.map(async (status) => ({ status, count: await countJobs(session, [status]) }))),
    session.supabase.from("profiles").select("role").eq("status", "active").in("role", STAFF_ROLES),
    listNotifications(session, { limit: 3 }),
  ]);
  if (team.error !== null) throw team.error;
  const now = new Date();
  return {
    mapView,
    activeJobCount,
    jobCounts: perStatus
      .filter((s) => s.count > 0)
      .map((s) => ({ key: s.status, label: jobStatusLabel(s.status), count: s.count }))
      .sort((a, b) => b.count - a.count),
    teamCounts: tally(
      team.data.map((m) => m.role),
      roleLabel,
    ),
    latest: latest.map((n) => ({ id: n.id, title: n.title, when: relativeTime(new Date(n.created_at), now) })),
  };
}

function TallyList({ items, empty }: { items: Tally[]; empty: string }) {
  if (items.length === 0) return <p className="m-0 text-[15px] text-ink-muted">{empty}</p>;
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {items.map((item) => (
        <li key={item.key} className="flex items-baseline justify-between gap-3 text-[15px]">
          <span>{item.label}</span>
          <span className="hud tabular text-lg font-semibold text-accent">{item.count}</span>
        </li>
      ))}
    </ul>
  );
}

export default function OfficeHome({ loaderData }: Route.ComponentProps) {
  const { firstName, jobs, unread, isOrg, stage } = loaderData;

  const jobsPanel = (
    <Panel title={isOrg ? "Recent jobs" : "Your jobs"} bodyClassName="p-0">
      {jobs.length === 0 ? (
        <div className="p-4">
          <EmptyState title="No jobs yet">
            {isOrg ? "Jobs you create will appear here." : "Jobs you're added to will appear here."}
          </EmptyState>
        </div>
      ) : (
        <ul className="m-0 list-none divide-y divide-line p-0">
          {jobs.map((job) => (
            <li key={job.id}>
              {isOrg ? (
                <Link to={`/office/jobs/${job.id}`} className="flex min-h-14 items-center justify-between gap-3 px-4 hover:bg-paper">
                  <span className="font-medium">{job.name}</span>
                  <Badge>{jobStatusLabel(job.status)}</Badge>
                </Link>
              ) : (
                <div className="flex min-h-14 items-center justify-between gap-3 px-4">
                  <span className="font-medium">{job.name}</span>
                  <Badge>{jobStatusLabel(job.status)}</Badge>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );

  return (
    <>
      <PageHeader
        title={`Hello, ${firstName}`}
        description={unread > 0 ? `You have ${String(unread)} new notification${unread === 1 ? "" : "s"}.` : undefined}
      />
      {stage === null ? (
        jobsPanel
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="flex min-w-0 flex-col gap-5">
            <Panel title="Job map" bodyClassName="p-0">
              <JobMapStage mapView={stage.mapView} activeJobCount={stage.activeJobCount} />
            </Panel>
            {jobsPanel}
          </div>
          <div className="grid content-start gap-5 sm:grid-cols-2 xl:grid-cols-1">
            <Panel title="Today">
              <div className="grid grid-cols-2 gap-3 text-center">
                <div>
                  <p className="hud tabular m-0 text-3xl font-semibold text-accent">{unread}</p>
                  <p className="m-0 text-xs text-ink-muted">Unread notifications</p>
                </div>
                <div>
                  <p className="hud tabular m-0 text-3xl font-semibold text-ink">{stage.activeJobCount}</p>
                  <p className="m-0 text-xs text-ink-muted">Active jobs</p>
                </div>
              </div>
            </Panel>
            <Panel
              title="Notifications"
              aside={
                <Link to="/office/notifications" className="-my-2 inline-flex min-h-11 items-center px-2 text-ink hover:text-accent">
                  View all
                </Link>
              }
            >
              {stage.latest.length === 0 ? (
                <p className="m-0 text-[15px] text-ink-muted">Nothing yet</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-3 p-0">
                  {stage.latest.map((n) => (
                    <li key={n.id} className="flex flex-col">
                      <span className="text-[15px] leading-snug">{n.title}</span>
                      <span className="text-xs text-ink-muted">{n.when}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title="Jobs">
              <TallyList items={stage.jobCounts} empty="No jobs yet" />
            </Panel>
            <Panel title="Team">
              <TallyList items={stage.teamCounts} empty="No one yet" />
            </Panel>
          </div>
        </div>
      )}
    </>
  );
}
