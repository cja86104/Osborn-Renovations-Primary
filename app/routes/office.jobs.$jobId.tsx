import { useEffect, useId, useState } from "react";
import { data, Form, isRouteErrorResponse, Link, redirect, useActionData, useNavigation, useRouteError } from "react-router";
import { z } from "zod";
import { JobPanelFrame } from "~/components/command/JobPanelFrame";
import { JobSiteFields } from "~/components/command/JobSiteForm";
import { JobTextFields, JobTextValues } from "~/components/command/JobTextFields";
import { Panel } from "~/components/command/Panel";
import { StatusBadge } from "~/components/command/StatusBadge";
import { ContractCard } from "~/components/contract/ContractCard";
import { JobMessagesCard } from "~/components/jobs/JobMessagesCard";
import { lineData } from "~/components/messages/InboxLine";
import { QuickJobCard } from "~/components/jobs/QuickJobCard";
import { PaymentsCard } from "~/components/payments/PaymentsCard";
import { JobEstimateCard } from "~/components/estimate/EstimateCard";
import { SettingField, SettingValue } from "~/components/settings/SettingsParts";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "~/components/ui/dialog";
import { fieldClass, Input } from "~/components/ui/input";
import { TapButton } from "~/components/ui/tap-button";
import { requireArea } from "~/lib/auth/area-guard.server";
import { roleLabel } from "~/lib/auth/roles";
import type { RequiredSession } from "~/lib/auth/session.server";
import { formatDate } from "~/lib/clock";
import { getCompanyPublic, getMapView } from "~/lib/company.server";
import {
  cancelContract,
  contractCardForJob,
  ContractError,
  resendContractCopy,
  resendSigningEmail,
  sendContractEmails,
  withdrawContract,
} from "~/lib/contracts.server";
import { getServerEnv } from "~/lib/env.server";
import { estimateSummaryForJob } from "~/lib/estimates.server";
import {
  billPayment,
  emailInvoice,
  invoiceAddress,
  InvoiceError,
  paymentsCardForJob,
  recordPayment,
  recordPaymentSchema,
  refundPayment,
  refundSchema,
  sendInvoice,
  takeBackPayment,
  voidInvoice,
  type BillOutcome,
  type RefundOutcome,
} from "~/lib/invoices.server";
import { billingLine, isOpen } from "~/lib/payments";
import { acceptedProposalForLead } from "~/lib/proposals.server";
import { formatJobAddress } from "~/lib/job-site";
import { geocodeAddress } from "~/lib/geocode.server";
import { jobSiteSchema, PIN_NOTICES, pinNoticeSchema, resolveJobPin } from "~/lib/job-site.server";
import { JOB_GONE, JOB_STATUSES, jobStatusLabel } from "~/lib/jobs";
import {
  addMember,
  deleteJob,
  getJobDetail,
  getJobPin,
  JobActionError,
  jobCustomerSchema,
  jobDetailsSchema,
  sendJobInvite,
  setJobCustomer,
  memberCandidates,
  removeMember,
  updateJob,
} from "~/lib/jobs.server";
import { instantToLocalInput } from "~/lib/leads";
import { conversationPath, jobRowOrder, onJobWords, type Viewer } from "~/lib/messages";
import { jobConversations } from "~/lib/messages.server";
import { quickCardTexts } from "~/lib/quick-jobs";
import { callOffQuickJob, moveQuickJob, payLink, quickJobCard, setQuickTotal, TOTAL_REFUSALS, totalText, whenInstant, whenSchema } from "~/lib/quick-jobs.server";
import { cn } from "~/lib/utils";
import { JobCustomerCard } from "~/components/jobs/JobCustomerCard";
import type { Route } from "./+types/office.jobs.$jobId";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData === undefined ? "Job · Command Center" : `${loaderData.job.name} · Command Center` }];
}

const jobIdParam = z.uuid();

/** What the contract pages say when they come back here. */
const CONTRACT_NOTICES = {
  sent: "Contract sent.",
  signed: "You countersigned the contract.",
  moved: "This contract changed while you had it open, so nothing was signed.",
} as const;
const contractNoticeSchema = z.enum(["sent", "signed", "moved"]);

function notFound(): never {
  throw data(null, { status: 404 });
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const jobId = jobIdParam.safeParse(params.jobId);
  if (!jobId.success) notFound();
  // Everything at once, so the panel waits for its longest chain of reads, not for all of them in turn (26 Dec 2026).
  const [job, candidates, companyView, company, { estimate, accepted, savedByName }, contract, payments, quickRow, conversations] = await Promise.all([
    getJobDetail(session, jobId.data),
    memberCandidates(session, jobId.data),
    getMapView(session.supabase),
    getCompanyPublic(session.supabase),
    estimateForPanel(session, jobId.data),
    // Contracts are for jobs won from a lead (Phase 4 spec §7): null for any other.
    contractCardForJob(session, jobId.data),
    paymentsCardForJob(session, jobId.data),
    // A quick job's card, in place of Contract and Payments (Phase 5B): null for any other job.
    quickJobCard(session, jobId.data),
    jobConversations(session, jobId.data),
  ]);
  if (job === null) notFound();
  // Written on the server in the company's time zone, so the browser shows the same text.
  const timeZone = company?.timezone ?? "UTC";
  const createdLabel = formatDate(new Date(job.createdAt), timeZone);
  const latest = estimate?.latest ?? null;
  const signLinks = Object.fromEntries(
    (contract?.contract?.signers ?? []).flatMap((s) => (s.linkKey === null ? [] : [[s.requestId, `${getServerEnv().PUBLIC_ORIGIN}/sign/${s.linkKey}`]])),
  );
  const invoiceLinks = Object.fromEntries(
    (payments?.rows ?? []).flatMap((r) => (isOpen(r.invoice) ? [[r.invoice.id, invoiceAddress(r.invoice.id)]] : [])),
  );
  const quick =
    quickRow === null
      ? null
      : {
          card: quickRow.card,
          texts: quickCardTexts(quickRow.card, timeZone, quickRow.paidAt),
          local: { day: instantToLocalInput(quickRow.card.scheduledAt, timeZone).slice(0, 10), time: instantToLocalInput(quickRow.card.scheduledAt, timeZone).slice(11, 16) },
          link: quickRow.card.total === null ? null : payLink(quickRow.card.total.key),
        };
  const viewer: Viewer = { id: session.user.id, role: session.user.role };
  const now = new Date();
  const messages = {
    waiting: conversations.filter((c) => c.needsAnswer).length,
    lines: conversations.sort(jobRowOrder).map((c) => lineData(c, { to: conversationPath("office", c), ...onJobWords(c, viewer), now, timeZone })),
  };
  const contractNotice = contractNoticeSchema.safeParse(new URL(request.url).searchParams.get("contract"));
  const estimateSaved = latest === null ? null : savedText(latest.savedAt, savedByName, timeZone);
  // New projects sends `?pin=<reason>` when the new job was saved without a pin (spec 2026-12-10 §4).
  const pin = pinNoticeSchema.safeParse(new URL(request.url).searchParams.get("pin"));
  const pinNotice = pin.success ? PIN_NOTICES[pin.data] : null;
  return data(
    {
      job,
      candidates,
      companyView,
      createdLabel,
      pinNotice,
      estimate,
      estimateSaved,
      accepted,
      timeZone,
      contract,
      signLinks,
      payments,
      invoiceLinks,
      quick,
      messages,
      contractNotice: contractNotice.success ? CONTRACT_NOTICES[contractNotice.data] : null,
      isOwner: session.user.role === "owner",
    },
    { headers: session.headers },
  );
}

/** "Dec 16, 2026 · John Osborn" for the estimate card; the date alone when the saver's login is gone. */
function savedText(savedAt: string, savedByName: string | null, timeZone: string): string {
  const date = formatDate(new Date(savedAt), timeZone);
  return savedByName === null ? date : `${date} · ${savedByName}`;
}

/**
 * The Estimate card's reads: the job's estimate, then together who saved its latest version and the proposal the job
 * was won with (Phase 3B), which the card shows instead of the latest version.
 */
async function estimateForPanel(session: RequiredSession, jobId: string) {
  const estimate = await estimateSummaryForJob(session, jobId);
  if (estimate === null) return { estimate, accepted: null, savedByName: null };
  const [accepted, savedByName] = await Promise.all([
    acceptedProposalForLead(session, estimate.leadId),
    displayNameOf(session, estimate.latest?.savedBy ?? null),
  ]);
  return { estimate, accepted, savedByName };
}

async function displayNameOf(session: RequiredSession, userId: string | null): Promise<string | null> {
  if (userId === null) return null;
  const { data: person, error } = await session.supabase.from("profiles").select("display_name").eq("id", userId).maybeSingle();
  if (error !== null) throw error;
  return person?.display_name ?? null;
}

const nameSchema = z.string().trim().min(1, { error: "Give the job a name." }).max(160, { error: "Use 160 characters or fewer." });
const statusSchema = z.enum(JOB_STATUSES, { error: "Choose a status." });

const intentSchema = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("update"), name: nameSchema, status: statusSchema }),
  z.object({ intent: z.literal("add-member"), userId: z.uuid({ error: "Choose a person." }) }),
  z.object({ intent: z.literal("remove-member"), userId: z.uuid() }),
  z.object({ intent: z.literal("delete") }),
  z.object({ intent: z.literal("set-customer") }),
  z.object({ intent: z.literal("send-invite") }),
  z.object({ intent: z.literal("contract-send-emails"), contractId: z.uuid() }),
  z.object({ intent: z.literal("contract-resend"), requestId: z.uuid() }),
  z.object({ intent: z.literal("contract-resend-copy"), deliveryId: z.uuid() }),
  z.object({ intent: z.literal("contract-withdraw"), contractId: z.uuid() }),
  z.object({ intent: z.literal("contract-cancel"), contractId: z.uuid() }),
  z.object({ intent: z.literal("invoice-bill"), contractId: z.uuid(), sort: z.string().regex(/^\d{1,2}$/).transform(Number) }),
  z.object({ intent: z.literal("invoice-send"), invoiceId: z.uuid() }),
  z.object({ intent: z.literal("invoice-email"), invoiceId: z.uuid() }),
  z.object({ intent: z.literal("invoice-void"), invoiceId: z.uuid(), reason: z.string() }),
  z.object({ intent: z.literal("invoice-record"), invoiceId: z.uuid() }),
  z.object({ intent: z.literal("payment-take-back"), paymentId: z.uuid(), reason: z.string() }),
  z.object({ intent: z.literal("payment-refund"), paymentId: z.uuid() }),
  z.object({ intent: z.literal("quick-total"), replaces: z.uuid() }),
  z.object({ intent: z.literal("quick-move") }),
  z.object({ intent: z.literal("quick-call-off"), reason: z.string() }),
]);

type Result = {
  form: "details" | "people" | "delete" | "customer" | "contract" | "payments";
  ok?: string;
  error?: string;
  /** What a refusal is about, so it shows in that pop-up only: a payment's place in the schedule, an invoice's id, a payment's, or what a quick job's form does. */
  about?: string;
};

function billedText({ number, outcome }: BillOutcome): string {
  const invoice = `Invoice ${String(number)}`;
  return {
    review: `${invoice} is ready to review.`,
    sent: `${invoice} sent.`,
    already: `${invoice} was already sent for this payment.`,
    waiting: `${invoice} couldn't be sent just now. It is tried again within a few minutes.`,
  }[outcome];
}

const REFUNDED: Record<Exclude<RefundOutcome, "refused">, string> = {
  recorded: "Refund recorded.",
  sent: "Refund on its way.",
  waiting: "The refund is saved, but Stripe didn't answer. It is tried again within a few minutes.",
};
const REFUND_REFUSED = "Stripe refused this refund, so nothing was given back. Open the payment in Stripe to see why.";

const CUSTOMER_INTENTS = new Set(["set-customer", "send-invite"]);
function formFor(intent: FormDataEntryValue | null): Result["form"] {
  if (intent === "update") return "details";
  if (intent === "delete") return "delete";
  if (typeof intent === "string" && intent.startsWith("contract-")) return "contract";
  if (typeof intent === "string" && (intent.startsWith("invoice-") || intent.startsWith("payment-") || intent.startsWith("quick-"))) return "payments";
  if (typeof intent === "string" && CUSTOMER_INTENTS.has(intent)) return "customer";
  return "people";
}

export async function action({ request, params }: Route.ActionArgs) {
  const session = await requireArea(request, "office");
  const reply = (result: Result, status = 200) => data(result, { status, headers: session.headers });
  const jobId = jobIdParam.safeParse(params.jobId);
  if (!jobId.success) return reply({ form: "details", error: JOB_GONE }, 404);
  const form = await request.formData();
  const parsed = intentSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    return reply({ form: formFor(form.get("intent")), error: parsed.error.issues[0]?.message ?? "Check the form." }, 400);
  }
  const input = parsed.data;
  const formName = formFor(input.intent);
  try {
    switch (input.intent) {
      case "update": {
        const details = jobDetailsSchema.safeParse(Object.fromEntries(form));
        if (!details.success) return reply({ form: formName, error: details.error.issues[0]?.message ?? "Check the work details." }, 400);
        const site = jobSiteSchema.safeParse(Object.fromEntries(form));
        if (!site.success) return reply({ form: formName, error: site.error.issues[0]?.message ?? "Check the address." }, 400);
        const stored = await getJobPin(session, jobId.data);
        if (stored === null) return reply({ form: formName, error: JOB_GONE }, 404);
        // The pin comes from the address unless the person placed it by hand (spec 2026-12-10 §4).
        const pin = await resolveJobPin(site.data, stored, (address) => geocodeAddress(address));
        await updateJob(session, jobId.data, {
          name: input.name,
          status: input.status,
          ...details.data,
          ...pin.site,
          site_pin_source: pin.source,
        });
        return reply({ form: formName, ok: pin.notice === null ? "Job saved." : PIN_NOTICES[pin.notice] });
      }
      case "add-member":
        await addMember(session, jobId.data, input.userId);
        return reply({ form: formName, ok: "Added to the job." });
      case "remove-member":
        await removeMember(session, jobId.data, input.userId);
        return reply({ form: formName, ok: "Taken off the job." });
      case "delete":
        await deleteJob(session, jobId.data);
        throw redirect("/office", { headers: session.headers });
      case "set-customer": {
        const customer = jobCustomerSchema.safeParse(Object.fromEntries(form));
        if (!customer.success) return reply({ form: formName, error: customer.error.issues[0]?.message ?? "Check the customer." }, 400);
        await setJobCustomer(session, jobId.data, customer.data);
        return reply({ form: formName, ok: "Customer saved." });
      }
      case "send-invite": {
        const before = await getJobDetail(session, jobId.data);
        const sent = await sendJobInvite(session, jobId.data);
        return reply({ form: formName, ok: sent ? `Invite sent to ${before?.heldInviteEmail ?? "the homeowner"}.` : "No invite is waiting." });
      }
      case "contract-send-emails": {
        const count = await sendContractEmails(session, input.contractId);
        return reply({ form: formName, ok: count === 1 ? "Email on its way." : `${String(count)} emails on their way.` });
      }
      case "contract-resend":
        await resendSigningEmail(session, input.requestId);
        return reply({ form: formName, ok: "Email on its way." });
      case "contract-resend-copy":
        await resendContractCopy(session, input.deliveryId);
        return reply({ form: formName, ok: "Signed copy on its way." });
      case "contract-withdraw":
        await withdrawContract(session, input.contractId, Object.fromEntries(form));
        return reply({ form: formName, ok: "Contract withdrawn." });
      case "contract-cancel":
        await cancelContract(session, input.contractId, Object.fromEntries(form));
        return reply({ form: formName, ok: "Contract cancelled." });
      case "invoice-bill":
        return reply({ form: formName, ok: billedText(await billPayment(session, input.contractId, input.sort)) });
      case "invoice-send":
        await sendInvoice(session, input.invoiceId);
        return reply({ form: formName, ok: "Invoice sent." });
      case "invoice-email": {
        const count = await emailInvoice(session, input.invoiceId);
        return reply({ form: formName, ok: count === 1 ? "Email on its way." : `${String(count)} emails on their way.` });
      }
      case "invoice-void":
        await voidInvoice(session, input.invoiceId, input.reason);
        return reply({ form: formName, ok: "Invoice voided." });
      case "invoice-record": {
        const record = recordPaymentSchema.safeParse(Object.fromEntries(form));
        if (!record.success) return reply({ form: formName, about: input.invoiceId, error: record.error.issues[0]?.message ?? "Check the payment." }, 400);
        await recordPayment(session, record.data);
        return reply({ form: formName, ok: "Payment recorded." });
      }
      case "payment-take-back":
        await takeBackPayment(session, input.paymentId, input.reason);
        return reply({ form: formName, ok: "Payment taken back." });
      case "payment-refund": {
        const refund = refundSchema.safeParse(Object.fromEntries(form));
        if (!refund.success) return reply({ form: formName, about: input.paymentId, error: refund.error.issues[0]?.message ?? "Check the refund." }, 400);
        const outcome = await refundPayment(session, refund.data);
        return outcome === "refused" ? reply({ form: formName, error: REFUND_REFUSED }, 409) : reply({ form: formName, ok: REFUNDED[outcome] });
      }
      case "quick-total": {
        const total = totalText.safeParse(form.get("total"));
        if (!total.success) return reply({ form: formName, about: input.intent, error: total.error.issues[0]?.message ?? "Check the total." }, 400);
        const answer = await setQuickTotal(session, { jobId: jobId.data, totalCents: total.data, replaces: input.replaces });
        return answer.ok ? reply({ form: formName, ok: "Total changed. The old link stopped working." }) : reply({ form: formName, error: TOTAL_REFUSALS[answer.reason] }, 409);
      }
      case "quick-move": {
        const when = whenSchema.safeParse(Object.fromEntries(form));
        if (!when.success) return reply({ form: formName, about: input.intent, error: when.error.issues[0]?.message ?? "Pick a day and time." }, 400);
        const company = await getCompanyPublic(session.supabase);
        await moveQuickJob(session, jobId.data, whenInstant(when.data, company?.timezone ?? "UTC"));
        return reply({ form: formName, ok: "Time changed." });
      }
      case "quick-call-off":
        await callOffQuickJob(session, jobId.data, input.reason);
        return reply({ form: formName, ok: "Job called off." });
    }
  } catch (error) {
    if (error instanceof InvoiceError) {
      const about = input.intent === "invoice-bill" ? String(input.sort) : "invoiceId" in input ? input.invoiceId : "paymentId" in input ? input.paymentId : undefined;
      return reply({ form: formName, error: error.message, ...(about === undefined ? {} : { about }) }, 409);
    }
    if (error instanceof ContractError) return reply({ form: formName, error: error.message }, 409);
    if (error instanceof JobActionError) return reply({ form: formName, error: error.message, ...(input.intent.startsWith("quick-") ? { about: input.intent } : {}) }, error.kind === "not_found" ? 404 : 409);
    throw error;
  }
}

const JOB_ROLE_TITLES = { crew_lead: "Crew lead", crew: "Crew", sub: "Trade partner", homeowner: "Homeowner" } as const;

/**
 * The panel is keyed on the job: moving from one job to another starts fresh (no half-typed edit carried over,
 * focus moves to the new job's heading).
 */
export default function JobPanel({ loaderData }: Route.ComponentProps) {
  return <JobPanelView key={loaderData.job.id} loaderData={loaderData} />;
}

function JobPanelView({ loaderData }: { loaderData: Route.ComponentProps["loaderData"] }) {
  const { job, candidates, companyView, createdLabel, pinNotice, estimate, estimateSaved, accepted, timeZone } = loaderData;
  const { contract, signLinks, contractNotice, isOwner, payments, invoiceLinks, quick, messages } = loaderData;
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const titleId = useId();
  const [editing, setEditing] = useState(false);
  // Edit never opens the form between a save and the reload after it: it would open on the old job, and saving it wiped
  // the pin just saved (26 Dec 2026).
  const address = formatJobAddress(job.site);
  const hasPin = job.site.site_lat !== null && job.site.site_lng !== null;

  // A successful save closes the edit form.
  useEffect(() => {
    if (result?.form === "details" && result.ok !== undefined) setEditing(false);
  }, [result]);

  const message = (form: Result["form"]) =>
    // Arriving from New projects with a job saved without a pin: say why, while it still has none and until the
    // next save answers instead.
    result === undefined && form === "details" && pinNotice !== null && !hasPin ? (
      <FormMessage tone="info">{pinNotice}</FormMessage>
    ) : result?.form !== form ? null : result.error !== undefined ? (
      <FormMessage tone="error">{result.error}</FormMessage>
    ) : result.ok !== undefined ? (
      <FormMessage tone="info">{result.ok}</FormMessage>
    ) : null;

  return (
    <JobPanelFrame
      titleId={titleId}
      title={job.name}
      aside={
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <StatusBadge status={job.status} />
          {address !== null && <span className="text-[15px] text-ink-muted">{address}</span>}
          {job.lead !== null && (
            <Link to={`/office/leads/${job.lead.id}`} className="hud text-[11px] text-accent">
              From a lead
            </Link>
          )}
          {job.lead?.heldInviteEmail != null && (
            <span className="text-[13px] text-ink-muted">{`Homeowner invite for ${job.lead.heldInviteEmail} held until email is on`}</span>
          )}
        </div>
      }
    >
      {/* One column no wider than the screen on a phone: a grid left to itself grows to fit its longest line. */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <Panel
          title="Job details"
          aside={
            !editing && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setEditing(true);
                }}
              >
                Edit
              </Button>
            )
          }
        >
          {editing ? (
            <Form method="post" preventScrollReset className="flex flex-col gap-4">
              <input type="hidden" name="intent" value="update" />
              <SettingField id="job-name" label="Job name" htmlFor="name" isSet>
                <Input id="name" name="name" defaultValue={job.name} required maxLength={160} />
              </SettingField>
              <SettingField id="job-status" label="Status" htmlFor="status" isSet>
                <select id="status" name="status" defaultValue={job.status} className={cn(fieldClass, "h-11")}>
                  {JOB_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {jobStatusLabel(status)}
                    </option>
                  ))}
                </select>
              </SettingField>
              <JobTextFields workDetails={job.workDetails} crewNotes={job.crewNotes} />
              {job.sharedWith > 0 && (
                <p className="text-[13px] text-ink-muted">
                  {`This address belongs to the house, shared with ${String(job.sharedWith)} other ${
                    job.sharedWith === 1 ? "job or lead" : "jobs or leads"
                  } there. Changing it changes theirs too.`}
                </p>
              )}
              <JobSiteFields site={job.site} companyView={companyView} pinSource={job.pinSource} />
              {message("details")}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={busy}>
                  {busy ? "Saving…" : "Save job"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setEditing(false);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </Form>
          ) : (
            <div className="flex flex-col gap-3">
              <dl className="m-0 flex flex-col gap-3">
                <SettingValue id="job-status" label="Status" value={jobStatusLabel(job.status)} />
                <JobTextValues workDetails={job.workDetails} crewNotes={job.crewNotes} />
                <SettingValue id="job-address" label="Address" value={address} />
                <div data-testid="field-job-location" className="flex flex-col gap-0.5">
                  <dt className="text-sm text-ink-muted">Location</dt>
                  <dd className="m-0 flex flex-wrap items-center gap-x-2 text-[15px] text-ink">
                    {hasPin ? "Pin on the map" : "Not set yet"}
                    <span aria-hidden="true" className="text-ink-muted">
                      ·
                    </span>
                    <TapButton
                      disabled={busy}
                      onClick={() => {
                        setEditing(true);
                      }}
                      className="min-h-9 cursor-pointer text-ink underline decoration-line-strong underline-offset-4 hover:decoration-accent"
                    >
                      {hasPin ? "Move pin" : "Put on the map"}
                    </TapButton>
                  </dd>
                </div>
                <SettingValue id="job-created" label="Created" value={createdLabel} />
              </dl>
              {message("details")}
            </div>
          )}
          {/* Postgres refuses to delete a quick job: it is called off instead. */}
          {job.canDelete && quick === null && !editing && (
            <div className="mt-5 border-t border-line pt-4">
              <Dialog>
                <DialogTrigger asChild>
                  <Button type="button" variant="ghost" size="sm" className="text-danger">
                    Delete job
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogTitle>Delete {job.name}?</DialogTitle>
                  <DialogDescription>
                    Nobody has been on this job yet, so it can be deleted. This can&apos;t be undone; the audit log keeps a record.
                  </DialogDescription>
                  {/* A refusal (someone was just added, or the job is already gone) shows here, not behind the dialog. */}
                  {message("delete")}
                  <DialogFooter>
                    <DialogClose asChild>
                      <Button type="button" variant="ghost">
                        Keep job
                      </Button>
                    </DialogClose>
                    <Form method="post">
                      <input type="hidden" name="intent" value="delete" />
                      <Button type="submit" variant="danger" disabled={busy}>
                        Delete job
                      </Button>
                    </Form>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          )}
        </Panel>

        <Panel
          title="On this job"
          bodyClassName="p-0"
          aside={
            <Link
              to={`/office/people?invite=1&job=${job.id}`}
              className="inline-flex min-h-9 items-center border border-line-strong px-3 text-ink hover:border-accent"
            >
              Invite
            </Link>
          }
        >
          {job.members.length === 0 ? (
            <p className="m-0 p-4 text-[15px] text-ink-muted">Nobody is on this job yet.</p>
          ) : (
            <ul className="m-0 list-none divide-y divide-line p-0">
              {job.members.map((member) => (
                <li key={member.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="hud w-28 shrink-0 text-[11px] text-ink-muted">{JOB_ROLE_TITLES[member.jobRole]}</span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[16px]">
                      {member.subCompanyName !== null && <span className="text-ink-muted">{member.subCompanyName} · </span>}
                      {member.displayName}
                    </span>
                    {member.contact !== null && <span className="text-sm text-ink-muted">{member.contact}</span>}
                  </div>
                  <Form method="post" preventScrollReset>
                    <input type="hidden" name="intent" value="remove-member" />
                    <input type="hidden" name="userId" value={member.userId} />
                    <Button type="submit" variant="ghost" size="sm" disabled={busy} aria-label={`Take ${member.displayName} off this job`}>
                      Remove
                    </Button>
                  </Form>
                </li>
              ))}
            </ul>
          )}
          <Form method="post" preventScrollReset className="flex flex-col gap-3 border-t border-line p-4">
            <input type="hidden" name="intent" value="add-member" />
            <SettingField id="add-person" label="Add someone to this job" htmlFor="userId" isSet>
              <select id="userId" name="userId" required defaultValue="" className={cn(fieldClass, "h-11")}>
                <option value="" disabled>
                  {candidates.length === 0 ? "Everyone who can join is already on it" : "Choose a person"}
                </option>
                {candidates.map((c) => (
                  <option key={c.userId} value={c.userId}>
                    {c.displayName} · {c.companyName ?? roleLabel(c.role)}
                    {c.companyName !== null ? ` (${roleLabel(c.role)})` : ""}
                  </option>
                ))}
              </select>
            </SettingField>
            {message("people")}
            <Button type="submit" className="self-start" disabled={busy || candidates.length === 0}>
              Add to job
            </Button>
          </Form>
        </Panel>
        <JobCustomerCard
          customer={job.customer}
          heldInviteEmail={job.heldInviteEmail}
          canChange={job.lead === null && !job.hasHomeowner}
          saved={result?.form === "customer" && result.ok !== undefined}
          message={message("customer")}
          busy={busy}
        />
        <JobMessagesCard jobId={job.id} lines={messages.lines} waiting={messages.waiting} />
        {quick !== null && (
          <QuickJobCard
            {...quick}
            jobStatus={jobStatusLabel(job.status)}
            complete={job.status === "complete"}
            isOwner={isOwner}
            busy={busy}
            message={result?.about === undefined ? message("payments") : null}
            refusal={(about) => (result?.form === "payments" && result.error !== undefined && result.about === about ? message("payments") : null)}
          />
        )}
        {contract !== null && (
          <ContractCard
            card={contract}
            jobId={job.id}
            isOwner={isOwner}
            signLinks={signLinks}
            billing={payments === null ? null : billingLine(payments.rows, payments.today)}
            timeZone={timeZone}
            busy={busy}
            message={result === undefined && contractNotice !== null ? <FormMessage tone="info">{contractNotice}</FormMessage> : message("contract")}
            refusal={result?.form === "contract" && result.error !== undefined ? message("contract") : null}
          />
        )}
        {payments !== null && (
          <PaymentsCard
            card={payments}
            jobId={job.id}
            isOwner={isOwner}
            links={invoiceLinks}
            busy={busy}
            message={message("payments")}
            refusal={(about) => (result?.form === "payments" && result.error !== undefined && result.about === about ? message("payments") : null)}
          />
        )}
        {estimate !== null && <JobEstimateCard summary={estimate} savedText={estimateSaved} accepted={accepted} timeZone={timeZone} />}
      </div>
    </JobPanelFrame>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  const titleId = useId();
  const gone = isRouteErrorResponse(error) && error.status === 404;
  return (
    <JobPanelFrame titleId={titleId} title={gone ? JOB_GONE : "This job couldn't load."}>
      <p className="m-0 text-[15px] text-ink-muted">{gone ? "It may have been deleted." : "Close this and try again."}</p>
    </JobPanelFrame>
  );
}
