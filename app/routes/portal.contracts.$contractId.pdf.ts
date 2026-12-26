import { data, redirect } from "react-router";
import { requireArea } from "~/lib/auth/area-guard.server";
import { ContractError, contractForPage } from "~/lib/contracts.server";
import { getFileUrl } from "~/lib/files/upload.server";
import type { Route } from "./+types/portal.contracts.$contractId.pdf";

/**
 * Download PDF: a five-minute signed link to the contract as sent, or with `copy=signed` to the one signed by
 * everyone. Only its signers can read either (can_read_file).
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "portal");
  const search = new URL(request.url).searchParams;
  const missing = () => data("The PDF isn't available.", { status: 404, headers: session.headers });
  try {
    const contract = await contractForPage(session, params.contractId, search.get("request"));
    const fileId = contract === null ? null : search.get("copy") === "signed" ? contract.executedPdfFileId : contract.sentPdfFileId;
    const url = fileId === null ? null : await getFileUrl(session, fileId);
    if (url === null) throw missing();
    session.headers.set("Cache-Control", "private, no-store");
    return redirect(url, { headers: session.headers });
  } catch (error) {
    if (error instanceof ContractError) throw missing();
    throw error;
  }
}
