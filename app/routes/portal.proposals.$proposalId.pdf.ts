import { data, redirect } from "react-router";
import { requireArea } from "~/lib/auth/area-guard.server";
import { getFileUrl } from "~/lib/files/upload.server";
import { loadProposalForHomeowner, ProposalError } from "~/lib/proposals.server";
import type { Route } from "./+types/portal.proposals.$proposalId.pdf";

/** Download PDF: a five-minute signed link to the proposal's PDF, which only its homeowner can read (can_read_file). */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "portal");
  try {
    const view = await loadProposalForHomeowner(session, params.proposalId);
    const url = view.pdfFileId === null ? null : await getFileUrl(session, view.pdfFileId);
    if (url === null) throw data("The PDF isn't available.", { status: 404, headers: session.headers });
    session.headers.set("Cache-Control", "private, no-store");
    return redirect(url, { headers: session.headers });
  } catch (error) {
    if (error instanceof ProposalError) throw data("This proposal isn't available.", { status: 404, headers: session.headers });
    throw error;
  }
}
