import { areaFor } from "~/lib/auth/areas";
import { answerInJson } from "~/lib/message-answers.server";
import type { Recipients } from "~/lib/messages";
import { findRecipients, inboxQuerySchema } from "~/lib/messages.server";
import type { Route } from "./+types/api.messages.recipients";

/** Jobs and crew a new message can go to, by `?find=` (Phase 6A spec §6). Owner and office only. */
export function loader({ request }: Route.LoaderArgs) {
  return answerInJson<Recipients | { error: string }>(request, "Finding who to write to", async (session) => {
    if (areaFor(session.user.role) !== "office") return { body: { error: "Not found" }, status: 404 };
    const query = inboxQuerySchema.pick({ find: true }).safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return { body: { error: "Check the address." }, status: 400 };
    return { body: await findRecipients(session, query.data.find) };
  });
}
