import { useEffect, useState } from "react";
import { data, Form, Link, redirect, useActionData, useNavigation } from "react-router";
import { z } from "zod";
import { IconLink, overdueLabel, PhoneIcon } from "~/components/leads/LeadParts";
import { LeadEstimateCard } from "~/components/estimate/EstimateCard";
import { LeadPhotos } from "~/components/leads/LeadPhotos";
import { ProposalCard } from "~/components/proposal/ProposalCard";
import { SendProposalForm, type SendDefaults } from "~/components/proposal/SendProposalForm";
import { WinInPerson, type InPersonCandidate } from "~/components/proposal/WinInPerson";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "~/components/ui/dialog";
import { fieldClass, Input } from "~/components/ui/input";
import { requireArea } from "~/lib/auth/area-guard.server";
import { getCompanyPublic } from "~/lib/company.server";
import { listTemplates } from "~/lib/cost-library.server";
import { todayIn } from "~/lib/clock";
import { getServerEnv } from "~/lib/env.server";
import { EstimateError, estimateSummaryForLead, loadVersion, startEstimate } from "~/lib/estimates.server";
import { getFileUrl } from "~/lib/files/upload.server";
import { createSupabaseAdminClient, type AppSupabaseClient } from "~/lib/supabase/server.server";
import { formatJobAddress } from "~/lib/job-site";
import { PIN_NOTICES, pinNoticeSchema } from "~/lib/job-site.server";
import {
  defaultJobName,
  formatLeadTime,
  formatPhone,
  instantToLocalInput,
  leadSourceLabel,
  leadStageLabel,
  LOST_REASONS,
  lostReasonLabel,
  OPEN_LEAD_STAGES,
  pinLabel,
  telUrl,
} from "~/lib/leads";
import {
  addNote,
  archiveCustomer,
  bookVisit,
  confirmNameSchema,
  deleteCustomer,
  getLead,
  getLeadSettings,
  instantOrError,
  LeadActionError,
  loseLead,
  loseSchema,
  nextStepSchema,
  noteSchema,
  ownerChoices,
  ownerSchema,
  releaseHeldInvite,
  reopenLead,
  reopenSchema,
  restoreCustomer,
  setNextStep,
  setOwner,
  setStage,
  stageSchema,
  updateVisit,
  visitSchema,
  visitUpdateSchema,
  winLead,
  winSchema,
} from "~/lib/leads.server";
import { defaultExpiryOn, previewFromVersion, proposalPath } from "~/lib/proposals";
import {
  acceptedProposalForLead,
  inPersonFromForm,
  ProposalError,
  proposalCardForLead,
  reviveProposal,
  sendProposal,
  sendProposalEmail,
  winCandidates,
  withdrawProposal,
} from "~/lib/proposals.server";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/office.leads.$leadId";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData.lead.name} · Leads` }];
}

const BOX = "panel-cut border border-line-strong bg-surface/90 px-4 py-3.5";
const H2 = "hud m-0 mb-2.5 text-[11px] text-accent";
const KEY = "hud text-[10px] text-ink-muted";

export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const id = z.uuid().safeParse(params.leadId);
  if (!id.success) throw data("Lead not found", { status: 404, headers: session.headers });
  const now = new Date();
  const [lead, owners, company, settings, estimate, card] = await Promise.all([
    getLead(session, id.data, now),
    ownerChoices(session),
    getCompanyPublic(session.supabase),
    getLeadSettings(session),
    estimateSummaryForLead(session, id.data),
    proposalCardForLead(session, id.data),
  ]);
  if (lead === null) throw data("Lead not found", { status: 404, headers: session.headers });
  const timeZone = company?.timezone ?? "America/New_York";
  const today = todayIn(now, timeZone);
  const isOpen = lead.stage !== "won" && lead.stage !== "lost";
  const search = new URL(request.url).searchParams;
  // Proposals (Phase 3B), read together: the accepted one with its picks named, the sent ones Win can record as
  // agreed in person, and the version Send to homeowner opens on (?send= from the builder, this estimate's own, else
  // the latest one).
  const latestId = estimate?.latest?.id ?? null;
  const asked = search.get("send");
  const noCandidates: InPersonCandidate[] = [];
  const sendVersion = async () => {
    if (!isOpen || estimate === null || latestId === null) return null;
    const askedVersion = asked === null || asked === latestId ? null : await loadVersion(session, asked);
    return askedVersion !== null && askedVersion.estimateId === estimate.estimateId ? askedVersion : loadVersion(session, latestId);
  };
  const [accepted, candidates, version] = await Promise.all([
    card?.status === "accepted" ? acceptedProposalForLead(session, id.data) : null,
    isOpen && card !== null && card.status !== "accepted" ? winCandidates(session, id.data) : noCandidates,
    sendVersion(),
  ]);
  const send: SendDefaults | null =
    version === null
      ? null
      : {
          versionId: version.id,
          email: lead.customer.email ?? "",
          priceView: settings.proposal_price_view,
          expiresOn: defaultExpiryOn(today, settings.proposal_expiry_days),
          expiryDays: settings.proposal_expiry_days,
          preview: previewFromVersion(version, { customerName: lead.name, address: formatJobAddress(lead.property) }),
        };
  const photos = await Promise.all(
    lead.photos.map(async (p) => ({ id: p.id, url: p.thumbId === null ? null : await getFileUrl(session, p.thumbId) })),
  );
  const pin = pinNoticeSchema.safeParse(search.get("pin"));
  // Templates are read only while the lead can still start an estimate (open, none yet).
  const open = lead.stage !== "won" && lead.stage !== "lost";
  const templates = estimate === null && open ? await listTemplates(session) : [];
  return data(
    {
      lead,
      estimate,
      templates,
      owners,
      photos,
      timeZone,
      today,
      nowIso: now.toISOString(),
      card,
      accepted,
      candidates,
      send,
      openSend: search.has("send") && send !== null,
      // The proposal just sent (Send redirects here with its id), to close the sheet and say so.
      sentId: search.get("sent"),
      proposalUrl: card === null ? null : `${getServerEnv().PUBLIC_ORIGIN}${proposalPath(card.linkKey)}`,
      me: session.user.displayName,
      messagesOn: settings.homeowner_messages_enabled,
      // Delete is the owner's alone (Chris; 0031 enforces it).
      canDeleteCustomer: session.user.role === "owner",
      pinNotice: pin.success && !lead.property.pinned ? PIN_NOTICES[pin.data] : null,
    },
    { headers: session.headers },
  );
}

type Reply = { intent: string; error?: string; ok?: string };

/** Start estimate: blank, or from a template (spec 2026-12-14). */
const startEstimateSchema = z.object({ templateId: z.uuid({ error: "Choose a template." }).optional() });

/** The lead's customer, read with the signed-in person's own access; a missing lead is refused as gone. */
async function customerOfLead(session: { supabase: AppSupabaseClient }, leadId: string): Promise<string> {
  const { data, error } = await session.supabase.from("leads").select("customer_id").eq("id", leadId).maybeSingle();
  if (error !== null) throw error;
  if (data === null) throw new LeadActionError("not_found", "That lead no longer exists. Reload the page.");
  return data.customer_id;
}

export async function action({ request, params }: Route.ActionArgs) {
  const session = await requireArea(request, "office");
  const id = z.uuid().safeParse(params.leadId);
  if (!id.success) throw data("Lead not found", { status: 404, headers: session.headers });
  const leadId = id.data;
  const form = Object.fromEntries(await request.formData());
  const intent = typeof form.intent === "string" ? form.intent : "";
  const reply = (body: Reply, status = 200) => data(body, { status, headers: session.headers });
  const company = await getCompanyPublic(session.supabase);
  const timeZone = company?.timezone ?? "America/New_York";
  const bad = (issues: { message: string }[]) => reply({ intent, error: issues[0]?.message ?? "Check the form." }, 400);
  const customerOf = (id: string) => customerOfLead(session, id);
  try {
    switch (intent) {
      case "stage": {
        const v = stageSchema.safeParse(form);
        if (!v.success) return bad(v.error.issues);
        await setStage(session, leadId, v.data.stage);
        return reply({ intent, ok: `Moved to ${leadStageLabel(v.data.stage)}.` });
      }
      case "next-step": {
        const v = nextStepSchema.safeParse(form);
        if (!v.success) return bad(v.error.issues);
        await setNextStep(session, leadId, v.data.nextStep, instantOrError(v.data.nextStepDue, timeZone));
        return reply({ intent, ok: "Next step saved." });
      }
      case "note": {
        const v = noteSchema.safeParse(form);
        if (!v.success) return bad(v.error.issues);
        await addNote(session, leadId, v.data.kind, v.data.body);
        return reply({ intent, ok: "Added." });
      }
      case "owner": {
        const v = ownerSchema.safeParse(form);
        if (!v.success) return bad(v.error.issues);
        await setOwner(session, leadId, v.data.ownerId);
        return reply({ intent, ok: "Owner changed." });
      }
      case "visit": {
        const v = visitSchema.safeParse(form);
        if (!v.success) return bad(v.error.issues);
        await bookVisit(session, leadId, instantOrError(v.data.startsAt, timeZone), v.data.duration, v.data.notes);
        return reply({ intent, ok: "Site visit booked." });
      }
      case "visit-update": {
        const v = visitUpdateSchema.safeParse(form);
        if (!v.success) return bad(v.error.issues);
        const startsAt = v.data.startsAt === undefined ? null : instantOrError(v.data.startsAt, timeZone);
        await updateVisit(session, leadId, v.data.visitId, v.data.status, startsAt, v.data.notes);
        return reply({ intent, ok: v.data.status === "scheduled" ? "Visit moved." : "Visit updated." });
      }
      case "win": {
        const v = winSchema.safeParse(form);
        if (!v.success) return bad(v.error.issues);
        const jobId = await winLead(session, leadId, { jobName: v.data.jobName, invite: v.data.invite === "on", inPerson: inPersonFromForm(form) });
        throw redirect(`/office/jobs/${jobId}`, { headers: session.headers });
      }
      case "lose": {
        const v = loseSchema.safeParse(form);
        if (!v.success) return bad(v.error.issues);
        await loseLead(session, leadId, v.data.reason, v.data.note);
        return reply({ intent, ok: "Marked lost." });
      }
      case "send-invite": {
        const sent = await releaseHeldInvite(session, leadId);
        return reply({ intent, ok: sent ? "Invite sent." : "There was no held invite to send." });
      }
      case "archive-customer": {
        await archiveCustomer(session, await customerOf(leadId));
        return reply({ intent, ok: "Customer archived. Restore them from Leads · Archived." });
      }
      case "restore-customer": {
        await restoreCustomer(session, await customerOf(leadId));
        return reply({ intent, ok: "Customer restored." });
      }
      case "delete-customer": {
        const v = confirmNameSchema.safeParse(form);
        if (!v.success) return bad(v.error.issues);
        const { photosLeft } = await deleteCustomer(session, createSupabaseAdminClient(), await customerOf(leadId), v.data.confirmName);
        throw redirect(`/office/leads?deleted=${photosLeft > 0 ? "photos" : "done"}`, { headers: session.headers });
      }
      case "start-estimate": {
        const v = startEstimateSchema.safeParse(form);
        if (!v.success) return bad(v.error.issues);
        await startEstimate(session, leadId, v.data.templateId);
        return redirect(`/office/leads/${leadId}/estimate`, { headers: session.headers });
      }
      case "send-proposal": {
        const { proposalId } = await sendProposal(session, form);
        throw redirect(`/office/leads/${leadId}?sent=${proposalId}`, { headers: session.headers });
      }
      case "proposal-withdraw": {
        await withdrawProposal(session, typeof form.proposalId === "string" ? form.proposalId : "");
        return reply({ intent, ok: "Proposal withdrawn." });
      }
      case "proposal-revive": {
        await reviveProposal(session, typeof form.proposalId === "string" ? form.proposalId : "", typeof form.expiresOn === "string" ? form.expiresOn : "");
        return reply({ intent, ok: "Proposal revived." });
      }
      case "proposal-email": {
        await sendProposalEmail(session, typeof form.proposalId === "string" ? form.proposalId : "");
        return reply({ intent, ok: "Email on its way." });
      }
      case "reopen": {
        const v = reopenSchema.safeParse(form);
        if (!v.success) return bad(v.error.issues);
        await reopenLead(session, leadId, v.data.nextStep, instantOrError(v.data.nextStepDue, timeZone));
        return reply({ intent, ok: "Reopened." });
      }
      default:
        return reply({ intent, error: "Unknown action." }, 400);
    }
  } catch (error) {
    if (error instanceof LeadActionError) return reply({ intent, error: error.message }, error.kind === "not_found" ? 404 : 409);
    if (error instanceof EstimateError) return reply({ intent, error: error.message }, 409);
    if (error instanceof ProposalError) return reply({ intent, error: error.message }, 409);
    throw error;
  }
}

/** Lead panel (locked mockup LeadPanel, spec §7.4–§7.5). */
export default function LeadPage({ loaderData }: Route.ComponentProps) {
  const { lead, estimate, templates, owners, photos, timeZone, today, nowIso, messagesOn, pinNotice, canDeleteCustomer } = loaderData;
  const { card, accepted, candidates, send, openSend, sentId, proposalUrl, me } = loaderData;
  const [sending, setSending] = useState(openSend);
  const proposalSent = sentId !== null && card?.id === sentId;
  // A send that went through closes the sheet; a refusal keeps it open with what was typed.
  useEffect(() => {
    if (sentId !== null) setSending(false);
  }, [sentId]);
  const now = new Date(nowIso);
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";
  const [editingStep, setEditingStep] = useState(false);
  const [booking, setBooking] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  // Each form closes only once its save went through, so a refusal keeps what was typed (deep review).
  useEffect(() => {
    if (result?.ok === undefined) return;
    if (result.intent === "next-step") setEditingStep(false);
    if (result.intent === "visit") setBooking(false);
    if (result.intent === "visit-update") setMoving(null);
  }, [result]);
  const message = (intent: string) =>
    result?.intent === intent ? (
      result.error !== undefined ? (
        <FormMessage tone="error">{result.error}</FormMessage>
      ) : result.ok !== undefined ? (
        <FormMessage tone="info">{result.ok}</FormMessage>
      ) : null
    ) : null;
  const open = lead.stage !== "won" && lead.stage !== "lost";
  const scheduled = lead.visits.find((v) => v.status === "scheduled") ?? null;
  const address = formatJobAddress(lead.property);
  const tomorrow = `${instantToLocalInput(new Date(now.getTime() + 86_400_000).toISOString(), timeZone).slice(0, 10)}T09:00`;
  // Win: one form, opened from the header or from an accepted Proposal card (mockup Panels).
  const winProps = {
    busy,
    message: message("win"),
    jobName: defaultJobName(lead.name, lead.description),
    address,
    pinned: lead.property.pinned,
    photoCount: photos.length,
    noteCount: lead.activities.filter((a) => a.kind === "note" || a.kind === "call").length,
    customerName: lead.name,
    email: lead.customer.email,
    messagesOn,
    accepted:
      accepted === null ? null : `Proposal version ${String(accepted.versionNumber)} as accepted${accepted.picksText === "" ? "" : ` · ${accepted.picksText}`}`,
    inPerson: candidates.length === 0 ? null : <WinInPerson candidates={candidates} timeZone={timeZone} recordedBy={me} />,
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link to="/office/leads" className="hud text-[11px] text-accent">
            ← Leads
          </Link>
          <h1 className="m-0 mt-1.5 font-heading text-3xl font-semibold lg:text-4xl">{lead.name}</h1>
          <p className="m-0 text-[15px] text-ink-muted">
            {lead.description}
            {lead.source === "referral" && lead.referrer !== null ? ` · referral from ${lead.referrer}` : ` · ${leadSourceLabel(lead.source)}`}
            {lead.sourceNote === null ? "" : ` (${lead.sourceNote})`} · owner {lead.ownerName}
          </p>
        </div>
        {open && (
          <div className="flex gap-2">
            <LoseDialog busy={busy} message={message("lose")} />
            <WinDialog {...winProps} />
          </div>
        )}
        {lead.stage === "won" && lead.jobId === null && (
          <WinDialog {...winProps} trigger="Win again · make the job" />
        )}
        {lead.stage === "won" && lead.jobId !== null && (
          <Link to={`/office/jobs/${lead.jobId}`} className="panel-cut flex min-h-11 items-center bg-accent px-5 font-semibold text-accent-ink">
            Won · open the job
          </Link>
        )}
      </div>

      {lead.customer.archived && (
        <FormMessage tone="info">{`${lead.customer.name} is archived: off the lists until restored. Restore them to add new work.`}</FormMessage>
      )}
      {lead.stage === "won" && lead.jobId === null && (
        <FormMessage tone="error">The job made from this lead was deleted. Win it again to make a new job.</FormMessage>
      )}
      {pinNotice !== null && <FormMessage tone="info">{pinNotice}</FormMessage>}
      {proposalSent && (
        <FormMessage tone="info">
          {card.emailHeld ? "Proposal sent. The email is held until homeowner emails are on; Copy link works now." : "Proposal sent."}
        </FormMessage>
      )}
      {lead.inviteHeld && lead.inviteEmail !== null && (
        <div className="flex flex-wrap items-center gap-3">
          <FormMessage tone="info">
            {messagesOn
              ? `Homeowner invite for ${lead.inviteEmail} is waiting to be sent.`
              : `Homeowner invite for ${lead.inviteEmail} is held until homeowner email is switched on.`}
          </FormMessage>
          {messagesOn && (
            <Form method="post">
              <input type="hidden" name="intent" value="send-invite" />
              <Button type="submit" size="sm" variant="secondary" disabled={busy}>
                Send invite
              </Button>
            </Form>
          )}
        </div>
      )}
      {message("send-invite")}

      {open ? (
        <Form method="post" aria-label="Stage">
          <input type="hidden" name="intent" value="stage" />
          <ol className="m-0 flex list-none flex-wrap gap-1 p-0">
            {OPEN_LEAD_STAGES.map((stage) => {
              const index = OPEN_LEAD_STAGES.indexOf(stage);
              const current = OPEN_LEAD_STAGES.indexOf(lead.stage as (typeof OPEN_LEAD_STAGES)[number]);
              return (
                <li key={stage}>
                  <button
                    type="submit"
                    name="stage"
                    value={stage}
                    disabled={busy || stage === lead.stage}
                    aria-current={stage === lead.stage ? "step" : undefined}
                    className={cn(
                      "hud flex min-h-9 items-center border px-3 text-[10px] font-semibold",
                      stage === lead.stage
                        ? "border-accent bg-accent text-accent-ink"
                        : index < current
                          ? "border-line-strong text-ink"
                          : "border-line text-ink-muted hover:text-ink",
                    )}
                  >
                    {leadStageLabel(stage)}
                    {index < current ? " ✓" : ""}
                  </button>
                </li>
              );
            })}
          </ol>
          {message("stage")}
        </Form>
      ) : lead.stage === "lost" ? (
        <section className={cn(BOX, "border-danger")} aria-labelledby="lost">
          <h2 id="lost" className="hud m-0 mb-1.5 text-[11px] text-danger">
            Lost · {lostReasonLabel(lead.lostReason ?? "other")}
          </h2>
          {lead.lostNote !== null && <p className="m-0 mb-2.5 text-[15px]">{lead.lostNote}</p>}
          <Form method="post" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="intent" value="reopen" />
            <Input aria-label="Next step" name="nextStep" defaultValue="Call back" maxLength={160} className="max-w-64" />
            <Input aria-label="Due" name="nextStepDue" type="datetime-local" defaultValue={tomorrow} className="w-[13.5rem]" />
            <Button type="submit" variant="secondary" disabled={busy}>
              Reopen
            </Button>
          </Form>
          {message("reopen")}
        </section>
      ) : null}

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[1_1_24rem] flex-col gap-4">
          {open && (
            <section className={cn(BOX, lead.overdue && "border-danger")} aria-labelledby="next-step">
              <h2 id="next-step" className={cn(H2, lead.overdue && "text-danger")}>
                Next step{lead.overdue && lead.nextStepDue !== null ? ` · ${overdueLabel(lead.nextStepDue, now).replace("Overdue · ", "overdue ")}` : ""}
              </h2>
              {editingStep ? (
                <Form method="post" className="flex flex-col gap-2">
                  <input type="hidden" name="intent" value="next-step" />
                  <Input aria-label="Next step" name="nextStep" maxLength={160} required autoFocus />
                  <div className="flex flex-wrap gap-2">
                    <Input aria-label="Due" name="nextStepDue" type="datetime-local" defaultValue={tomorrow} required className="w-[13.5rem]" />
                    <Button type="submit" disabled={busy}>
                      Save next step
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => { setEditingStep(false); }}>
                      Cancel
                    </Button>
                  </div>
                </Form>
              ) : (
                <>
                  <div className="text-[18px] font-semibold">{lead.nextStep}</div>
                  {lead.nextStepDue !== null && (
                    <div className="text-[14px] text-ink-muted">
                      {lead.overdue ? "Was due " : "Due "}
                      {formatLeadTime(lead.nextStepDue, timeZone)} · {lead.ownerName}
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button type="button" variant="secondary" onClick={() => { setEditingStep(true); }}>
                      Done · set next step
                    </Button>
                    {scheduled === null && (
                      <Button type="button" variant="ghost" onClick={() => { setBooking(true); }}>
                        Book site visit
                      </Button>
                    )}
                  </div>
                </>
              )}
              {message("next-step")}
              {booking && scheduled === null && (
                <Form method="post" className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-3">
                  <input type="hidden" name="intent" value="visit" />
                  <label className="flex flex-col gap-1">
                    <span className={KEY}>Visit</span>
                    <Input name="startsAt" type="datetime-local" defaultValue={tomorrow} required className="w-[13.5rem]" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className={KEY}>Minutes</span>
                    <Input name="duration" type="number" min={15} max={480} step={15} defaultValue={60} className="w-24" />
                  </label>
                  <Input aria-label="Visit notes" name="notes" placeholder="Notes (gate code, who'll be home)" maxLength={1000} className="min-w-48 flex-1" />
                  <Button type="submit" disabled={busy}>
                    Book visit
                  </Button>
                </Form>
              )}
              {message("visit")}
            </section>
          )}

          {lead.visits.length > 0 && (
            <section className={BOX} aria-labelledby="visits">
              <h2 id="visits" className={H2}>
                Site visits
              </h2>
              <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                {lead.visits.map((visit) => (
                  <li key={visit.id} className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 text-[15px]">
                      <span className="font-semibold">{formatLeadTime(visit.startsAt, timeZone)}</span>
                      <span className="text-ink-muted"> · {visit.status === "scheduled" ? `${String(visit.durationMinutes)} min` : visit.status}</span>
                      {visit.notes !== null && <span className="block text-[13px] text-ink-muted">{visit.notes}</span>}
                    </span>
                    {visit.status === "scheduled" && moving !== visit.id && (
                      <Form method="post" className="flex gap-1.5">
                        <input type="hidden" name="intent" value="visit-update" />
                        <input type="hidden" name="visitId" value={visit.id} />
                        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => { setMoving(visit.id); }}>
                          Move
                        </Button>
                        <Button type="submit" name="status" value="done" size="sm" variant="secondary" disabled={busy}>
                          Done
                        </Button>
                        <Button type="submit" name="status" value="cancelled" size="sm" variant="ghost" disabled={busy}>
                          Cancel visit
                        </Button>
                      </Form>
                    )}
                    {visit.status === "scheduled" && moving === visit.id && (
                      <Form method="post" className="flex w-full flex-wrap items-end gap-2" aria-label="Move the visit">
                        <input type="hidden" name="intent" value="visit-update" />
                        <input type="hidden" name="visitId" value={visit.id} />
                        <input type="hidden" name="status" value="scheduled" />
                        <label className="flex flex-col gap-1">
                          <span className={KEY}>New time</span>
                          <Input
                            name="startsAt"
                            type="datetime-local"
                            defaultValue={instantToLocalInput(visit.startsAt, timeZone)}
                            required
                            className="w-[13.5rem]"
                          />
                        </label>
                        <Button type="submit" size="sm" disabled={busy}>
                          Move visit
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => { setMoving(null); }}>
                          Keep the time
                        </Button>
                      </Form>
                    )}
                  </li>
                ))}
              </ul>
              {message("visit-update")}
            </section>
          )}

          <section className={BOX} aria-labelledby="customer">
            <h2 id="customer" className={H2}>
              Customer
            </h2>
            <dl className="m-0 grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-[15px]">
              <dt className={KEY}>Phone</dt>
              <dd className="m-0 flex items-center gap-2">
                {lead.customer.phone === null ? (
                  <span className="text-ink-muted">Not set yet</span>
                ) : (
                  <>
                    <a href={telUrl(lead.customer.phone)} className="text-accent">
                      {formatPhone(lead.customer.phone)}
                    </a>
                    <IconLink href={telUrl(lead.customer.phone)} label={`Call ${lead.name}`}>
                      <PhoneIcon />
                    </IconLink>
                  </>
                )}
              </dd>
              <dt className={KEY}>Email</dt>
              <dd className="m-0 [overflow-wrap:anywhere]">{lead.customer.email ?? <span className="text-ink-muted">Not set yet</span>}</dd>
              <dt className={KEY}>Heard from</dt>
              <dd className="m-0">
                {leadSourceLabel(lead.source)}
                {lead.referrer === null ? "" : ` · ${lead.referrer}`}
              </dd>
              <dt className={KEY}>Other work</dt>
              <dd className="m-0">
                {lead.otherWork.length === 0 ? (
                  <span className="text-ink-muted">None yet</span>
                ) : (
                  <ul className="m-0 list-none p-0">
                    {lead.otherWork.map((w) => (
                      <li key={w.id}>
                        <Link to={w.kind === "job" ? `/office/jobs/${w.id}` : `/office/leads/${w.id}`} className="text-accent">
                          {w.label}
                        </Link>
                        <span className="text-[13px] text-ink-muted"> · {w.kind}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </dl>
            {open && (
              <Form method="post" className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                <input type="hidden" name="intent" value="owner" />
                <label htmlFor="lead-owner" className={KEY}>
                  Owner
                </label>
                <select id="lead-owner" name="ownerId" defaultValue={lead.ownerId} className={cn(fieldClass, "h-10 max-w-60")}>
                  {owners.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
                <Button type="submit" size="sm" variant="secondary" disabled={busy}>
                  Change owner
                </Button>
              </Form>
            )}
            {message("owner")}
            {/* Archive and Delete (Chris, 10 Dec 2026; spec 2026-12-10-customer-archive-delete-design.md). */}
            <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
              {lead.customer.archived ? (
                <Form method="post">
                  <input type="hidden" name="intent" value="restore-customer" />
                  <Button type="submit" size="sm" variant="secondary" disabled={busy}>
                    Restore customer
                  </Button>
                </Form>
              ) : (
                <ArchiveCustomerDialog busy={busy} name={lead.customer.name} message={message("archive-customer")} />
              )}
              {canDeleteCustomer && <DeleteCustomerDialog busy={busy} name={lead.customer.name} message={message("delete-customer")} />}
            </div>
            {/* The pop-up that archived them is gone once they are archived, so the page confirms it. */}
            {lead.customer.archived && message("archive-customer")}
            {message("restore-customer")}
          </section>

          <section className={BOX} aria-labelledby="property">
            <h2 id="property" className={H2}>
              Property
            </h2>
            <div className="text-[15px]">{address ?? "No address"}</div>
            <div className="mt-1 text-[13px] text-ink-muted">
              {pinLabel(lead.property.pinned, lead.property.pinSource)}
              {lead.stage === "won" ? "" : " · this address becomes the job's address on Win"}
            </div>
          </section>
        </div>

        <div className="flex min-w-0 flex-[1_1_26rem] flex-col gap-4">
          <LeadEstimateCard
            summary={estimate}
            leadId={lead.id}
            open={open}
            templates={templates}
            busy={busy}
            message={result?.intent === "start-estimate" ? result : null}
            onSend={send === null ? null : () => { setSending(true); }}
          />
          {card !== null && proposalUrl !== null && (
            <ProposalCard
              card={card}
              accepted={accepted}
              proposalUrl={proposalUrl}
              messagesOn={messagesOn}
              timeZone={timeZone}
              today={today}
              busy={busy}
              message={
                result !== undefined && ["proposal-withdraw", "proposal-revive", "proposal-email"].includes(result.intent)
                  ? message(result.intent)
                  : null
              }
              win={open && accepted !== null ? <WinDialog {...winProps} trigger="Win lead" triggerClassName="min-h-12 w-full" /> : null}
            />
          )}
          {send !== null && (
            <SendProposalForm
              key={send.versionId}
              open={sending}
              onClose={() => {
                setSending(false);
              }}
              defaults={send}
              messagesOn={messagesOn}
              busy={busy && navigation.formData?.get("intent") === "send-proposal"}
              error={result?.intent === "send-proposal" && result.error !== undefined ? result.error : null}
            />
          )}
          <section className={BOX}>
            <LeadPhotos leadId={lead.id} photos={photos} />
          </section>
          <section className={BOX} aria-labelledby="activity">
            <h2 id="activity" className={H2}>
              Activity
            </h2>
            <Form method="post" className="mb-3 flex flex-wrap gap-2">
              <input type="hidden" name="intent" value="note" />
              <select aria-label="Kind" name="kind" defaultValue="note" className={cn(fieldClass, "h-10 w-28")}>
                <option value="note">Note</option>
                <option value="call">Call</option>
              </select>
              <Input aria-label="Add a note or log a call" name="body" placeholder="Add a note or log a call" maxLength={2000} className="min-w-40 flex-1" />
              <Button type="submit" variant="secondary" disabled={busy}>
                Add
              </Button>
            </Form>
            {message("note")}
            <ol className="m-0 flex list-none flex-col gap-2.5 p-0 text-[14px]">
              {lead.activities.map((a) => (
                <li key={a.id} className="flex gap-3">
                  <span className={cn(KEY, "w-28 shrink-0 pt-0.5")}>{formatLeadTime(a.at, timeZone)}</span>
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {a.kind === "call" ? "Call: " : ""}
                    {a.body}
                    {a.by === null ? "" : <span className="text-ink-muted"> · {a.by}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}

function WinDialog({
  trigger = "Win · make the job",
  triggerClassName,
  busy,
  message,
  jobName,
  address,
  pinned,
  photoCount,
  noteCount,
  customerName,
  email,
  messagesOn,
  accepted,
  inPerson,
}: {
  trigger?: string;
  busy: boolean;
  message: React.ReactNode;
  jobName: string;
  address: string | null;
  pinned: boolean;
  photoCount: number;
  noteCount: number;
  customerName: string;
  email: string | null;
  messagesOn: boolean;
  /** Classes for the trigger where it sits in a card rather than the header. */
  triggerClassName?: string;
  /** "Proposal version 2 as accepted · Cabinets · Better": what Win carries when the homeowner accepted (Phase 3B). */
  accepted: string | null;
  /** Which sent proposal was agreed in person, when proposals were sent and none accepted (WinInPerson). */
  inPerson: React.ReactNode;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="accent" className={cn("panel-cut min-h-11 px-5 font-semibold", triggerClassName)}>
          {trigger}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Win {customerName}</DialogTitle>
        <DialogDescription>Makes one job in Pre-construction. Winning again never makes a second job.</DialogDescription>
        <Form method="post" className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="win" />
          <label className="flex flex-col gap-1">
            <span className={KEY}>Job name</span>
            <Input name="jobName" defaultValue={jobName} maxLength={160} required />
          </label>
          <div className={KEY}>Carried to the job</div>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[15px]">
            <li>✓ Address{pinned ? " and map pin" : ""} · {address ?? "none"}</li>
            <li>
              ✓ Customer, {photoCount === 1 ? "1 photo" : `${String(photoCount)} photos`} and {noteCount === 1 ? "1 note" : `${String(noteCount)} notes`}
            </li>
            {pinned && <li>✓ Shown on the job map</li>}
            {accepted !== null && <li>✓ {accepted}</li>}
          </ul>
          {inPerson}
          {email !== null && (
            <>
              <label className="flex min-h-11 items-center gap-2.5 border border-line-strong px-3 text-[15px]">
                <input type="checkbox" name="invite" value="on" defaultChecked />
                Invite {customerName} to the homeowner portal
              </label>
              <p className="m-0 -mt-1.5 text-[13px] text-ink-muted">
                {messagesOn ? `The invite goes to ${email}.` : "The invite is held until homeowner email is switched on in Settings · Leads."}
              </p>
            </>
          )}
          {message}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" variant="accent" disabled={busy}>
              Win and open the job
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

function ArchiveCustomerDialog({ busy, name, message }: { busy: boolean; name: string; message: React.ReactNode }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="secondary">
          Archive customer
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{`Archive ${name}`}</DialogTitle>
        <DialogDescription>
          They leave the customer lists; their leads, jobs and history stay. Restore them any time from Leads · Archived. Their open
          leads need to be won or lost first.
        </DialogDescription>
        <Form method="post" className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="archive-customer" />
          {message}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" variant="secondary" disabled={busy}>
              Archive
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteCustomerDialog({ busy, name, message }: { busy: boolean; name: string; message: React.ReactNode }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="ghost" className="text-danger">
          Delete customer for good
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{`Delete ${name} for good`}</DialogTitle>
        <DialogDescription>
          This removes the customer, their houses, their leads with notes, visits and photos, and the emails to them, and wipes their
          details from the history. It can&apos;t be undone. A customer with a job can only be archived.
        </DialogDescription>
        <Form method="post" className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="delete-customer" />
          <label className="flex flex-col gap-1">
            <span className={KEY}>{`Type ${name} to confirm`}</span>
            <Input name="confirmName" autoComplete="off" maxLength={120} required />
          </label>
          {message}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" variant="danger" disabled={busy}>
              Delete for good
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

function LoseDialog({ busy, message }: { busy: boolean; message: React.ReactNode }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" className="panel-cut min-h-11 px-5 font-semibold">
          Lose
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Mark this lead lost</DialogTitle>
        <DialogDescription>A reason helps you see what loses work. You can reopen it later.</DialogDescription>
        <Form method="post" className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="lose" />
          <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
            <legend className={cn(KEY, "mb-1.5 p-0")}>Why (required)</legend>
            {LOST_REASONS.map((r) => (
              <label key={r.value} className="flex min-h-10 items-center gap-2.5 border border-line px-3 text-[15px] has-checked:border-accent">
                <input type="radio" name="reason" value={r.value} required />
                {r.label}
              </label>
            ))}
          </fieldset>
          <Input aria-label="Note" name="note" placeholder="Note (needed for Other)" maxLength={500} />
          {message}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" variant="danger" disabled={busy}>
              Mark lost
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
