import { data, Link } from "react-router";
import { JobMapStage } from "~/components/command/map/JobMapStage";
import { Panel } from "~/components/command/Panel";
import { EmptyState, PageHeader } from "~/components/shell/PageHeader";
import { Badge } from "~/components/ui/badge";
import { ORG_ROLES } from "~/lib/auth/roles";
import { requireUser } from "~/lib/auth/session.server";
import { getMapView } from "~/lib/company.server";
import { jobStatusLabel } from "~/lib/jobs";
import { unreadCount } from "~/lib/notifications.server";
import { shellThemeFor } from "~/lib/theme/shell-theme";
import type { Route } from "./+types/office._index";

export function meta() {
  return [{ title: "Home" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireUser(request);
  const [jobs, unread] = await Promise.all([
    session.supabase.from("jobs").select("id, name, status").order("created_at", { ascending: false }).limit(50),
    unreadCount(session),
  ]);
  if (jobs.error !== null) throw jobs.error;
  const isOrg = (ORG_ROLES as readonly string[]).includes(session.user.role);
  const stage = shellThemeFor(session.user.role) === "command" ? await loadStage(session) : null;
  return data(
    { firstName: session.user.displayName.split(" ")[0] ?? session.user.displayName, jobs: jobs.data, unread, isOrg, stage },
    { headers: session.headers },
  );
}

/** Statuses that count as active work on the job map. */
const ACTIVE_STATUSES = ["scheduled", "in_progress", "punch_list"];

async function loadStage(session: Awaited<ReturnType<typeof requireUser>>) {
  const [mapView, active] = await Promise.all([
    getMapView(session.supabase),
    session.supabase.from("jobs").select("id", { count: "exact", head: true }).in("status", ACTIVE_STATUSES),
  ]);
  if (active.error !== null) throw active.error;
  return { mapView, activeJobCount: active.count ?? 0 };
}

export default function OfficeHome({ loaderData }: Route.ComponentProps) {
  const { firstName, jobs, unread, isOrg, stage } = loaderData;
  return (
    <>
      <PageHeader
        title={`Hello, ${firstName}`}
        description={unread > 0 ? `You have ${String(unread)} new notification${unread === 1 ? "" : "s"}.` : undefined}
      />
      {stage !== null && (
        <Panel title="Job map" className="mb-5" bodyClassName="p-0">
          <JobMapStage mapView={stage.mapView} activeJobCount={stage.activeJobCount} />
        </Panel>
      )}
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
    </>
  );
}
