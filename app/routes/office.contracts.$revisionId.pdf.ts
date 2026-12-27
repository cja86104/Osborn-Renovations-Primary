import { data, redirect } from "react-router";
import { requireArea } from "~/lib/auth/area-guard.server";
import { ContractError, contractPdfFileId } from "~/lib/contracts.server";
import { getFileUrl } from "~/lib/files/upload.server";
import type { Route } from "./+types/office.contracts.$revisionId.pdf";

/**
 * View PDF on the Contract card: a five-minute signed link to the revision as sent, or with `copy=signed` to the one
 * signed by everyone (owner and office only).
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const missing = () => data("The PDF isn't available.", { status: 404, headers: session.headers });
  try {
    const fileId = await contractPdfFileId(session, params.revisionId, new URL(request.url).searchParams.get("copy") === "signed" ? "signed" : "sent");
    const url = fileId === null ? null : await getFileUrl(session, fileId);
    if (url === null) throw missing();
    session.headers.set("Cache-Control", "private, no-store");
    return redirect(url, { headers: session.headers });
  } catch (error) {
    if (error instanceof ContractError) throw missing();
    throw error;
  }
}
