import { data, redirect } from "react-router";
import { requireArea } from "~/lib/auth/area-guard.server";
import { getFileUrl } from "~/lib/files/upload.server";
import { invoiceForHomeowner } from "~/lib/invoices.server";
import type { Route } from "./+types/portal.invoices.$invoiceId.pdf";

/** Download invoice: a five-minute signed link to the PDF as sent. Only the homeowners who signed can read it. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "portal");
  const missing = () => data("The PDF isn't available.", { status: 404, headers: session.headers });
  const invoice = await invoiceForHomeowner(session, params.invoiceId);
  if (invoice === null || invoice.pdfFileId === null) throw missing();
  const url = await getFileUrl(session, invoice.pdfFileId);
  if (url === null) throw missing();
  session.headers.set("Cache-Control", "private, no-store");
  return redirect(url, { headers: session.headers });
}
