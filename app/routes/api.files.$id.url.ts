import { data, redirect } from "react-router";
import { z } from "zod";
import { requireUser } from "~/lib/auth/session.server";
import { getFileUrl } from "~/lib/files/upload.server";
import type { Route } from "./+types/api.files.$id.url";

/** A five-minute signed link to a file this person can read: as JSON, or with `open=1` straight to it. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireUser(request);
  const id = z.uuid().safeParse(params.id);
  if (!id.success) return data({ error: "Not found" }, { status: 404, headers: session.headers });
  const url = await getFileUrl(session, id.data);
  if (url === null) return data({ error: "Not found" }, { status: 404, headers: session.headers });
  session.headers.set("Cache-Control", "private, no-store");
  if (new URL(request.url).searchParams.get("open") === "1") return redirect(url, { headers: session.headers });
  return data({ url, expiresIn: 300 }, { headers: session.headers });
}
