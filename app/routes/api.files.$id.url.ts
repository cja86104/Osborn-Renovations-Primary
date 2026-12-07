import { data } from "react-router";
import { z } from "zod";
import { requireUser } from "~/lib/auth/session.server";
import { getFileUrl } from "~/lib/files/upload.server";
import type { Route } from "./+types/api.files.$id.url";

export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireUser(request);
  const id = z.uuid().safeParse(params.id);
  if (!id.success) return data({ error: "Not found" }, { status: 404, headers: session.headers });
  const url = await getFileUrl(session, id.data);
  if (url === null) return data({ error: "Not found" }, { status: 404, headers: session.headers });
  session.headers.set("Cache-Control", "private, no-store");
  return data({ url, expiresIn: 300 }, { headers: session.headers });
}
