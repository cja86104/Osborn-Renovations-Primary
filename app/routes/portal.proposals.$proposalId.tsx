import { useEffect, useState } from "react";
import { data, Link, useActionData, useNavigation } from "react-router";
import { FormMessage } from "~/components/shell/AuthFrame";
import { AcceptForm, AnswerForm, ProposalSummary } from "~/components/proposal/ProposalActions";
import { ProposalSections } from "~/components/proposal/ProposalSections";
import { requireArea } from "~/lib/auth/area-guard.server";
import { formatCents } from "~/lib/money";
import { defaultPicks, pickedTotalCents, REFUSAL_MESSAGES, type ProposalView } from "~/lib/proposals";
import {
  acceptProposal,
  askProposalQuestion,
  declineProposal,
  loadProposalForHomeowner,
  ProposalError,
  recordProposalOpen,
  type HomeownerResult,
} from "~/lib/proposals.server";
import type { Route } from "./+types/portal.proposals.$proposalId";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData.view.title }];
}

function companyDate(day: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(`${day}T12:00:00Z`));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "portal");
  let view: ProposalView;
  try {
    view = await loadProposalForHomeowner(session, params.proposalId);
  } catch (error) {
    if (error instanceof ProposalError) throw data("This proposal isn't available.", { status: 404, headers: session.headers });
    throw error;
  }
  if (view.status === "open" && !view.expired) await recordProposalOpen(session, view.id);
  return data({ view }, { headers: session.headers });
}

type ActionResult = { error?: string; result?: HomeownerResult; sent?: "question" };

export async function action({ request, params }: Route.ActionArgs) {
  const session = await requireArea(request, "portal");
  const form = await request.formData();
  const reply = (body: ActionResult, status = 200) => data(body, { status, headers: session.headers });
  try {
    switch (form.get("intent")) {
      case "accept":
        return reply({
          result: await acceptProposal(session, params.proposalId, { picks: form.get("picks"), totalCents: form.get("totalCents"), typedName: form.get("typedName") }, request),
        });
      case "decline":
        return reply({ result: await declineProposal(session, params.proposalId, { reason: form.get("reason") }) });
      case "ask": {
        const result = await askProposalQuestion(session, params.proposalId, { question: form.get("question") });
        return reply(result.ok ? { result, sent: "question" } : { result });
      }
      default:
        return reply({ error: "Something went wrong. Please try again." }, 400);
    }
  } catch (error) {
    if (error instanceof ProposalError) return reply({ error: error.message }, 400);
    throw error;
  }
}

function StateNotice({ view }: { view: ProposalView }) {
  if (view.status === "accepted" && view.acceptance !== null) {
    const a = view.acceptance;
    return (
      <section className="panel-cut flex flex-col gap-2 border border-accent bg-surface/90 p-4" aria-labelledby="accepted-heading">
        <div className="flex items-center gap-2.5">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-accent" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path d="m7 12 3.5 3.5L17 9" />
          </svg>
          <h2 id="accepted-heading" className="m-0 font-heading text-2xl font-semibold text-ink">
            Accepted
          </h2>
        </div>
        <span className="tabular font-hud text-[13px] text-ink-muted">
          {new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date(a.acceptedAt))}
          {a.typedName !== null && ` · ${a.typedName}`}
        </span>
        <span className="tabular font-hud text-2xl font-semibold text-ink">{formatCents(a.totalCents)}</span>
        <p className="m-0 text-sm text-ink-muted">Thank you. We&apos;ll be in touch about the contract.</p>
      </section>
    );
  }
  const notice =
    view.status === "replaced"
      ? REFUSAL_MESSAGES.replaced
      : view.status === "withdrawn"
        ? "This proposal was withdrawn. Questions? Reply to our email or call the office."
        : view.status === "declined"
          ? "You declined this proposal. You can still ask us a question."
          : view.expired
            ? REFUSAL_MESSAGES.expired
            : null;
  if (notice === null) return null;
  return (
    <div className="flex flex-col gap-1 border border-line bg-surface/90 p-3" role="status">
      <span className="hud text-[10px] text-accent">
        {view.status === "replaced" ? "Replaced" : view.status === "withdrawn" ? "Withdrawn" : view.status === "declined" ? "Declined" : `Expired ${companyDate(view.expiresOn)}`}
      </span>
      <span className="text-[15px] text-ink">{notice}</span>
      {view.status === "replaced" && view.newerProposalId !== null && (
        <Link to={`/portal/proposals/${view.newerProposalId}`} className="text-[15px] text-accent">
          Open the newer proposal
        </Link>
      )}
    </div>
  );
}

export default function HomeownerProposal({ loaderData }: Route.ComponentProps) {
  const { view } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const [picks, setPicks] = useState<Record<string, string>>(() => view.acceptance?.picks ?? defaultPicks(view));
  const [step, setStep] = useState<"review" | "accept" | "ask" | "decline">("review");
  // Choices and these buttons work only once React runs in the browser; until then a tap would be lost.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(true);
  }, []);
  const open = view.status === "open" && !view.expired;
  const canAsk = view.status !== "replaced" && view.status !== "withdrawn";
  const total = pickedTotalCents(view, picks);
  const refused = actionData?.result !== undefined && !actionData.result.ok ? actionData.result.message : null;
  const pdfHref = view.pdfFileId === null ? null : `/portal/proposals/${view.id}/pdf`;

  if (step === "accept" && open && total !== null) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
        {actionData?.error !== undefined && <FormMessage tone="error">{actionData.error}</FormMessage>}
        <AcceptForm
          view={view}
          picks={picks}
          totalCents={total}
          busy={busy}
          onBack={() => {
            setStep("review");
          }}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <span className="hud text-[11px] text-accent">
          Proposal · Version {view.versionNumber}
          {view.priceView === "line_items" && " · Itemized"}
        </span>
        <h1 className="m-0 font-heading text-4xl leading-tight font-semibold text-ink lg:text-6xl">{view.title}</h1>
        <span className="text-[15px] text-ink-muted">
          For {view.customerName}
          {view.address !== null && ` · ${view.address}`}
        </span>
        <span className="tabular font-hud text-xs text-ink-muted">Expires {companyDate(view.expiresOn)}</span>
      </div>
      {actionData?.error !== undefined && <FormMessage tone="error">{actionData.error}</FormMessage>}
      {refused !== null && <FormMessage tone="error">{refused}</FormMessage>}
      {actionData?.sent === "question" && <FormMessage tone="info">Your question was sent. The office will be in touch.</FormMessage>}
      <StateNotice view={view} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          {open && <p className="m-0 text-[15px] text-ink">Pick one option in each section. Our recommendation is marked, and your total updates as you choose.</p>}
          <ProposalSections
            view={view}
            picks={picks}
            locked={!open}
            ready={ready}
            onPick={(sectionId, optionId) => {
              setPicks((p) => ({ ...p, [sectionId]: optionId }));
            }}
          />
          <dl className="m-0 grid grid-cols-[minmax(0,1fr)] gap-3 border-t border-line pt-3 lg:grid-cols-3">
            {view.paymentSchedule !== null && (
              <div className="flex flex-col gap-1">
                <dt className="hud text-[10px] text-ink-muted">Payment schedule</dt>
                <dd className="m-0 text-[15px] whitespace-pre-line text-ink">{view.paymentSchedule}</dd>
              </div>
            )}
            {view.timing !== null && (
              <div className="flex flex-col gap-1">
                <dt className="hud text-[10px] text-ink-muted">Approximate start and length</dt>
                <dd className="m-0 text-[15px] whitespace-pre-line text-ink">{view.timing}</dd>
              </div>
            )}
            {view.exclusions !== null && (
              <div className="flex flex-col gap-1">
                <dt className="hud text-[10px] text-ink-muted">Not included</dt>
                <dd className="m-0 text-[15px] whitespace-pre-line text-ink">{view.exclusions}</dd>
              </div>
            )}
          </dl>
          {view.notes !== null && <p className="m-0 text-[15px] whitespace-pre-line text-ink">{view.notes}</p>}
          {(view.warrantyTerms !== null || view.paymentTerms !== null) && (
            <details className="border-y border-line">
              <summary className="flex min-h-11 cursor-pointer items-center text-[15px] text-ink">Warranty and payment terms</summary>
              <div className="flex flex-col gap-3 pb-3">
                {view.warrantyTerms !== null && (
                  <div>
                    <h3 className="hud m-0 text-[10px] text-ink-muted">Warranty</h3>
                    <p className="m-0 text-[15px] whitespace-pre-line text-ink">{view.warrantyTerms}</p>
                  </div>
                )}
                {view.paymentTerms !== null && (
                  <div>
                    <h3 className="hud m-0 text-[10px] text-ink-muted">Payment terms</h3>
                    <p className="m-0 text-[15px] whitespace-pre-line text-ink">{view.paymentTerms}</p>
                  </div>
                )}
              </div>
            </details>
          )}
          {view.identifiers.length > 0 && <p className="m-0 text-xs text-ink-muted">{view.identifiers.map((i) => `${i.label} ${i.value}`).join(" · ")}</p>}
          {(step === "ask" || step === "decline") && (
            <AnswerForm
              kind={step}
              busy={busy}
              onCancel={() => {
                setStep("review");
              }}
            />
          )}
          {!open && canAsk && step === "review" && (
            <button type="button" className="self-start text-[15px] text-accent disabled:opacity-60" disabled={!ready} onClick={() => {
              setStep("ask");
            }}>
              Ask a question
            </button>
          )}
        </div>
        <ProposalSummary
          view={view}
          picks={picks}
          totalCents={open ? total : (view.acceptance?.totalCents ?? total)}
          canAnswer={open}
          pdfHref={pdfHref}
          ready={ready}
          onAccept={() => {
            setStep("accept");
          }}
          onAsk={() => {
            setStep("ask");
          }}
          onDecline={() => {
            setStep("decline");
          }}
        />
      </div>
    </div>
  );
}
