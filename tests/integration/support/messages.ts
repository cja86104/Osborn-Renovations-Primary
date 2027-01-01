// Steps for message tests (Phase 6A): a file sent the way a phone sends it, and removing conversations afterwards.
import { createHash } from "node:crypto";
import type { ServerCtx } from "~/lib/auth/session.server";
import { finishMessageUpload, startMessageUpload, type MessageUploadInput } from "~/lib/files/message-upload.server";
import { adminClient } from "./clients";

/** Stores bytes as a phone does: start, PUT to the signed address. Finish it with finishMessageUpload. */
export async function putMessageFile(ctx: ServerCtx, bytes: Buffer, mimeType: MessageUploadInput["mimeType"], name: string): Promise<string> {
  const { fileId, signedUrl } = await startMessageUpload(ctx, { mimeType, byteSize: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), name });
  const response = await fetch(signedUrl, { method: "PUT", headers: { "Content-Type": mimeType, "x-upsert": "false" }, body: new Blob([new Uint8Array(bytes)]) });
  if (!response.ok) throw new Error(`putMessageFile: ${String(response.status)}`);
  return fileId;
}

export async function uploadMessageFile(ctx: ServerCtx, bytes: Buffer, mimeType: MessageUploadInput["mimeType"], name: string): Promise<string> {
  const fileId = await putMessageFile(ctx, bytes, mimeType, name);
  await finishMessageUpload(ctx, adminClient(), fileId);
  return fileId;
}

/**
 * Removes the conversations on these jobs, with these people, or in channels they made, and everything of them: stored
 * files, alerts queued for real owner and office accounts, their notifications, the messages. Then any message file
 * these people uploaded and never sent. Both the job and the person are kept by Postgres while a conversation holds them.
 */
export async function removeConversationsOf({ jobs, people }: { jobs: readonly string[]; people: readonly string[] }): Promise<void> {
  const admin = adminClient();
  const must = <T>(what: string, result: { data: T; error: { message: string } | null }): T => {
    if (result.error !== null) throw new Error(`removeConversationsOf ${what}: ${result.error.message}`);
    return result.data;
  };
  const found = [
    ...(jobs.length === 0 ? [] : (must("jobs", await admin.from("conversations").select("id").in("job_id", jobs)) ?? [])),
    ...(people.length === 0 ? [] : (must("people", await admin.from("conversations").select("id").in("person_id", people)) ?? [])),
    ...(people.length === 0 ? [] : (must("channels", await admin.from("conversations").select("id").eq("kind", "private").in("created_by", people)) ?? [])),
  ];
  const ids = [...new Set(found.map((c) => c.id))];
  const files = ids.length === 0 ? [] : (must("sent files", await admin.from("message_files").select("file_id, messages!inner(conversation_id)").in("messages.conversation_id", ids)) ?? []).map((f) => f.file_id);
  if (people.length > 0) files.push(...(must("their files", await admin.from("files").select("id").eq("audience", "message").is("derivative_of", null).in("uploaded_by", people)) ?? []).map((f) => f.id));
  if (files.length > 0) {
    const stored = must("stored files", await admin.from("files").select("id, path").or(`id.in.(${files.join(",")}),derivative_of.in.(${files.join(",")})`)) ?? [];
    must("objects", await admin.storage.from("private-files").remove(stored.map((f) => f.path)));
    must("file records", await admin.from("files").delete().in("id", stored.map((f) => f.id)));
  }
  if (ids.length === 0) return;
  const alerts = must("alerts", await admin.from("message_alerts").select("id").in("conversation_id", ids)) ?? [];
  if (alerts.length > 0) must("queued alerts", await admin.from("outbound_operations").delete().in("operation_key", alerts.map((a) => `message:${a.id}`)));
  must("messages", await admin.from("messages").delete().in("conversation_id", ids));
  must("notifications", await admin.from("notifications").delete().in("entity_id", ids));
  must("conversations", await admin.from("conversations").delete().in("id", ids));
}
