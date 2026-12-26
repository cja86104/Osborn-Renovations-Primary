import { data, useActionData, useNavigation } from "react-router";
import { ContractReview } from "~/components/contract/ContractReview";
import { ContractState } from "~/components/contract/ContractStates";
import { FormMessage } from "~/components/shell/AuthFrame";
import { requireArea } from "~/lib/auth/area-guard.server";
import { getBrand } from "~/lib/brand.server";
import type { SignerContract } from "~/lib/contracts";
import { ContractError, contractForPage, loadContractForSigner, recordContractOpen, signContract, type SignResult } from "~/lib/contracts.server";
import type { Route } from "./+types/portal.contracts.$contractId";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData.contract.view.title} · contract` }];
}

/** Waiting for this person: their request is open, on the current revision, of a contract still out for signing. */
function awaitsSignature(c: SignerContract): boolean {
  return c.current && c.contractStatus === "sent" && c.request.status === "pending";
}

const contractPath = (contractId: string, requestId: string) => `/portal/contracts/${contractId}?request=${requestId}`;

/**
 * A homeowner's contract (Phase 4 spec §8): review, initial and sign it, then see where it stands. The address may
 * name the request it is about (a signing link does); without one it is their request on the current revision.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "portal");
  const unavailable = () => data("This contract isn't available.", { status: 404, headers: session.headers });
  let contract: SignerContract | null;
  try {
    contract = await contractForPage(session, params.contractId, new URL(request.url).searchParams.get("request"));
  } catch (error) {
    if (error instanceof ContractError) throw unavailable();
    throw error;
  }
  if (contract === null) throw unavailable();
  const [brand, newer] = await Promise.all([
    getBrand(session.supabase),
    contract.newerRequestId === null ? null : loadContractForSigner(session, contract.newerRequestId),
    awaitsSignature(contract) ? recordContractOpen(session, contract.request.id) : null,
  ]);
  if (brand === null) throw data("The company isn't set up yet.", { status: 503, headers: session.headers });
  return data(
    {
      contract,
      company: { name: brand.name, phone: brand.phone, timeZone: brand.timeZone },
      newer: newer === null ? null : { href: contractPath(newer.contractId, newer.request.id), sentAt: newer.view.sentAt },
    },
    { headers: session.headers },
  );
}

type ActionResult = { error?: string; result?: SignResult };

export async function action({ request, params }: Route.ActionArgs) {
  const session = await requireArea(request, "portal");
  const reply = (body: ActionResult, status = 200) => data(body, { status, headers: session.headers });
  const form = await request.formData();
  if (form.get("intent") !== "sign") return reply({ error: "Something went wrong. Please try again." }, 400);
  try {
    const contract = await contractForPage(session, params.contractId, new URL(request.url).searchParams.get("request"));
    if (contract === null) return reply({ error: "This contract isn't available." }, 404);
    const result = await signContract(
      session,
      contract.request.id,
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
    return reply({ result });
  } catch (error) {
    if (error instanceof ContractError) return reply({ error: error.message }, 400);
    throw error;
  }
}

export default function HomeownerContract({ loaderData }: Route.ComponentProps) {
  const { contract, company, newer } = loaderData;
  const actionData = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const canSign = awaitsSignature(contract);
  const error = actionData?.error ?? (actionData?.result?.ok === false ? actionData.result.message : null);
  const pdf = (copy: "sent" | "signed") => `/portal/contracts/${contract.contractId}/pdf?copy=${copy}&request=${contract.request.id}`;
  return (
    <>
      {error !== null && !canSign && (
        <div className="mb-4">
          <FormMessage tone="error">{error}</FormMessage>
        </div>
      )}
      <ContractReview
        key={contract.request.id}
        contract={contract}
        companyName={company.name}
        timeZone={company.timeZone}
        canSign={canSign}
        busy={busy}
        error={error}
        pdfHref={pdf("sent")}
        state={<ContractState contract={contract} companyName={company.name} phone={company.phone} timeZone={company.timeZone} pdfHref={pdf} newer={newer} />}
      />
    </>
  );
}
