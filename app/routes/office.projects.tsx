import { useEffect, useState } from "react";
import { data, Form, Link, redirect, useActionData, useNavigation } from "react-router";
import { z } from "zod";
import { JobSiteFields } from "~/components/command/JobSiteForm";
import { JobTextFields } from "~/components/command/JobTextFields";
import { CustomerFields } from "~/components/jobs/CustomerFields";
import { Panel } from "~/components/command/Panel";
import { ChevronIcon, LayersIcon } from "~/components/command/PanelIcons";
import { StatusBadge } from "~/components/command/StatusBadge";
import { SettingField } from "~/components/settings/SettingsParts";
import { FormMessage } from "~/components/shell/AuthFrame";
import { EmptyState } from "~/components/shell/PageHeader";
import { Button } from "~/components/ui/button";
import { fieldClass, Input } from "~/components/ui/input";
import { requireArea } from "~/lib/auth/area-guard.server";
import { formatDate } from "~/lib/clock";
import { getCompanyPublic, getMapView } from "~/lib/company.server";
import { formatJobAddress } from "~/lib/job-site";
import { geocodeAddress } from "~/lib/geocode.server";
import { jobSiteSchema, resolveJobPin } from "~/lib/job-site.server";
import { jobStatusLabel, NEW_JOB_STATUSES } from "~/lib/jobs";
import { createJob, JobActionError, jobCustomerSchema, jobDetailsSchema, upcomingJobs } from "~/lib/jobs.server";
import { getLeadSettings } from "~/lib/leads.server";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/office.projects";

export function meta() {
  return [{ title: "New projects · Command Center" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const [rows, companyView, company, leadSettings] = await Promise.all([
    upcomingJobs(session),
    getMapView(session.supabase),
    getCompanyPublic(session.supabase),
    getLeadSettings(session),
  ]);
  // Dates are written on the server in the company's time zone, so the browser shows the same text.
  const timeZone = company?.timezone ?? "UTC";
  const jobs = rows.map((job) => ({ ...job, createdLabel: formatDate(new Date(job.createdAt), timeZone) }));
  return data({ jobs, companyView, messagesOn: leadSettings.homeowner_messages_enabled }, { headers: session.headers });
}

const newJobSchema = z.object({
  name: z.string().trim().min(1, { error: "Give the job a name." }).max(160, { error: "Use 160 characters or fewer." }),
  status: z.enum(NEW_JOB_STATUSES, { error: "Choose Pre-construction or Scheduled." }),
});

export async function action({ request }: Route.ActionArgs) {
  const session = await requireArea(request, "office");
  const reply = (error: string, status: number) => data({ error }, { status, headers: session.headers });
  const form = Object.fromEntries(await request.formData());
  const job = newJobSchema.safeParse(form);
  if (!job.success) return reply(job.error.issues[0]?.message ?? "Check the form.", 400);
  const customer = jobCustomerSchema.safeParse(form);
  if (!customer.success) return reply(customer.error.issues[0]?.message ?? "Check the customer.", 400);
  const details = jobDetailsSchema.safeParse(form);
  if (!details.success) return reply(details.error.issues[0]?.message ?? "Check the work details.", 400);
  const site = jobSiteSchema.safeParse(form);
  if (!site.success) return reply(site.error.issues[0]?.message ?? "Check the address.", 400);
  // The pin comes from the address unless the person placed it by hand (spec 2026-12-10 §4).
  const pin = await resolveJobPin(site.data, null, (address) => geocodeAddress(address));
  try {
    const { id } = await createJob(session, { ...job.data, customer: customer.data, ...details.data, ...pin.site, site_pin_source: pin.source });
    // A job saved without a pin opens with the reason (the panel reads `?pin=`).
    throw redirect(pin.notice === null ? `/office/jobs/${id}` : `/office/jobs/${id}?pin=${pin.notice}`, { headers: session.headers });
  } catch (error) {
    if (error instanceof JobActionError) return reply(error.message, 409);
    throw error;
  }
}

export default function NewProjects({ loaderData }: Route.ComponentProps) {
  const { jobs, companyView, messagesOn } = loaderData;
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const [creating, setCreating] = useState(result?.error !== undefined);
  // New job opens the form only once React runs in the browser; until then a tap would be lost.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(true);
  }, []);
  const site = { address_line1: null, address_line2: null, city: null, region: null, postal_code: null, site_lat: null, site_lng: null };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line pb-3">
        <h1 className="m-0 font-heading text-3xl font-normal italic lg:text-4xl">New projects</h1>
        <span className="hud text-[11px] text-ink-muted">{jobs.length === 1 ? "1 not started" : `${String(jobs.length)} not started`}</span>
        {!creating && (
          <Button
            type="button"
            className="ml-auto"
            disabled={!ready}
            onClick={() => {
              setCreating(true);
            }}
          >
            New job
          </Button>
        )}
      </div>

      {creating && (
        <Panel title="New job">
          <Form method="post" className="flex flex-col gap-4">
            <SettingField id="new-job-name" label="Job name" htmlFor="name" isSet>
              <Input id="name" name="name" required maxLength={160} autoFocus />
            </SettingField>
            <CustomerFields idPrefix="new-job-customer" />
            <SettingField id="new-job-status" label="Status" htmlFor="status" isSet>
              <select id="status" name="status" defaultValue="pre_construction" className={cn(fieldClass, "h-11 max-w-72")}>
                {NEW_JOB_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {jobStatusLabel(status)}
                  </option>
                ))}
              </select>
            </SettingField>
            <JobTextFields workDetails={null} crewNotes={null} creating />
            <JobSiteFields site={site} companyView={companyView} pinSource={null} />
            {!messagesOn && (
              <p className="m-0 border border-line-strong px-3 py-2 text-[12px] text-accent">
                Homeowner emails are off: the invite is held on the job until they&apos;re on, or until you tap Send invite.
              </p>
            )}
            {result?.error !== undefined && <FormMessage tone="error">{result.error}</FormMessage>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy}>
                {busy ? "Creating…" : "Create job"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setCreating(false);
                }}
              >
                Cancel
              </Button>
            </div>
          </Form>
        </Panel>
      )}

      <Panel title="Not started yet" icon={<LayersIcon />} bodyClassName="p-0">
        {jobs.length === 0 ? (
          <div className="p-4">
            <EmptyState title="No new projects">Jobs you create start here until work begins.</EmptyState>
          </div>
        ) : (
          <ul className="m-0 list-none divide-y divide-line p-0">
            {jobs.map((job) => {
              const address = formatJobAddress(job.site);
              return (
                <li key={job.id}>
                  <Link to={`/office/jobs/${job.id}`} className="flex min-h-16 items-center gap-3 px-4 py-2 text-ink hover:bg-paper-deep">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[17px] font-medium">{job.name}</span>
                      <span className="truncate text-sm text-ink-muted">
                        {address !== null ? `${address} · ` : ""}added {job.createdLabel}
                      </span>
                    </span>
                    <StatusBadge status={job.status} />
                    <ChevronIcon />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
