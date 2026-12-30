import { data, Link, redirect, useActionData, useNavigation } from "react-router";
import { QuickJobForm, type QuickJobField } from "~/components/jobs/QuickJobForm";
import { requireArea } from "~/lib/auth/area-guard.server";
import { todayIn } from "~/lib/clock";
import { getCompanyPublic } from "~/lib/company.server";
import { geocodeAddress } from "~/lib/geocode.server";
import { jobSiteSchema, resolveJobPin } from "~/lib/job-site.server";
import { JobActionError, jobCustomerSchema, jobDetailsSchema } from "~/lib/jobs.server";
import { createQuickJob, crewToSend, quickJobSchema, whenInstant, whenSchema } from "~/lib/quick-jobs.server";
import type { Route } from "./+types/office.projects.quick";

export function meta() {
  return [{ title: "New quick job · Command Center" }];
}

/** New quick job (Phase 5B spec §5): owner and office. */
export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const [crew, company] = await Promise.all([crewToSend(session), getCompanyPublic(session.supabase)]);
  return data({ crew, today: todayIn(new Date(), company?.timezone ?? "UTC") }, { headers: session.headers });
}

const FIELDS: Partial<Record<PropertyKey, QuickJobField>> = { name: "name", going: "going", total: "total" };

export async function action({ request }: Route.ActionArgs) {
  const session = await requireArea(request, "office");
  const refuse = (message: string, field: QuickJobField | null, status = 400) => data({ message, field }, { status, headers: session.headers });
  const posted = await request.formData();
  const form = Object.fromEntries(posted);
  const job = quickJobSchema.safeParse({ ...form, going: posted.getAll("going") });
  if (!job.success) {
    const issue = job.error.issues[0];
    return refuse(issue?.message ?? "Check the form.", FIELDS[issue?.path[0] ?? ""] ?? null);
  }
  const details = jobDetailsSchema.safeParse({ workDetails: form.workDetails, crewNotes: "" });
  if (!details.success) return refuse(details.error.issues[0]?.message ?? "Check the details.", "workDetails");
  const customer = jobCustomerSchema.safeParse(form);
  if (!customer.success) return refuse(customer.error.issues[0]?.message ?? "Check the customer.", "customer");
  const site = jobSiteSchema.safeParse(form);
  if (!site.success) return refuse(site.error.issues[0]?.message ?? "Check the address.", "address");
  if (site.data.address_line1 === null) return refuse("Add the street address, so whoever goes can find it.", "address");
  const when = whenSchema.safeParse(form);
  if (!when.success) return refuse(when.error.issues[0]?.message ?? "Pick a day and time.", "when");
  const [company, pin] = await Promise.all([getCompanyPublic(session.supabase), resolveJobPin(site.data, null, (address) => geocodeAddress(address))]);
  try {
    const { id } = await createQuickJob(session, {
      name: job.data.name,
      scheduledAt: whenInstant(when.data, company?.timezone ?? "UTC"),
      going: job.data.going,
      totalCents: job.data.total ?? null,
      workDetails: details.data.workDetails,
      customer: customer.data,
      site: { ...pin.site, site_pin_source: pin.source },
    });
    // A job saved without a pin opens with the reason, as New job's does.
    throw redirect(pin.notice === null ? `/office/jobs/${id}` : `/office/jobs/${id}?pin=${pin.notice}`, { headers: session.headers });
  } catch (error) {
    if (error instanceof JobActionError) return refuse(error.message, null, 409);
    throw error;
  }
}

/**
 * With no signal the form says so and stays. The error status keeps the router from reloading the page behind it, which
 * would fail too and take everything typed with it. The job may have been made and only the answer lost.
 */
export async function clientAction({ serverAction }: Route.ClientActionArgs) {
  try {
    return await serverAction();
  } catch (error) {
    // On to the new job, or to sign in.
    if (error instanceof Response) throw error;
    return data({ message: "No answer came back. Check your signal, and look for the job on the job map before you try again, so it isn’t made twice.", field: null }, { status: 503 });
  }
}

export default function NewQuickJob({ loaderData }: Route.ComponentProps) {
  const refusal = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4.5">
      <div className="flex flex-col gap-1.5">
        <Link to="/office/projects" className="inline-flex min-h-11 items-center self-start text-[15px] text-accent no-underline hover:underline">
          ← New projects
        </Link>
        <h1 className="m-0 font-heading text-[34px] leading-tight font-medium italic">New quick job</h1>
        <p className="m-0 text-[15px] leading-normal text-ink-muted">A small call, paid by card before you leave. No estimate or contract.</p>
      </div>
      <QuickJobForm {...loaderData} busy={busy} error={refusal ?? null} />
    </div>
  );
}
