import { data } from "react-router";
import { z } from "zod";
import { requireUser } from "~/lib/auth/session.server";
import { finishLeadPhotoUpload } from "~/lib/files/direct-upload.server";
import { UploadError } from "~/lib/files/upload.server";
import { createSupabaseAdminClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/api.files.$id.ready";

const STATUS: Record<UploadError["code"], number> = {
  empty: 422,
  too_large: 413,
  unsupported_type: 422,
  not_allowed: 403,
  storage_failed: 502,
  in_progress: 409,
};

/** Finishes a lead or check photo upload: checks the stored bytes, makes the derivatives, marks it ready (spec §8). */
export async function action({ request, params }: Route.ActionArgs) {
  const session = await requireUser(request);
  if (session.user.role !== "owner" && session.user.role !== "office") {
    return data({ error: "Only owner or office can add photos." }, { status: 403, headers: session.headers });
  }
  const id = z.uuid().safeParse(params.id);
  if (!id.success) return data({ error: "Not found" }, { status: 404, headers: session.headers });
  try {
    return data(await finishLeadPhotoUpload(session, createSupabaseAdminClient(), id.data), { headers: session.headers });
  } catch (error) {
    if (error instanceof UploadError) return data({ error: error.message }, { status: STATUS[error.code], headers: session.headers });
    throw error;
  }
}
