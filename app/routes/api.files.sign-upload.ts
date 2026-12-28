import { data } from "react-router";
import { requireUser } from "~/lib/auth/session.server";
import { signUploadSchema, startLeadPhotoUpload } from "~/lib/files/direct-upload.server";
import { UploadError } from "~/lib/files/upload.server";
import type { Route } from "./+types/api.files.sign-upload";

/** Starts a lead or check photo upload straight to storage (Phase 2 spec §8): JSON in, a signed upload address out. */
export async function action({ request }: Route.ActionArgs) {
  const session = await requireUser(request);
  if (session.user.role !== "owner" && session.user.role !== "office") {
    return data({ error: "Only owner or office can add photos." }, { status: 403, headers: session.headers });
  }
  const body: unknown = await request.json().catch(() => null);
  const input = signUploadSchema.safeParse(body);
  if (!input.success) return data({ error: "That photo can't be added." }, { status: 400, headers: session.headers });
  try {
    const started = await startLeadPhotoUpload(session, input.data);
    session.headers.set("Cache-Control", "no-store");
    return data(started, { headers: session.headers });
  } catch (error) {
    if (error instanceof UploadError) {
      return data({ error: error.message }, { status: error.code === "not_allowed" ? 403 : 502, headers: session.headers });
    }
    throw error;
  }
}
