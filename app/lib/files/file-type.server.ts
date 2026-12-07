import sharp from "sharp";

export const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type AllowedType = (typeof ALLOWED_TYPES)[number];

/** Upload size limit (Phase 1 ruling; reported to Chris). */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

const IMAGE_FORMATS: Record<string, AllowedType> = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** The file's real type from its contents (never the browser's claim), or null when it isn't an allowed type. */
export async function detectAllowedType(bytes: Buffer): Promise<AllowedType | null> {
  if (bytes.length === 0) return null;
  if (bytes.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  try {
    const { format } = await sharp(bytes).metadata();
    return IMAGE_FORMATS[format] ?? null;
  } catch {
    return null;
  }
}
