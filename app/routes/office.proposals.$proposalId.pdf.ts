import { data, redirect } from "react-router";
import { requireArea } from "~/lib/auth/area-guard.server";
import { getFileUrl } from "~/lib/files/upload.server";
import { ProposalError, proposalPdfFileId } from "~/lib/proposals.server";
import type { Route } from "./+types/office.proposals.$proposalId.pdf";

/** View PDF on the Proposal card: a five-minute signed link to the sent proposal's PDF (owner and office only). */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  try {
    const fileId = await proposalPdfFileId(session, params.proposalId);
    const url = fileId === null ? null : await getFileUrl(session, fileId);
    if (url === null) throw data("The PDF isn't available.", { status: 404, headers: session.headers });
    session.headers.set("Cache-Control", "private, no-store");
    return redirect(url, { headers: session.headers });
  } catch (error) {
    if (error instanceof ProposalError) throw data("This proposal isn't available.", { status: 404, headers: session.headers });
    throw error;
  }
}
