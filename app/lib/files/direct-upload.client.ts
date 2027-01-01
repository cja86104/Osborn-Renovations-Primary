/**
 * Browser side of a lead or check photo upload (Phase 2 spec §8): shrink, hash, sign, upload straight to storage, finish.
 * A message's photos are shrunk and hashed the same way (Phase 6A).
 */

const MAX_EDGE = 2400;

/** Phone photos are shrunk to at most 2400 px on the long edge (JPEG 0.85) before upload; smaller ones go as they are. */
export async function resizeForUpload(file: File, maxEdge = MAX_EDGE): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  if (scale === 1) {
    bitmap.close();
    return file;
  }
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (context === null) {
    bitmap.close();
    return file;
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
}

export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function errorText(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  if (typeof body === "object" && body !== null && "error" in body && typeof body.error === "string") return body.error;
  return "The photo couldn't be added. Please try again.";
}

/** The sign-upload reply, checked by hand (no zod in browser code): a file id and an upload address, or null. */
export function signReply(body: unknown): { fileId: string; signedUrl: string } | null {
  if (typeof body !== "object" || body === null || !("fileId" in body) || !("signedUrl" in body)) return null;
  const { fileId, signedUrl } = body;
  if (typeof fileId !== "string" || typeof signedUrl !== "string") return null;
  return { fileId, signedUrl };
}

/** What to tell the person after adding photos: null when all went in, else which failed and why. */
export function photoUploadSummary(total: number, failed: readonly { name: string; message: string }[]): string | null {
  if (failed.length === 0) return null;
  const each = failed.map((f) => `${f.name}: ${f.message}`).join(" ");
  return total === 1 ? each : `${String(failed.length)} of ${String(total)} photos weren't added. ${each}`;
}

/** Uploads one photo to a lead or a job; resolves with the file id, or throws an Error whose message can be shown. */
export async function uploadPhoto(to: { leadId: string } | { jobId: string }, file: File): Promise<string> {
  const blob = await resizeForUpload(file);
  const mimeType = blob.type === "" ? file.type : blob.type;
  const sign = await fetch("/api/files/sign-upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ to, mimeType, byteSize: blob.size, sha256: await sha256Hex(blob), originalName: file.name.slice(0, 255) }),
  });
  if (!sign.ok) throw new Error(await errorText(sign));
  const started = signReply(await sign.json().catch(() => null));
  if (started === null) throw new Error("The photo couldn't be added. Please try again.");
  const { fileId, signedUrl } = started;
  const put = await fetch(signedUrl, { method: "PUT", headers: { "Content-Type": mimeType, "x-upsert": "false" }, body: blob });
  if (!put.ok) throw new Error("The photo didn't upload. Check the connection and try again.");
  const ready = await fetch(`/api/files/${fileId}/ready`, { method: "POST" });
  if (!ready.ok) throw new Error(await errorText(ready));
  return fileId;
}
