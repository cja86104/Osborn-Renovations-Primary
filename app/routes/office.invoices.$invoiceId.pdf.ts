import { data, redirect } from "react-router";
import { requireArea } from "~/lib/auth/area-guard.server";
import { getFileUrl } from "~/lib/files/upload.server";
import { invoicePdf, InvoiceError } from "~/lib/invoices.server";
import type { Route } from "./+types/office.invoices.$invoiceId.pdf";

/**
 * Preview PDF and View PDF on the Payments card (owner and office only): a five-minute signed link to the PDF as sent,
 * or, for an invoice still in review, one drawn now and not stored.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const missing = () => data("The PDF isn't available.", { status: 404, headers: session.headers });
  session.headers.set("Cache-Control", "private, no-store");
  try {
    const pdf = await invoicePdf(session, params.invoiceId);
    if (pdf === null) throw missing();
    if ("bytes" in pdf) {
      session.headers.set("Content-Type", "application/pdf");
      session.headers.set("Content-Disposition", 'inline; filename="Invoice preview.pdf"');
      return new Response(new Uint8Array(pdf.bytes), { headers: session.headers });
    }
    const url = await getFileUrl(session, pdf.fileId);
    if (url === null) throw missing();
    return redirect(url, { headers: session.headers });
  } catch (error) {
    if (error instanceof InvoiceError) throw missing();
    throw error;
  }
}
