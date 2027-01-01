import { useEffect, useRef } from "react";
import { data, Form, Link, useSubmit } from "react-router";
import { Panel } from "~/components/command/Panel";
import { StatusBadge } from "~/components/command/StatusBadge";
import { PortalPayments } from "~/components/payments/PortalPayments";
import { ContactOfficePanel } from "~/components/shell/ContactOfficePanel";
import { NotificationsPanel } from "~/components/shell/NotificationsPanel";
import { requireArea } from "~/lib/auth/area-guard.server";
import { getBrand } from "~/lib/brand.server";
import type { MyContract } from "~/lib/contracts";
import { myContracts } from "~/lib/contracts.server";
import { formatDate } from "~/lib/clock";
import { myPayments } from "~/lib/invoices.server";
import { latestNotifications } from "~/lib/notifications.server";
import { pickJob } from "~/lib/portal";
import type { MyProposal } from "~/lib/proposals";
import { myProposals } from "~/lib/proposals.server";
import { jobParam } from "~/lib/search-params";
import { stripeStatus } from "~/lib/stripe/client.server";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/portal._index";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData.job?.name ?? "Your project" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "portal");
  const requested = jobParam(new URL(request.url));
  // RLS limits jobs to the ones this homeowner is a member of.
  const [jobs, brand, latest, proposals, contracts, payments] = await Promise.all([
    // Work details only: crew notes are never read for a homeowner (0033 keeps them out in Postgres too).
    session.supabase.from("jobs").select("id, name, status, created_at, work_details").order("created_at", { ascending: false }),
    getBrand(session.supabase),
    latestNotifications(session, 3),
    myProposals(session),
    myContracts(session),
    myPayments(session),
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
      proposals,
      contracts,
      // This project's payments, and those of a contract they signed without being on its project (a second homeowner).
      payments: payments.filter((p) => p.jobId === job?.id || !jobs.data.some((j) => j.id === p.jobId)),
      online: stripeStatus().state === "on",
    },
    { headers: session.headers },
  );
}

function proposalTag(p: MyProposal): { label: string; needsYou: boolean } {
  if (p.status === "open" && !p.expired) return { label: "Needs you", needsYou: true };
  if (p.expired) return { label: "Expired", needsYou: false };
  const labels = { open: "Open", accepted: "Accepted", declined: "Declined", replaced: "Replaced", withdrawn: "Withdrawn" } as const;
  return { label: labels[p.status], needsYou: false };
}

/** Your proposals (Phase 3B, locked mockup Panels): each with its state; the open one says Needs you. */
function ProposalsPanel({ proposals }: { proposals: MyProposal[] }) {
  return (
    <Panel title="Your proposals">
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {proposals.map((p) => {
          const tag = proposalTag(p);
          return (
            <li key={p.id}>
              <Link to={`/portal/proposals/${p.id}`} className="flex flex-col gap-1 border border-line-strong p-3 text-ink no-underline">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-base font-semibold [overflow-wrap:anywhere]">{p.title}</span>
                  <span className={tag.needsYou ? "hud shrink-0 bg-accent px-1.5 py-0.5 text-[9px] text-accent-ink" : "hud shrink-0 text-[10px] text-ink-muted"}>{tag.label}</span>
                </span>
                <span className="tabular font-hud text-xs text-ink-muted">
                  Version {p.versionNumber} · Expires{" "}
                  {new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(`${p.expiresOn}T12:00:00Z`))}
                </span>
                {tag.needsYou && <span className="text-[13px] text-accent">Review and choose →</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function contractTag(c: MyContract): { label: string; tone: "act" | "done" | "quiet" } {
  if (c.status === "sent" && c.requestStatus === "pending") return { label: "Sign now", tone: "act" };
  if (c.status === "cancelled") return { label: "Cancelled", tone: "quiet" };
  if (c.status === "executed") return { label: "Signed", tone: "done" };
  return { label: "You signed", tone: "quiet" };
}

/** Your contracts (Phase 4, locked mockup SignStates): each with its state; one waiting for them says Sign now. */
function ContractsPanel({ contracts, timeZone }: { contracts: MyContract[]; timeZone: string }) {
  return (
    <Panel title="Your contracts" headingId="your-contracts">
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {contracts.map((c) => {
          const tag = contractTag(c);
          return (
            <li key={c.contractId}>
              <Link to={`/portal/contracts/${c.contractId}`} className="flex min-h-11 items-center justify-between gap-3 border border-line-strong p-3 text-ink no-underline">
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-base font-semibold [overflow-wrap:anywhere]">{c.title}</span>
                  <span className="tabular font-hud text-xs text-ink-muted">
                    {c.status === "executed" ? "Signed by everyone" : `Revision ${String(c.revision)} · sent ${formatDate(new Date(c.sentAt), timeZone)}`}
                  </span>
                </span>
                <span
                  className={cn(
                    "hud shrink-0 px-1.5 py-0.5 text-[10px]",
                    tag.tone === "act" ? "bg-accent text-accent-ink" : tag.tone === "done" ? "bg-success text-paper" : "border border-line text-ink-muted",
                  )}
                >
                  {tag.label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function ProjectSwitcher({ projects, current }: { projects: { id: string; name: string }[]; current: string }) {
  const submit = useSubmit();
  const picker = useRef<HTMLSelectElement>(null);
  // A project chosen before the page runs in the browser raises no change event here, so it is opened once it does
  // (26 Dec 2026: the list said one project and the page showed another).
  useEffect(() => {
    if (picker.current !== null && picker.current.value !== current) void submit(picker.current.form);
  }, [current, submit]);
  return (
    <Form method="get" className="flex flex-col gap-1.5">
      <label htmlFor="job" className="hud text-[11px] text-ink-muted">
        Your projects
      </label>
      <select
        ref={picker}
        id="job"
        name="job"
        // The browser must not put back an earlier choice on a reload: it would be opened as if just chosen.
        autoComplete="off"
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
  const { brand, job, projects, latest, proposals, contracts, payments, online } = loaderData;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-3">
          <h1 className="m-0 font-heading text-4xl leading-tight font-semibold text-ink lg:text-6xl">{job === null ? "Welcome" : job.name}</h1>
          {job === null ? (
            proposals.length === 0 && contracts.length === 0 && <p className="m-0 text-lg text-ink-muted">The office will add your project here.</p>
          ) : (
            <StatusBadge status={job.status} className="self-start" />
          )}
        </div>
        {job !== null && projects.length > 1 && <ProjectSwitcher key={job.id} projects={projects} current={job.id} />}
      </div>
      {payments.map((p) => (
        <PortalPayments key={p.contractId} contract={p} online={online} named={p.jobId !== job?.id} />
      ))}
      {contracts.length > 0 && <ContractsPanel contracts={contracts} timeZone={brand.timeZone} />}
      {job === null && proposals.length > 0 && <ProposalsPanel proposals={proposals} />}
      {job !== null && job.workDetails !== null && (
        <Panel title="Work details">
          <p className="m-0 text-[17px] whitespace-pre-line text-ink [overflow-wrap:anywhere]">{job.workDetails}</p>
        </Panel>
      )}
      {job !== null && proposals.length > 0 && <ProposalsPanel proposals={proposals} />}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <NotificationsPanel items={latest} viewAllTo="/portal/notifications" here={{ pathname: "/portal", jobId: job?.id ?? null }} />
        <ContactOfficePanel brand={brand} messagesTo={job === null ? null : `/portal/messages?job=${job.id}`} />
      </div>
    </div>
  );
}
