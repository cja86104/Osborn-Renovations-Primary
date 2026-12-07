import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import type { ServerCtx } from "~/lib/auth/session.server";
import type { Database } from "~/lib/database.types";
import { makeImageDerivatives } from "./derivatives.server";
import { detectAllowedType, MAX_UPLOAD_BYTES } from "./file-type.server";

export type FileAudience = Database["public"]["Enums"]["file_audience"];
export type FileBucket = "private-files" | "public-site";

export type UploadInput = {
  bytes: Buffer;
  originalName: string | null;
  jobId: string | null;
  audience: FileAudience;
  bucket?: FileBucket;
  grants?: { userId?: string; subCompanyId?: string }[];
};

export type UploadErrorCode = "empty" | "too_large" | "unsupported_type" | "not_allowed" | "storage_failed";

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
): Promise<void> {
  const bucket = input.bucket ?? "private-files";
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
  });
  if (row.error !== null) {
    throw new UploadError("not_allowed", "You can't add files here.", row.error);
  }
  const stored = await ctx.supabase.storage.from(bucket).upload(path, file.data, {
    contentType: file.mimeType,
    upsert: false,
  });
  if (stored.error !== null) {
    throw new UploadError("storage_failed", "The file couldn't be stored. Please try again.", stored.error);
  }
  const ready = await ctx.supabase.from("files").update({ status: "ready" }).eq("id", file.id);
  if (ready.error !== null) {
    throw new UploadError("storage_failed", "The file couldn't be stored. Please try again.", ready.error);
  }
}

/**
 * Validates and stores an upload as the signed-in user (table and storage policies decide what is allowed).
 * Photos also get EXIF-free, upright WebP derivatives; homeowners only ever receive those.
 */
export async function uploadFile(ctx: ServerCtx, input: UploadInput): Promise<{ fileId: string; derivativeIds: string[] }> {
  if (input.bytes.length === 0) throw new UploadError("empty", "That file is empty.");
  if (input.bytes.length > MAX_UPLOAD_BYTES) throw new UploadError("too_large", "Files can be up to 25 MB.");
  const type = await detectAllowedType(input.bytes);
  if (type === null) throw new UploadError("unsupported_type", "Upload a JPEG, PNG, WebP photo or a PDF.");

  const isImage = type !== "application/pdf";
  const meta = isImage ? await sharp(input.bytes).metadata() : null;
  const fileId = randomUUID();
  await storeOne(
    ctx,
    input,
    { id: fileId, mimeType: type, data: input.bytes, variant: "original", width: meta?.width ?? null, height: meta?.height ?? null },
    null,
  );

  const derivativeIds: string[] = [];
  if (isImage) {
    for (const derivative of await makeImageDerivatives(input.bytes)) {
      const id = randomUUID();
      await storeOne(
        ctx,
        input,
        { id, mimeType: derivative.mimeType, data: derivative.data, variant: derivative.variant, width: derivative.width, height: derivative.height },
        fileId,
      );
      derivativeIds.push(id);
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

  return { fileId, derivativeIds };
}

/** A five-minute signed URL for a file the signed-in user may read, or null when they may not. */
export async function getFileUrl(ctx: ServerCtx, fileId: string): Promise<string | null> {
  const { data: file, error } = await ctx.supabase
    .from("files")
    .select("bucket, path, status")
    .eq("id", fileId)
    .maybeSingle();
  if (error !== null) throw error;
  if (file === null || file.status !== "ready") return null;
  const signed = await ctx.supabase.storage.from(file.bucket).createSignedUrl(file.path, 300);
  return signed.error === null ? signed.data.signedUrl : null;
}
