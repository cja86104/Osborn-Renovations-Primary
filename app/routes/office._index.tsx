import { data, Link } from "react-router";
import { EmptyState, PageHeader } from "~/components/shell/PageHeader";
import { Badge } from "~/components/ui/badge";
import { ORG_ROLES } from "~/lib/auth/roles";
import { requireUser } from "~/lib/auth/session.server";
import { jobStatusLabel } from "~/lib/jobs";
import { unreadCount } from "~/lib/notifications.server";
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
  return data(
    { firstName: session.user.displayName.split(" ")[0] ?? session.user.displayName, jobs: jobs.data, unread, isOrg },
    { headers: session.headers },
  );
}

export default function OfficeHome({ loaderData }: Route.ComponentProps) {
  const { firstName, jobs, unread, isOrg } = loaderData;
  return (
    <>
      <PageHeader
        title={`Hello, ${firstName}`}
        description={unread > 0 ? `You have ${String(unread)} new notification${unread === 1 ? "" : "s"}.` : undefined}
      />
      <section aria-labelledby="jobs-heading" className="flex flex-col gap-4">
        <h2 id="jobs-heading" className="text-2xl">
          {isOrg ? "Recent jobs" : "Your jobs"}
        </h2>
        {jobs.length === 0 ? (
          <EmptyState title="No jobs yet">
            {isOrg ? "Jobs you create will appear here." : "Jobs you're added to will appear here."}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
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
      </section>
    </>
  );
}
