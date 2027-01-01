/** Browser side of a message's photo or PDF (Phase 6A spec §8): shrink, hash, start, straight to storage, finish. */
import { MESSAGE_FILE_TYPES } from "~/lib/messages";
import { resizeForUpload, sha256Hex, signReply } from "./direct-upload.client";

const MAX_BYTES = 25 * 1024 * 1024;

/** `final`: it can't be sent at all, so there is nothing to try again. */
export type UploadOutcome = { ok: true; fileId: string } | { ok: false; final: boolean };

async function post(body: unknown, signal?: AbortSignal): Promise<Response> {
  return fetch("/api/messages/files", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), ...(signal === undefined ? {} : { signal }) });
}

/** Takes an upload back off the server. What can't be removed now goes with the daily clean-up. */
export function removeMessageFile(fileId: string): void {
  post({ remove: fileId }).catch(() => undefined);
}

/** fetch can't say how far an upload has got; XMLHttpRequest can. */
function put(url: string, blob: Blob, mimeType: string, onProgress: (percent: number) => void, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", mimeType);
    request.setRequestHeader("x-upsert", "false");
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
    };
    request.onload = () => {
      resolve(request.status >= 200 && request.status < 300);
    };
    request.onerror = request.onabort = request.ontimeout = () => {
      resolve(false);
    };
    signal.addEventListener("abort", () => {
      request.abort();
    });
    request.send(blob);
  });
}

export async function uploadMessageFile(file: File, onProgress: (percent: number) => void, signal: AbortSignal): Promise<UploadOutcome> {
  const pdf = file.type === "application/pdf";
  if (!pdf && !file.type.startsWith("image/")) return { ok: false, final: true };
  // A picture this browser can't open can't be shrunk or sent.
  const blob = pdf ? file : await resizeForUpload(file).catch(() => null);
  if (blob === null || blob.size === 0 || blob.size > MAX_BYTES || !MESSAGE_FILE_TYPES.includes(blob.type)) return { ok: false, final: true };
  let fileId: string | null = null;
  try {
    const start = await post({ mimeType: blob.type, byteSize: blob.size, sha256: await sha256Hex(blob), name: file.name.trim() === "" ? "File" : file.name.slice(0, 255) }, signal);
    if (start.status === 400) return { ok: false, final: true };
    const started = signReply(await start.json().catch(() => null));
    if (!start.ok || started === null) return { ok: false, final: false };
    fileId = started.fileId;
    if (await put(started.signedUrl, blob, blob.type, onProgress, signal)) {
      const done = await post({ finish: fileId }, signal);
      if (done.ok) return { ok: true, fileId };
      // 422: the server checked it, refused it and removed it.
      if (done.status === 422) return { ok: false, final: true };
    }
  } catch {
    // No signal, or taken off meanwhile.
  }
  if (fileId !== null) removeMessageFile(fileId);
  return { ok: false, final: false };
}
