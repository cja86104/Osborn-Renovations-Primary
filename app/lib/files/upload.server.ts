import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import type { ServerCtx } from "~/lib/auth/session.server";
import type { Database } from "~/lib/database.types";
import { makeImageDerivatives, type DerivativeVariant } from "./derivatives.server";
import { detectAllowedType, MAX_UPLOAD_BYTES } from "./file-type.server";

export type FileAudience = Database["public"]["Enums"]["file_audience"];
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
};

export type UploadedDerivative = { id: string; variant: DerivativeVariant; bucket: FileBucket };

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
  bucket: FileBucket,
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
 * Photos also get EXIF-free, upright WebP derivatives; homeowners only ever receive those, and only
 * derivatives are ever published to the public-site bucket.
 */
export async function uploadFile(
  ctx: ServerCtx,
  input: UploadInput,
): Promise<{ fileId: string; derivatives: UploadedDerivative[] }> {
  if (input.bytes.length === 0) throw new UploadError("empty", "That file is empty.");
  if (input.bytes.length > MAX_UPLOAD_BYTES) throw new UploadError("too_large", "Files can be up to 25 MB.");
  const type = await detectAllowedType(input.bytes);
  if (type === null) throw new UploadError("unsupported_type", "Upload a JPEG, PNG, WebP photo or a PDF.");

  const isImage = type !== "application/pdf";
  if (input.publishToSite === true) {
    const restricted = input.jobId !== null || input.audience !== "staff" || (input.grants?.length ?? 0) > 0;
    if (!isImage || restricted || !(ctx.user.role === "owner" || ctx.user.role === "office")) {
      throw new UploadError("not_allowed", "Only owner or office can publish a company image to the website.");
    }
  }
  const meta = isImage ? await sharp(input.bytes).metadata() : null;
  const fileId = randomUUID();
  await storeOne(
    ctx,
    input,
    { id: fileId, mimeType: type, data: input.bytes, variant: "original", width: meta?.width ?? null, height: meta?.height ?? null },
    null,
    "private-files",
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

  return { fileId, derivatives };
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
