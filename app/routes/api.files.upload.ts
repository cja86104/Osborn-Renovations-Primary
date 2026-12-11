import { data } from "react-router";
import { z } from "zod";
import { requireUser } from "~/lib/auth/session.server";
import { MAX_UPLOAD_BYTES } from "~/lib/files/file-type.server";
import { uploadFile, UploadError } from "~/lib/files/upload.server";
import type { Route } from "./+types/api.files.upload";

const fieldsSchema = z.object({
  jobId: z.uuid().nullable(),
  audience: z.enum(["office", "staff", "job_team", "job_shared_homeowner", "named_users"]),
  grantUserIds: z.array(z.uuid()).max(50),
  grantSubCompanyIds: z.array(z.uuid()).max(50),
  documentKind: z.enum(["contract", "estimate", "change_order", "invoice", "bid"]).nullable(),
});

const STATUS: Record<UploadError["code"], number> = {
  empty: 400,
  too_large: 413,
  unsupported_type: 415,
  not_allowed: 403,
  storage_failed: 502,
  in_progress: 409,
};

export async function action({ request }: Route.ActionArgs) {
  const session = await requireUser(request);
  const contentLength = Number(request.headers.get("Content-Length") ?? "0");
  if (contentLength > MAX_UPLOAD_BYTES + 64 * 1024) {
    return data({ error: "Files can be up to 25 MB." }, { status: 413, headers: session.headers });
  }

  const form = await request.formData();
  const file = form.get("file");
  const jobIdRaw = form.get("jobId");
  const kindRaw = form.get("documentKind");
  const fields = fieldsSchema.safeParse({
    jobId: typeof jobIdRaw === "string" && jobIdRaw !== "" ? jobIdRaw : null,
    audience: form.get("audience"),
    grantUserIds: form.getAll("grantUserId"),
    grantSubCompanyIds: form.getAll("grantSubCompanyId"),
    documentKind: typeof kindRaw === "string" && kindRaw !== "" ? kindRaw : null,
  });
  if (!(file instanceof File) || !fields.success) {
    return data({ error: "Choose a file and where it belongs." }, { status: 400, headers: session.headers });
  }

  try {
    const result = await uploadFile(session, {
      bytes: Buffer.from(await file.arrayBuffer()),
      originalName: file.name.slice(0, 255),
      jobId: fields.data.jobId,
      audience: fields.data.audience,
      grants: [
        ...fields.data.grantUserIds.map((userId) => ({ userId })),
        ...fields.data.grantSubCompanyIds.map((subCompanyId) => ({ subCompanyId })),
      ],
      ...(fields.data.documentKind !== null ? { documentKind: fields.data.documentKind } : {}),
    });
    return data(result, { status: 201, headers: session.headers });
  } catch (err) {
    if (err instanceof UploadError) {
      if (err.cause !== undefined) console.error("upload failed", err.code, err.cause);
      return data({ error: err.message }, { status: STATUS[err.code], headers: session.headers });
    }
    throw err;
  }
}
