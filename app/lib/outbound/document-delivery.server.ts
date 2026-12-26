import { createHash } from "node:crypto";
import type { AppSupabaseClient } from "~/lib/supabase/server.server";

/** An email that no retry can fix (its file is gone or isn't the one that was signed): failed at once, never sent. */
export class UnsendableError extends Error {
  override name = "UnsendableError";
}

export type ExecutedCopy = { contractId: string; signerName: string; content: Uint8Array };

/**
 * The executed contract one delivery sends: the stored PDF, checked against the fingerprint recorded when the contract
 * was executed, so every try and every resend carries the same file.
 */
export async function loadExecutedCopy(admin: AppSupabaseClient, deliveryId: string): Promise<ExecutedCopy> {
  const delivery = await admin
    .from("document_deliveries")
    .select("document_id, file_id, file_sha256, recipient_email")
    .eq("id", deliveryId)
    .eq("document_kind", "contract")
    .maybeSingle();
  if (delivery.error !== null) throw delivery.error;
  if (delivery.data === null) throw new UnsendableError("The delivery record is gone.");
  const { document_id: revisionId, file_id: fileId, file_sha256: sha256, recipient_email: email } = delivery.data;
  if (fileId === null) throw new UnsendableError("The signed contract's file is gone.");

  const [revision, signer, file] = await Promise.all([
    admin.from("contract_revisions").select("contract_id").eq("id", revisionId).maybeSingle(),
    admin
      .from("signing_requests")
      .select("signer_name")
      .eq("document_kind", "contract")
      .eq("document_id", revisionId)
      .eq("signer_role", "homeowner")
      .eq("signer_email", email)
      .maybeSingle(),
    admin.from("files").select("bucket, path").eq("id", fileId).eq("status", "ready").maybeSingle(),
  ]);
  if (revision.error !== null) throw revision.error;
  if (signer.error !== null) throw signer.error;
  if (file.error !== null) throw file.error;
  const signerName = signer.data?.signer_name ?? null;
  if (revision.data === null || signerName === null) throw new UnsendableError("The signed contract's record is gone.");
  if (file.data === null) throw new UnsendableError("The signed contract's file is gone.");

  const stored = await admin.storage.from(file.data.bucket).download(file.data.path);
  if (stored.error !== null) throw new Error("Couldn't read the signed contract's file.", { cause: stored.error });
  const content = new Uint8Array(await stored.data.arrayBuffer());
  if (createHash("sha256").update(content).digest("hex") !== sha256) {
    throw new UnsendableError("The signed contract's file doesn't match its fingerprint.");
  }
  return { contractId: revision.data.contract_id, signerName, content };
}

/** One try: `sent`, `retry` (still queued, another try is coming) or `failed` (no more tries). */
export type DeliveryOutcome = { result: "sent" } | { result: "retry" | "failed"; error: string };

/**
 * Records one try on a delivery and reads the change back; false when there was no row to change. A delivery that was
 * sent never goes back to queued or failed.
 */
export async function recordDelivery(admin: AppSupabaseClient, deliveryId: string, outcome: DeliveryOutcome): Promise<boolean> {
  const current = await admin.from("document_deliveries").select("attempts").eq("id", deliveryId).maybeSingle();
  if (current.error !== null) throw current.error;
  if (current.data === null) return false;
  const sent = outcome.result === "sent";
  const updated = await admin
    .from("document_deliveries")
    .update({
      status: outcome.result === "retry" ? "queued" : outcome.result,
      attempts: current.data.attempts + 1,
      last_error: sent ? null : outcome.error,
      updated_at: new Date().toISOString(),
    })
    .eq("id", deliveryId)
    .neq("status", "sent")
    .select("id");
  if (updated.error !== null) throw updated.error;
  return updated.data.length === 1;
}
