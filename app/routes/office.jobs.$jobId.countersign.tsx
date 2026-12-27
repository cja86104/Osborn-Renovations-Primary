import { data, Link, redirect, useActionData, useNavigation } from "react-router";
import { ContractReview } from "~/components/contract/ContractReview";
import { requireArea } from "~/lib/auth/area-guard.server";
import type { RequiredSession } from "~/lib/auth/session.server";
import { getBrand } from "~/lib/brand.server";
import type { SignerContract } from "~/lib/contracts";
import { contractCardForJob, ContractError, loadContractForSigner, signContract } from "~/lib/contracts.server";
import { normalizeId } from "~/lib/ids";
import type { Route } from "./+types/office.jobs.$jobId.countersign";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Countersign · ${loaderData.contract.view.title}` }];
}

/** The contract an owner can countersign now: out for signing, every homeowner signed. Null otherwise. */
async function readyToCountersign(session: RequiredSession, jobId: string): Promise<{ contract: SignerContract; revisionId: string } | null> {
  if (session.user.role !== "owner" || normalizeId(jobId) === null) return null;
  const card = await contractCardForJob(session, jobId);
  const contract = card?.contract ?? null;
  if (contract?.status !== "sent" || contract.signers.some((s) => s.role === "homeowner" && s.status !== "signed")) return null;
  const request = contract.signers.find((s) => s.role === "owner");
  if (request === undefined || contract.revision === null) return null;
  return { contract: await loadContractForSigner(session, request.requestId), revisionId: contract.revision.id };
}

/**
 * Review and countersign (Phase 4 spec §7, §9): the homeowners' review-and-sign screen, for an owner once every
 * homeowner has signed. Anyone else, or any other time, goes to the job.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const jobPath = `/office/jobs/${params.jobId}`;
  let ready: Awaited<ReturnType<typeof readyToCountersign>>;
  try {
    ready = await readyToCountersign(session, params.jobId);
  } catch (error) {
    if (!(error instanceof ContractError)) throw error;
    ready = null;
  }
  if (ready === null) throw redirect(jobPath, { headers: session.headers });
  const brand = await getBrand(session.supabase);
  if (brand === null) throw data("The company isn't set up yet.", { status: 503, headers: session.headers });
  return data(
    {
      contract: ready.contract,
      company: { name: brand.name, timeZone: brand.timeZone },
      me: session.user.displayName,
      jobPath,
      pdfHref: `/office/contracts/${ready.revisionId}/pdf?copy=sent`,
    },
    { headers: session.headers },
  );
}

type Result = { error: string };

export async function action({ request, params }: Route.ActionArgs) {
  const session = await requireArea(request, "office");
  const reply = (error: string, status: number) => data<Result>({ error }, { status, headers: session.headers });
  const toJob = (notice: string) => redirect(`/office/jobs/${params.jobId}?contract=${notice}`, { headers: session.headers });
  const form = await request.formData();
  if (form.get("intent") !== "sign") return reply("Something went wrong. Please try again.", 400);
  try {
    const ready = await readyToCountersign(session, params.jobId);
    // Revised, withdrawn or already countersigned while this page was open: the job's card shows where it stands.
    if (ready === null) return toJob("moved");
    const result = await signContract(
      session,
      ready.contract.request.id,
      {
        agreed: form.get("agreed"),
        sha256: form.get("sha256"),
        method: form.get("method"),
        typedName: form.get("typedName"),
        drawing: form.get("drawing"),
        initials: form.get("initials"),
      },
      request,
    );
    return toJob(result.ok ? "signed" : "moved");
  } catch (error) {
    if (error instanceof ContractError) return reply(error.message, 409);
    throw error;
  }
}

export default function Countersign({ loaderData }: Route.ComponentProps) {
  const { contract, company, me, jobPath, pdfHref } = loaderData;
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  return (
    <div className="flex flex-col gap-3">
      <Link to={jobPath} className="inline-flex min-h-11 items-center self-start text-sm text-accent underline underline-offset-4">
        Back to the job
      </Link>
      <ContractReview
        key={contract.request.id}
        contract={contract}
        companyName={company.name}
        timeZone={company.timeZone}
        signerName={me}
        canSign
        busy={busy}
        error={result?.error ?? null}
        pdfHref={pdfHref}
        state={null}
      />
    </div>
  );
}
