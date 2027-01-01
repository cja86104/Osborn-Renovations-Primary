import { z } from "zod";
import { discardMessageUpload, finishMessageUpload, messageUploadSchema, startMessageUpload } from "~/lib/files/message-upload.server";
import { UploadError, type UploadErrorCode } from "~/lib/files/upload.server";
import { answerInJson } from "~/lib/message-answers.server";
import { createSupabaseAdminClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/api.messages.files";

const STATUS: Record<UploadErrorCode, number> = { empty: 422, too_large: 413, unsupported_type: 422, not_allowed: 403, storage_failed: 502, in_progress: 409 };

const inputSchema = z.union([z.strictObject({ finish: z.uuid() }), z.strictObject({ remove: z.uuid() }), messageUploadSchema]);

type Answer = { fileId: string; signedUrl?: string } | { ok: true } | { error: string };

/**
 * A photo or PDF for a message, straight to storage (Phase 6A spec §8). JSON in: what it is starts one and answers where
 * to PUT it, `{ finish }` checks it and makes it ready, `{ remove }` takes it off before sending.
 */
export function action({ request }: Route.ActionArgs) {
  return answerInJson<Answer>(request, "A message file", async (session) => {
    if (request.method !== "POST") return { body: { error: "Use POST." }, status: 405 };
    const sent: unknown = await request.json().catch(() => null);
    const input = inputSchema.safeParse(sent);
    if (!input.success) return { body: { error: "That file can't be sent. Use a photo or a PDF, up to 25 MB." }, status: 400 };
    try {
      if ("finish" in input.data) return { body: await finishMessageUpload(session, createSupabaseAdminClient(), input.data.finish) };
      if ("remove" in input.data) {
        await discardMessageUpload(session, createSupabaseAdminClient(), input.data.remove);
        return { body: { ok: true } };
      }
      return { body: await startMessageUpload(session, input.data) };
    } catch (error) {
      if (!(error instanceof UploadError)) throw error;
      if (error.code === "storage_failed") console.error("A message file couldn't be stored.");
      return { body: { error: error.message }, status: STATUS[error.code] };
    }
  });
}
