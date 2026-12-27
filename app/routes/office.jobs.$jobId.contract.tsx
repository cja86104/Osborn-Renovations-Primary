import { useCallback, useState } from "react";
import { data, Link, redirect, useActionData, useBlocker, useNavigation } from "react-router";
import { z } from "zod";
import { PrepareContractForm, type AcceptedPrice } from "~/components/contract/PrepareContractForm";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "~/components/ui/dialog";
import { requireArea } from "~/lib/auth/area-guard.server";
import { formatDate } from "~/lib/clock";
import { getCompanySettings } from "~/lib/company.server";
import { loadContractTemplate } from "~/lib/contract-template.server";
import { contractCardForJob, ContractError, priceChoices, saveContractDraft, sendContract } from "~/lib/contracts.server";
import { getJobDetail } from "~/lib/jobs.server";
import { PRICE_VIEW_LABELS } from "~/lib/proposals";
import { acceptedProposalForLead, proposalCardForLead } from "~/lib/proposals.server";
import type { Route } from "./+types/office.jobs.$jobId.contract";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Prepare contract · ${loaderData.jobName}` }];
}

const jobIdParam = z.uuid();

/** Prepare contract (Phase 4 spec §7): a draft, a revision of one out for signing, or one withdrawn. Owner and office. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const notFound = () => data("Job not found", { status: 404, headers: session.headers });
  const jobId = jobIdParam.safeParse(params.jobId);
  if (!jobId.success) throw notFound();
  const job = await getJobDetail(session, jobId.data);
  // Contracts are for jobs won from a lead; one made by hand has none.
  if (job?.lead == null) throw notFound();
  const [card, settings, template, proposal, agreed] = await Promise.all([
    contractCardForJob(session, job.id),
    getCompanySettings(session),
    loadContractTemplate(session),
    proposalCardForLead(session, job.lead.id),
    acceptedProposalForLead(session, job.lead.id),
  ]);
  if (card === null) throw notFound();
  const status = card.contract?.status;
  if (status === "signed" || status === "executed" || status === "cancelled") throw redirect(`/office/jobs/${job.id}`, { headers: session.headers });
  const choices = await priceChoices(session, card);
  let accepted: AcceptedPrice | null = null;
  if (card.proposal !== null && agreed !== null) {
    const day = formatDate(new Date(agreed.acceptedAt), settings.timezone);
    const inPerson = agreed.kind === "in_person";
    const by = inPerson ? (proposal?.acceptance?.acceptedByName ?? null) : (proposal?.acceptance?.typedName ?? null);
    accepted = {
      pdfHref: `/office/proposals/${card.proposal.id}/pdf`,
      when: `${inPerson ? "Agreed" : "Accepted"} ${day.replace(/, \d{4}$/, "")}`,
      how: inPerson ? `Agreed in person${by === null ? "" : `, recorded by ${by}`}.` : `Accepted in the portal${by === null ? "" : ` by ${by}`}.`,
      scope: `Version ${String(agreed.versionNumber)}${agreed.picksText === "" ? "" : ` · ${agreed.picksText}`}`,
      priceView: PRICE_VIEW_LABELS[card.proposal.priceView],
    };
  }
  return data(
    {
      jobId: job.id,
      jobName: job.name,
      leadPath: `/office/leads/${job.lead.id}`,
      card,
      choices,
      accepted,
      insurer: card.insuranceSet ? `${settings.insurer_name ?? ""} · policy ${settings.insurer_policy_number ?? ""}` : null,
      templateNumber: template.number,
    },
    { headers: session.headers },
  );
}

type Result = { ok?: string; error?: string };

export async function action({ request, params }: Route.ActionArgs) {
  const session = await requireArea(request, "office");
  const reply = (result: Result, status = 200) => data(result, { status, headers: session.headers });
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent !== "save" && intent !== "send") return reply({ error: "Something went wrong. Please try again." }, 400);
  try {
    const contractId = await saveContractDraft(session, params.jobId, form.get("draft"));
    if (intent === "save") return reply({ ok: "Draft saved." });
    await sendContract(session, contractId);
  } catch (error) {
    if (error instanceof ContractError) return reply({ error: error.message }, 409);
    throw error;
  }
  throw redirect(`/office/jobs/${params.jobId}?contract=sent`, { headers: session.headers });
}

export default function PrepareContract({ loaderData }: Route.ComponentProps) {
  const { jobId, jobName, leadPath, card, choices, accepted, insurer, templateNumber } = loaderData;
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const [dirty, setDirty] = useState(false);
  const onDirty = useCallback((next: boolean) => {
    setDirty(next);
  }, []);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  const customer = card.customer?.name ?? null;
  const jobPath = `/office/jobs/${jobId}`;
  return (
    <>
      <PrepareContractForm
        key={jobId}
        card={card}
        choices={choices}
        accepted={accepted}
        insurer={insurer}
        templateNumber={templateNumber}
        leadPath={leadPath}
        busy={busy}
        onDirty={onDirty}
        message={
          result?.error !== undefined ? <FormMessage tone="error">{result.error}</FormMessage> : result?.ok !== undefined && !dirty ? <FormMessage tone="info">{result.ok}</FormMessage> : null
        }
        heading={
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <nav aria-label="Breadcrumb" className="hud truncate text-[10px] text-ink-muted lg:text-[11px]">
                <span className="hidden lg:inline">
                  <Link to="/office" className="text-ink-muted hover:text-accent">
                    Job map
                  </Link>
                  <span aria-hidden="true"> › </span>
                </span>
                <Link to={jobPath} className="text-ink-muted hover:text-accent">
                  {jobName}
                  {customer !== null && ` · ${customer}`}
                </Link>
              </nav>
              <h1 className="m-0 font-heading text-[22px] leading-tight font-medium italic lg:text-[32px]">Prepare contract</h1>
            </div>
            <Link to={jobPath} aria-label="Close" className="flex size-11 shrink-0 items-center justify-center border border-line-strong text-accent hover:border-accent lg:hidden">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </Link>
          </div>
        }
      />
      <Dialog
        open={blocker.state === "blocked"}
        onOpenChange={(isOpen) => {
          if (!isOpen && blocker.state === "blocked") blocker.reset();
        }}
      >
        <DialogContent>
          <DialogTitle>Leave without saving?</DialogTitle>
          <DialogDescription>Your changes to this contract aren&apos;t saved yet.</DialogDescription>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                if (blocker.state === "blocked") blocker.reset();
              }}
            >
              Stay
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => {
                if (blocker.state === "blocked") blocker.proceed();
              }}
            >
              Leave
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
