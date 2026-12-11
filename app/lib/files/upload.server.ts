import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import type { ServerCtx } from "~/lib/auth/session.server";
import type { Database } from "~/lib/database.types";
import { makeImageDerivatives, type DerivativeVariant } from "./derivatives.server";
import { detectAllowedType, MAX_UPLOAD_BYTES } from "./file-type.server";

export type FileAudience = Database["public"]["Enums"]["file_audience"];
export type DocumentKind = Database["public"]["Enums"]["document_kind"];
export type FileBucket = "private-files" | "public-site";

export type UploadInput = {
  bytes: Buffer;
  originalName: string | null;
  jobId: string | null;
  audience: FileAudience;
  /**
   * Publish the photo's EXIF-free derivatives in the public-site bucket. The original always stays in
   * private-files. Only a company image (no job, staff audience, no grants) may be published; job
   * photos reach the website only through Phase 2B's consented portfolio.
   */
  publishToSite?: true;
  grants?: { userId?: string; subCompanyId?: string }[];
  /**
   * Set for a document that carries a price (contract, estimate, change order, invoice, bid). The database
   * refuses such a file under any audience except named_users (0012), so it is shared only through grants.
   */
  documentKind?: DocumentKind;
};

export type UploadedDerivative = { id: string; variant: DerivativeVariant; bucket: FileBucket };

/** A file record this upload created, and whether its object reached storage. */
export type CreatedFile = { id: string; bucket: FileBucket; path: string; stored: boolean };

export type UploadErrorCode = "empty" | "too_large" | "unsupported_type" | "not_allowed" | "storage_failed" | "in_progress";

export class UploadError extends Error {
  readonly code: UploadErrorCode;
  /** `cause` holds the underlying database/storage error for logs; `message` is safe to show the user. */
  constructor(code: UploadErrorCode, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "UploadError";
    this.code = code;
  }
}

type StoredFile = { id: string; mimeType: string; data: Buffer; variant: "original" | "w1600" | "w400"; width: number | null; height: number | null };

async function storeOne(
  ctx: ServerCtx,
  input: UploadInput,
  file: StoredFile,
  derivativeOf: string | null,
  bucket: FileBucket,
  created: CreatedFile[],
): Promise<void> {
  const path = `${file.id}/${file.variant}`;
  const row = await ctx.supabase.from("files").insert({
    id: file.id,
    bucket,
    path,
    job_id: input.jobId,
    derivative_of: derivativeOf,
    variant: file.variant,
    audience: input.audience,
    status: "pending",
    mime_type: file.mimeType,
    byte_size: file.data.length,
    sha256: createHash("sha256").update(file.data).digest("hex"),
    width: file.width,
    height: file.height,
    original_name: file.variant === "original" ? input.originalName : null,
    uploaded_by: ctx.user.id,
    // Sent only for priced documents, so ordinary uploads never depend on the column.
    ...(input.documentKind !== undefined ? { document_kind: input.documentKind } : {}),
  });
  if (row.error !== null) {
    throw new UploadError("not_allowed", "You can't add files here.", row.error);
  }
  const record: CreatedFile = { id: file.id, bucket, path, stored: false };
  created.push(record);
  const stored = await ctx.supabase.storage.from(bucket).upload(path, file.data, {
    contentType: file.mimeType,
    upsert: false,
  });
  if (stored.error !== null) {
    throw new UploadError("storage_failed", "The file couldn't be stored. Please try again.", stored.error);
  }
  record.stored = true;
  const ready = await ctx.supabase.from("files").update({ status: "ready" }).eq("id", file.id).select("id");
  if (ready.error !== null) {
    throw new UploadError("storage_failed", "The file couldn't be stored. Please try again.", ready.error);
  }
  // A ready flag that changed nothing would leave the file unreadable while the upload reported success.
  if (ready.data.length !== 1) {
    throw new UploadError("storage_failed", "The file couldn't be stored. Please try again.");
  }
}

/**
 * Validates and stores an upload as the signed-in user (table and storage policies decide what is allowed).
 * Photos also get EXIF-free, upright WebP derivatives; homeowners only ever receive those, and only
 * derivatives are ever published to the public-site bucket. If a company image headed for the website fails
 * part-way, everything it created is removed again before the error is raised.
 */
export async function uploadFile(
  ctx: ServerCtx,
  input: UploadInput,
): Promise<{ fileId: string; derivatives: UploadedDerivative[]; files: CreatedFile[] }> {
  if (input.bytes.length === 0) throw new UploadError("empty", "That file is empty.");
  if (input.bytes.length > MAX_UPLOAD_BYTES) throw new UploadError("too_large", "Files can be up to 25 MB.");
  const type = await detectAllowedType(input.bytes);
  if (type === null) throw new UploadError("unsupported_type", "Upload a JPEG, PNG, WebP photo or a PDF.");

  const isImage = type !== "application/pdf";
  if (input.documentKind !== undefined && input.audience !== "named_users") {
    throw new UploadError("not_allowed", "Priced documents can only be shared with specific people.");
  }
  if (input.publishToSite === true) {
    const restricted =
      input.jobId !== null || input.audience !== "staff" || (input.grants?.length ?? 0) > 0 || input.documentKind !== undefined;
    if (!isImage || restricted || !(ctx.user.role === "owner" || ctx.user.role === "office")) {
      throw new UploadError("not_allowed", "Only owner or office can publish a company image to the website.");
    }
  }
  const created: CreatedFile[] = [];
  try {
    const meta = isImage ? await sharp(input.bytes).metadata() : null;
    const fileId = randomUUID();
    await storeOne(
      ctx,
      input,
      { id: fileId, mimeType: type, data: input.bytes, variant: "original", width: meta?.width ?? null, height: meta?.height ?? null },
      null,
      "private-files",
      created,
    );

    const derivativeBucket: FileBucket = input.publishToSite === true ? "public-site" : "private-files";
    const derivatives: UploadedDerivative[] = [];
    if (isImage) {
      for (const derivative of await makeImageDerivatives(input.bytes)) {
        const id = randomUUID();
        await storeOne(
          ctx,
          input,
          { id, mimeType: derivative.mimeType, data: derivative.data, variant: derivative.variant, width: derivative.width, height: derivative.height },
          fileId,
          derivativeBucket,
          created,
        );
        derivatives.push({ id, variant: derivative.variant, bucket: derivativeBucket });
      }
    }

    if (input.audience === "named_users" && input.grants !== undefined && input.grants.length > 0) {
      const { error } = await ctx.supabase.from("file_grants").insert(
        input.grants.map((g) => ({ file_id: fileId, user_id: g.userId ?? null, sub_company_id: g.subCompanyId ?? null })),
      );
      if (error !== null) {
        throw new UploadError("not_allowed", "Only owner or office can share files with specific people.", error);
      }
    }

    return { fileId, derivatives, files: created };
  } catch (error) {
    // A company image headed for the website never leaves part of itself behind.
    if (input.publishToSite === true) await discardAfterFailure(ctx, created, error);
    throw error;
  }
}

/**
 * Removes what a failed company-image upload created: stored objects first, then the file records. Postgres
 * allows this only for the uploader's own recent company image that is not the logo (0011 can_discard_file).
 * Every step must remove exactly what was asked, or it throws.
 */
export async function discardUpload(ctx: ServerCtx, files: readonly CreatedFile[]): Promise<void> {
  const byBucket = new Map<FileBucket, string[]>();
  for (const f of files) {
    if (f.stored) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path]);
  }
  for (const [bucket, paths] of byBucket) {
    const removed = await ctx.supabase.storage.from(bucket).remove(paths);
    if (removed.error !== null) throw new Error(`Couldn't remove the upload's ${bucket} objects.`, { cause: removed.error });
    if (removed.data.length !== paths.length) {
      throw new Error(`Removed ${String(removed.data.length)} of ${String(paths.length)} ${bucket} objects.`);
    }
  }
  if (files.length === 0) return;
  const deleted = await ctx.supabase
    .from("files")
    .delete()
    .in("id", files.map((f) => f.id))
    .select("id");
  if (deleted.error !== null) throw new Error("Couldn't remove the upload's file records.", { cause: deleted.error });
  if (deleted.data.length !== files.length) {
    throw new Error(`Removed ${String(deleted.data.length)} of ${String(files.length)} file records.`);
  }
}

/** Discards a failed upload. If that fails too, both errors are raised together so neither is lost. */
export async function discardAfterFailure(ctx: ServerCtx, files: readonly CreatedFile[], failure: unknown): Promise<void> {
  try {
    await discardUpload(ctx, files);
  } catch (cleanup) {
    throw new AggregateError([failure, cleanup], "The upload failed and its files couldn't be removed.", { cause: cleanup });
  }
}

/**
 * A link to a file the signed-in user may read, or null when they may not. Private files get a five-minute
 * signed URL; a published public-site copy (EXIF-free by construction) gets its public URL.
 */
export async function getFileUrl(ctx: ServerCtx, fileId: string): Promise<string | null> {
  const { data: file, error } = await ctx.supabase
    .from("files")
    .select("bucket, path, status")
    .eq("id", fileId)
    .maybeSingle();
  if (error !== null) throw error;
  if (file === null || file.status !== "ready") return null;
  if (file.bucket === "public-site") return ctx.supabase.storage.from(file.bucket).getPublicUrl(file.path).data.publicUrl;
  const signed = await ctx.supabase.storage.from(file.bucket).createSignedUrl(file.path, 300);
  return signed.error === null ? signed.data.signedUrl : null;
}
