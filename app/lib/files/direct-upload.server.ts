import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { ServerCtx } from "~/lib/auth/session.server";
import type { AppSupabaseClient } from "~/lib/supabase/server.server";
import { makeImageDerivatives, type ImageDerivative } from "./derivatives.server";
import { detectAllowedType, MAX_UPLOAD_BYTES } from "./file-type.server";
import { UploadError } from "./upload.server";

/**
 * Lead photos go from the phone straight to storage (Phase 2 spec §8), so a 25 MB photo never passes through a
 * function's 4.5 MB request limit. The server (1) records a pending file with the declared size and hash and signs
 * an upload for its path, (2) the browser uploads the bytes there, (3) the server checks the stored bytes against
 * what was declared, makes the EXIF-free derivatives and marks it ready. Photos are owner and office only ('office').
 * The photo of a check goes the same way, straight onto its job (Phase 5A Task 7).
 */
export const signUploadSchema = z.object({
  to: z.union([z.strictObject({ leadId: z.uuid() }), z.strictObject({ jobId: z.uuid() })]),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  byteSize: z.number().int().min(1).max(MAX_UPLOAD_BYTES),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  originalName: z.string().max(255).nullish(),
});
export type SignUploadInput = z.infer<typeof signUploadSchema>;

const BUCKET = "private-files";

export async function startLeadPhotoUpload(ctx: ServerCtx, input: SignUploadInput): Promise<{ fileId: string; signedUrl: string }> {
  if (ctx.user.role !== "owner" && ctx.user.role !== "office") throw new UploadError("not_allowed", "Only owner or office can add photos.");
  const fileId = randomUUID();
  const path = `${fileId}/original`;
  const leadId = "leadId" in input.to ? input.to.leadId : null;
  // A photo added after Win belongs to the job too (final review #5).
  const jobs = ctx.supabase.from("jobs").select("id");
  const job = await ("leadId" in input.to ? jobs.eq("lead_id", input.to.leadId) : jobs.eq("id", input.to.jobId)).maybeSingle();
  if (job.error !== null) throw job.error;
  if (leadId === null && job.data === null) throw new UploadError("not_allowed", "You can't add photos to this job.");
  const row = await ctx.supabase.from("files").insert({
    id: fileId,
    bucket: BUCKET,
    path,
    lead_id: leadId,
    job_id: job.data?.id ?? null,
    variant: "original",
    audience: "office",
    status: "pending",
    mime_type: input.mimeType,
    byte_size: input.byteSize,
    sha256: input.sha256,
    original_name: input.originalName ?? null,
    uploaded_by: ctx.user.id,
  });
  if (row.error !== null) throw new UploadError("not_allowed", "You can't add photos here.", row.error);
  const signed = await ctx.supabase.storage.from(BUCKET).createSignedUploadUrl(path);
  if (signed.error !== null) throw new UploadError("storage_failed", "The photo couldn't be stored. Please try again.", signed.error);
  return { fileId, signedUrl: signed.data.signedUrl };
}

/** Removes a pending lead photo that failed its check: the stored object, then the record. */
async function discardPending(admin: AppSupabaseClient, fileId: string, path: string): Promise<void> {
  const removed = await admin.storage.from(BUCKET).remove([path]);
  if (removed.error !== null) throw removed.error;
  const deleted = await admin.from("files").delete().eq("id", fileId).eq("status", "pending").select("id");
  if (deleted.error !== null) throw deleted.error;
}

/** A smaller copy to store, as derivatives.server makes it (a test can hand in a failing one). */
export type PhotoCopy = Omit<ImageDerivative, "mimeType"> & { mimeType: string };

/** Another finish of the same upload is making its copies right now. */
class FinishInProgress extends Error {}

/**
 * Removes the copies this call made, rows and stored objects alike, whatever their state; returns what failed. Every
 * copy stays pending until the end, so anything this can't remove is swept up later (sweepAbandonedLeadUploads).
 */
async function removeCopies(admin: AppSupabaseClient, made: readonly { id: string; path: string }[]): Promise<string[]> {
  if (made.length === 0) return [];
  const failures: string[] = [];
  const removed = await admin.storage.from(BUCKET).remove(made.map((m) => m.path));
  if (removed.error !== null) failures.push(`stored copies: ${removed.error.message}`);
  const deleted = await admin.from("files").delete().in("id", made.map((m) => m.id)).select("id");
  if (deleted.error !== null) failures.push(`copy records: ${deleted.error.message}`);
  else if (deleted.data.length !== made.length) failures.push(`copy records: ${String(deleted.data.length)} of ${String(made.length)} removed`);
  return failures;
}

/**
 * Checks an uploaded lead photo and makes it usable. Only the person who started the upload can finish it; the
 * bytes must match the declared size and hash and be a JPEG, PNG or WebP photo, or the upload is removed. The
 * secret key is used only to read and remove this one pending upload, after the signed-in person's own read of
 * its record proved it is theirs.
 *
 * The copies are all stored first and everything (copies and photo) is marked ready in one update at the end, so a
 * failure part-way leaves the photo pending with no copies, and trying again starts clean (deep review).
 */
export async function finishLeadPhotoUpload(
  ctx: ServerCtx,
  admin: AppSupabaseClient,
  fileId: string,
  makeCopies: (bytes: Buffer) => Promise<readonly PhotoCopy[]> = makeImageDerivatives,
): Promise<{ fileId: string }> {
  const own = await ctx.supabase
    .from("files")
    .select("id, path, status, uploaded_by, byte_size, sha256, mime_type, lead_id, job_id, audience, derivative_of")
    .eq("id", fileId)
    .maybeSingle();
  if (own.error !== null) throw own.error;
  const file = own.data;
  if (file === null || file.uploaded_by !== ctx.user.id || file.audience !== "office" || file.derivative_of !== null) throw new UploadError("not_allowed", "That upload isn't yours.");
  if (file.status === "ready") return { fileId };
  const stored = await admin.storage.from(BUCKET).download(file.path);
  if (stored.error !== null) throw new UploadError("storage_failed", "The photo didn't arrive. Please try again.", stored.error);
  const bytes = Buffer.from(await stored.data.arrayBuffer());
  const type = await detectAllowedType(bytes);
  const matches =
    bytes.length === file.byte_size && createHash("sha256").update(bytes).digest("hex") === file.sha256 && type === file.mime_type;
  if (!matches) {
    await discardPending(admin, file.id, file.path);
    throw new UploadError("unsupported_type", "That photo didn't upload completely. Please try again.");
  }
  const copies = await makeCopies(bytes);
  const made: { id: string; path: string }[] = [];
  try {
    for (const copy of copies) {
      const id = randomUUID();
      const path = `${id}/${copy.variant}`;
      const row = await ctx.supabase.from("files").insert({
        id,
        bucket: BUCKET,
        path,
        lead_id: file.lead_id,
        // The original's job as it is now: a Win during the upload moved it to the job (final review #5).
        job_id: file.job_id,
        derivative_of: file.id,
        variant: copy.variant,
        audience: "office",
        status: "pending",
        mime_type: copy.mimeType,
        byte_size: copy.data.length,
        sha256: createHash("sha256").update(copy.data).digest("hex"),
        width: copy.width,
        height: copy.height,
        uploaded_by: ctx.user.id,
      });
      if (row.error !== null) {
        // files_one_derivative_per_variant (0028): another finish of this upload is making its copies.
        if (row.error.code === "23505") throw new FinishInProgress();
        throw new UploadError("not_allowed", "You can't add photos here.", row.error);
      }
      made.push({ id, path });
    }
    for (const [index, copy] of copies.entries()) {
      const target = made[index];
      if (target === undefined) throw new UploadError("storage_failed", "The photo couldn't be stored. Please try again.");
      const put = await ctx.supabase.storage.from(BUCKET).upload(target.path, copy.data, { contentType: copy.mimeType, upsert: false });
      if (put.error !== null) throw new UploadError("storage_failed", "The photo couldn't be stored. Please try again.", put.error);
    }
    const ids = [...made.map((m) => m.id), file.id];
    const ready = await ctx.supabase.from("files").update({ status: "ready" }).in("id", ids).select("id");
    if (ready.error !== null || ready.data.length !== ids.length) {
      throw new UploadError("storage_failed", "The photo couldn't be stored. Please try again.", ready.error ?? undefined);
    }
    return { fileId };
  } catch (error) {
    const cleanup = await removeCopies(admin, made);
    if (cleanup.length > 0) console.error(`Lead photo ${file.id}: cleanup after a failed finish left ${cleanup.join("; ")}`);
    if (error instanceof FinishInProgress) {
      // Success only when the photo really is ready (deep review); otherwise say it is still being finished.
      const now = await ctx.supabase.from("files").select("status").eq("id", file.id).maybeSingle();
      if (now.error === null && now.data?.status === "ready") return { fileId };
      throw new UploadError("in_progress", "This photo is still being finished. Try again in a moment.");
    }
    throw error;
  }
}

/** How long an unfinished photo upload waits before the cron removes it. */
export const ABANDONED_UPLOAD_HOURS = 24;

/**
 * Removes lead and check photo uploads left pending for more than a day (deep review): the phone closed between steps, or a
 * finish failed and couldn't clean up. Stored objects first, then the records (copies go with their original).
 * Returns how many records were removed; throws when either step fails, so the cron reports it.
 */
export async function sweepAbandonedLeadUploads(admin: AppSupabaseClient, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - ABANDONED_UPLOAD_HOURS * 3_600_000).toISOString();
  const stale = await admin
    .from("files")
    .select("id, path")
    .eq("status", "pending")
    .eq("audience", "office")
    .lt("created_at", cutoff)
    .limit(200);
  if (stale.error !== null) throw new Error(`read abandoned uploads: ${stale.error.message}`);
  if (stale.data.length === 0) return 0;
  // Copies of these uploads go with them (their records by cascade): their stored objects are removed here too.
  const copies = await admin
    .from("files")
    .select("id, path")
    .in("derivative_of", stale.data.map((f) => f.id));
  if (copies.error !== null) throw new Error(`read abandoned copies: ${copies.error.message}`);
  const paths = [...new Set([...stale.data, ...copies.data].map((f) => f.path))];
  const removed = await admin.storage.from(BUCKET).remove(paths);
  if (removed.error !== null) throw new Error(`remove abandoned objects: ${removed.error.message}`);
  const deleted = await admin
    .from("files")
    .delete()
    .in("id", stale.data.map((f) => f.id))
    .eq("status", "pending")
    .select("id");
  if (deleted.error !== null) throw new Error(`remove abandoned records: ${deleted.error.message}`);
  return deleted.data.length;
}
