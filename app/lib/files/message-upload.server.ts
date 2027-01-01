import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { ServerCtx } from "~/lib/auth/session.server";
import type { AppSupabaseClient } from "~/lib/supabase/server.server";
import { makeImageDerivatives } from "./derivatives.server";
import { ALLOWED_TYPES, detectAllowedType, MAX_UPLOAD_BYTES } from "./file-type.server";
import { UploadError } from "./upload.server";

/**
 * Photos and PDFs for messages go from the phone straight to storage, as lead photos do (direct-upload.server): start
 * one, PUT the bytes, finish it. Everyone signed in may send one, so nothing here is theirs to change directly:
 * Postgres records the upload (start_message_upload, 0056), and only the server marks it ready, after checking it.
 * A file's name is kept apart from its record and never goes in an error or a log.
 */
export const messageUploadSchema = z.object({
  mimeType: z.enum(ALLOWED_TYPES),
  byteSize: z.number().int().min(1).max(MAX_UPLOAD_BYTES),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  name: z.string().trim().min(1).max(1_000),
});
export type MessageUploadInput = z.infer<typeof messageUploadSchema>;

const BUCKET = "private-files";
const NOT_STORED = "The file couldn't be stored. Please try again.";

export async function startMessageUpload(ctx: ServerCtx, input: MessageUploadInput): Promise<{ fileId: string; signedUrl: string }> {
  const fileId = randomUUID();
  const started = await ctx.supabase.rpc("start_message_upload", {
    p_file: fileId,
    p_mime: input.mimeType,
    p_bytes: input.byteSize,
    p_sha256: input.sha256,
    p_name: input.name,
  });
  if (started.error !== null) {
    if (started.error.code === "54000") throw new UploadError("not_allowed", "Too many files are waiting. Send or take off some first.", started.error);
    if (started.error.code === "42501") throw new UploadError("not_allowed", "You can't add files here.", started.error);
    throw new UploadError("storage_failed", NOT_STORED, started.error);
  }
  const signed = await ctx.supabase.storage.from(BUCKET).createSignedUploadUrl(started.data);
  if (signed.error !== null) throw new UploadError("storage_failed", NOT_STORED, signed.error);
  return { fileId, signedUrl: signed.data.signedUrl };
}

/** Removes stored objects, then their records (a file's name goes with its record). */
async function remove(admin: AppSupabaseClient, files: readonly { id: string; path: string }[]): Promise<void> {
  if (files.length === 0) return;
  const removed = await admin.storage.from(BUCKET).remove(files.map((f) => f.path));
  if (removed.error !== null) throw new Error("Couldn't remove stored message files.", { cause: removed.error });
  const deleted = await admin.from("files").delete().in("id", files.map((f) => f.id)).eq("audience", "message").select("id");
  if (deleted.error !== null) throw new Error("Couldn't remove message file records.", { cause: deleted.error });
}

/**
 * Checks an uploaded file and makes it ready to send. Only whoever started it can finish it. The bytes must match the
 * size, hash and type declared, or it is removed. A photo gets its two location-free copies, a PDF none. The photo and
 * its copies become ready in one update at the end, so a failure part-way leaves it waiting with no copies, and trying
 * again starts clean.
 */
export async function finishMessageUpload(ctx: ServerCtx, admin: AppSupabaseClient, fileId: string): Promise<{ fileId: string }> {
  // Read with the secret key: nobody reads a message's upload before it is ready, its uploader included (0056).
  const own = await admin.from("files").select("id, path, status, uploaded_by, byte_size, sha256, mime_type, audience, derivative_of").eq("id", fileId).maybeSingle();
  if (own.error !== null) throw own.error;
  const file = own.data;
  if (file === null || file.uploaded_by !== ctx.user.id || file.audience !== "message" || file.derivative_of !== null) throw new UploadError("not_allowed", "That upload isn't yours.");
  if (file.status === "ready") return { fileId };

  const stored = await admin.storage.from(BUCKET).download(file.path);
  if (stored.error !== null) throw new UploadError("storage_failed", "The file didn't arrive. Please try again.", stored.error);
  const bytes = Buffer.from(await stored.data.arrayBuffer());
  const refuse = async (message: string): Promise<never> => {
    await remove(admin, [file]);
    throw new UploadError("unsupported_type", message);
  };
  if (bytes.length !== file.byte_size || createHash("sha256").update(bytes).digest("hex") !== file.sha256) {
    return refuse("That file didn't upload completely. Please add it again.");
  }
  if ((await detectAllowedType(bytes)) !== file.mime_type) return refuse("That file can't be sent. Use a photo or a PDF, up to 25 MB.");
  const copies = file.mime_type === "application/pdf" ? [] : await makeImageDerivatives(bytes).catch(() => refuse("That photo can't be opened. Try another one."));

  const made: { id: string; path: string }[] = [];
  try {
    for (const copy of copies) {
      const id = randomUUID();
      const path = `${id}/${copy.variant}`;
      const row = await admin.from("files").insert({
        id,
        bucket: BUCKET,
        path,
        derivative_of: file.id,
        variant: copy.variant,
        audience: "message",
        status: "pending",
        mime_type: copy.mimeType,
        byte_size: copy.data.length,
        sha256: createHash("sha256").update(copy.data).digest("hex"),
        width: copy.width,
        height: copy.height,
        uploaded_by: ctx.user.id,
      });
      // files_one_derivative_per_variant (0028): another finish of this upload is making its copies.
      if (row.error?.code === "23505") throw new UploadError("in_progress", "This photo is still being finished. Try again in a moment.");
      if (row.error !== null) throw new UploadError("storage_failed", NOT_STORED, row.error);
      made.push({ id, path });
      const put = await admin.storage.from(BUCKET).upload(path, copy.data, { contentType: copy.mimeType, upsert: false });
      if (put.error !== null) throw new UploadError("storage_failed", NOT_STORED, put.error);
    }
    const ids = [file.id, ...made.map((m) => m.id)];
    const ready = await admin.from("files").update({ status: "ready" }).in("id", ids).select("id");
    if (ready.error !== null || ready.data.length !== ids.length) throw new UploadError("storage_failed", NOT_STORED, ready.error ?? undefined);
    return { fileId };
  } catch (error) {
    // What can't be removed here is never ready; the sweep below takes it with its photo.
    await remove(admin, made).catch(() => {
      console.error(`Message file ${file.id}: copies left behind by a failed finish.`);
    });
    if (error instanceof UploadError && error.code === "in_progress") {
      // Success only when the photo really is ready.
      const now = await admin.from("files").select("status").eq("id", file.id).maybeSingle();
      if (now.data?.status === "ready") return { fileId };
    }
    throw error;
  }
}

/** The files of a message, to remove once it is unsent: unsending lets go of them. */
export async function filesOfMessage(admin: AppSupabaseClient, messageId: string): Promise<string[]> {
  const { data, error } = await admin.from("message_files").select("file_id").eq("message_id", messageId);
  if (error !== null) throw error;
  return data.map((f) => f.file_id);
}

/**
 * Removes files that are in no message, their copies too; any that are in one stay. Letting go of them comes first:
 * from then on nobody can send one, so a message sent at this moment either keeps its file or never had it. Returns how
 * many went.
 */
export async function removeMessageFiles(admin: AppSupabaseClient, fileIds: readonly string[]): Promise<number> {
  if (fileIds.length === 0) return 0;
  const released = await admin.from("message_files").delete().in("file_id", fileIds).is("message_id", null);
  if (released.error !== null) throw new Error("Couldn't let go of unsent files.", { cause: released.error });
  const sent = await admin.from("message_files").select("file_id").in("file_id", fileIds);
  if (sent.error !== null) throw new Error("Couldn't read which files were sent.", { cause: sent.error });
  const kept = new Set(sent.data.map((f) => f.file_id));
  const ids = fileIds.filter((id) => !kept.has(id));
  if (ids.length === 0) return 0;
  const [originals, copies] = await Promise.all([
    admin.from("files").select("id, path").in("id", ids).eq("audience", "message"),
    admin.from("files").select("id, path").in("derivative_of", ids),
  ]);
  if (originals.error !== null) throw new Error("Couldn't read unsent files.", { cause: originals.error });
  if (copies.error !== null) throw new Error("Couldn't read unsent files' copies.", { cause: copies.error });
  await remove(admin, [...copies.data, ...originals.data]);
  return originals.data.length;
}

/** Takes a file off a message before it is sent. One that isn't this person's, or is in a message, is left alone. */
export async function discardMessageUpload(ctx: ServerCtx, admin: AppSupabaseClient, fileId: string): Promise<void> {
  const own = await admin.from("message_files").select("file_id").eq("file_id", fileId).eq("uploaded_by", ctx.user.id).is("message_id", null);
  if (own.error !== null) throw own.error;
  await removeMessageFiles(admin, own.data.map((f) => f.file_id));
}

/** How long a file waits for its message before the cron removes it. */
export const UNSENT_FILE_HOURS = 24;

/**
 * Removes message files that were started more than a day ago and are in no message: never sent, or unsent when the
 * stored file couldn't be removed at the time. Throws when a step fails, so the cron reports it.
 */
export async function sweepUnsentMessageFiles(admin: AppSupabaseClient, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - UNSENT_FILE_HOURS * 3_600_000).toISOString();
  const { data, error } = await admin
    .from("files")
    .select("id, message_files(message_id)")
    .eq("audience", "message")
    .is("derivative_of", null)
    .lt("created_at", cutoff)
    // Only the row that ties a file to a message counts; then only files without one.
    .not("message_files.message_id", "is", null)
    .is("message_files", null)
    .order("created_at")
    .limit(200);
  if (error !== null) throw new Error(`read unsent message files: ${error.message}`);
  return removeMessageFiles(admin, data.map((f) => f.id));
}
