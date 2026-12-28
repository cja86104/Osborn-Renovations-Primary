/**
 * PDFs the server makes and stores itself (executed contracts, invoices): stored with the secret key, since the cron
 * that may be making one has nobody signed in, and removed again when nothing came of them.
 */
import { createHash, randomUUID } from "node:crypto";
import type { AppSupabaseClient } from "~/lib/supabase/server.server";
import type { DocumentKind } from "./upload.server";

const BUCKET = "private-files";

export type StoredPdf = { fileId: string; path: string; sha256: string };

export const sha256Of = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export type RemovePdfPorts = {
  inUse(fileId: string): Promise<boolean>;
  removeObject(path: string): Promise<void>;
  forget(fileId: string): Promise<void>;
};

/** Removes a PDF nothing came of: the stored file, then its record. One a document holds is never touched. */
export async function removePdfWith(ports: RemovePdfPorts, pdf: Pick<StoredPdf, "fileId" | "path">): Promise<void> {
  if (await ports.inUse(pdf.fileId)) return;
  await ports.removeObject(pdf.path);
  await ports.forget(pdf.fileId);
}

/** `what` names the document in errors ("contract", "invoice"); `inUse` says whether one holds this file. */
export function removeUnusedPdf(
  admin: AppSupabaseClient,
  pdf: Pick<StoredPdf, "fileId" | "path">,
  what: string,
  inUse: (fileId: string) => Promise<boolean>,
): Promise<void> {
  return removePdfWith(
    {
      inUse,
      async removeObject(path) {
        const { error } = await admin.storage.from(BUCKET).remove([path]);
        if (error !== null) throw new Error(`remove the ${what} PDF: ${error.message}`);
      },
      async forget(fileId) {
        const { error } = await admin.from("files").delete().eq("id", fileId);
        if (error !== null) throw new Error(`remove the ${what} PDF's record: ${error.message}`);
      },
    },
    pdf,
  );
}

/** Stores a priced PDF for named people only; on any failure what was stored is removed again. */
export async function storePdfAsServer(
  admin: AppSupabaseClient,
  pdfFile: { bytes: Uint8Array; originalName: string; kind: DocumentKind; what: string },
  inUse: (fileId: string) => Promise<boolean>,
): Promise<StoredPdf> {
  const { bytes, originalName, kind, what } = pdfFile;
  const fileId = randomUUID();
  const pdf: StoredPdf = { fileId, path: `${fileId}/original`, sha256: sha256Of(bytes) };
  const row = await admin.from("files").insert({
    id: fileId,
    bucket: BUCKET,
    path: pdf.path,
    variant: "original",
    audience: "named_users",
    status: "pending",
    mime_type: "application/pdf",
    byte_size: bytes.length,
    sha256: pdf.sha256,
    original_name: originalName,
    document_kind: kind,
  });
  if (row.error !== null) throw new Error(`record the ${what} PDF: ${row.error.message}`);
  try {
    const stored = await admin.storage.from(BUCKET).upload(pdf.path, bytes, { contentType: "application/pdf", upsert: false });
    if (stored.error !== null) throw new Error(`store the ${what} PDF: ${stored.error.message}`);
    const ready = await admin.from("files").update({ status: "ready" }).eq("id", fileId).select("id");
    if (ready.error !== null) throw new Error(`finish the ${what} PDF: ${ready.error.message}`);
    if (ready.data.length !== 1) throw new Error(`finish the ${what} PDF: its record was gone`);
    return pdf;
  } catch (error) {
    return cleanUpAfter(error, `The ${what} PDF wasn't stored, and what was stored couldn't be removed.`, () => removeUnusedPdf(admin, pdf, what, inUse));
  }
}

/** Runs the clean-up after a failure and rethrows it; when that fails too, both are raised together. */
export async function cleanUpAfter(failure: unknown, message: string, cleanUp: () => Promise<void>): Promise<never> {
  try {
    await cleanUp();
  } catch (cleanup) {
    throw new AggregateError([failure, cleanup], message, { cause: cleanup });
  }
  throw failure;
}

/** "Invoice 1004 - Cabinets installed.pdf": a long title is cut, never the kind. */
export const pdfName = (kind: string, title: string) => `${kind} - ${Array.from(title).slice(0, 200).join("")}.pdf`;
