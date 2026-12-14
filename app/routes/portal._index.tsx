import { data, Form, useSubmit } from "react-router";
import { Panel } from "~/components/command/Panel";
import { StatusBadge } from "~/components/command/StatusBadge";
import { ContactOfficePanel } from "~/components/shell/ContactOfficePanel";
import { NotificationsPanel } from "~/components/shell/NotificationsPanel";
import { requireArea } from "~/lib/auth/area-guard.server";
import { getBrand } from "~/lib/brand.server";
import { latestNotifications } from "~/lib/notifications.server";
import { pickJob } from "~/lib/portal";
import { jobParam } from "~/lib/search-params";
import type { Route } from "./+types/portal._index";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData.job?.name ?? "Your project" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "portal");
  const requested = jobParam(new URL(request.url));
  // RLS limits jobs to the ones this homeowner is a member of.
  const [jobs, brand, latest] = await Promise.all([
    // Work details only: crew notes are never read for a homeowner (0033 keeps them out in Postgres too).
    session.supabase.from("jobs").select("id, name, status, created_at, work_details").order("created_at", { ascending: false }),
    getBrand(session.supabase),
    latestNotifications(session, 3),
  ]);
  if (jobs.error !== null) throw jobs.error;
  if (brand === null) throw data("The company isn't set up yet.", { status: 503, headers: session.headers });
  const job = pickJob(jobs.data, requested);
  return data(
    {
      brand,
      job: job === null ? null : { id: job.id, name: job.name, status: job.status, workDetails: job.work_details },
      projects: jobs.data.map((j) => ({ id: j.id, name: j.name })),
      latest,
    },
    { headers: session.headers },
  );
}

function ProjectSwitcher({ projects, current }: { projects: { id: string; name: string }[]; current: string }) {
  const submit = useSubmit();
  return (
    <Form method="get" className="flex flex-col gap-1.5">
      <label htmlFor="job" className="hud text-[11px] text-ink-muted">
        Your projects
      </label>
      <select
        id="job"
        name="job"
        defaultValue={current}
        onChange={(event) => {
          void submit(event.currentTarget.form);
        }}
        className="min-h-12 rounded-sm border border-line-strong bg-(--cc-deep) px-3 text-[17px] text-ink"
      >
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit" className="mt-1 min-h-11 border border-line-strong px-3 text-ink">
          Open project
        </button>
      </noscript>
    </Form>
  );
}

export default function HomeownerHome({ loaderData }: Route.ComponentProps) {
  const { brand, job, projects, latest } = loaderData;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-3">
          <h1 className="m-0 font-heading text-4xl leading-tight font-semibold text-ink lg:text-6xl">{job === null ? "Welcome" : job.name}</h1>
          {job === null ? (
            <p className="m-0 text-lg text-ink-muted">The office will add your project here.</p>
          ) : (
            <StatusBadge status={job.status} className="self-start" />
          )}
        </div>
        {job !== null && projects.length > 1 && <ProjectSwitcher key={job.id} projects={projects} current={job.id} />}
      </div>
      {job !== null && job.workDetails !== null && (
        <Panel title="Work details">
          <p className="m-0 text-[17px] whitespace-pre-line text-ink [overflow-wrap:anywhere]">{job.workDetails}</p>
        </Panel>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <NotificationsPanel items={latest} viewAllTo="/portal/notifications" here={{ pathname: "/portal", jobId: job?.id ?? null }} />
        <ContactOfficePanel brand={brand} />
      </div>
    </div>
  );
}
