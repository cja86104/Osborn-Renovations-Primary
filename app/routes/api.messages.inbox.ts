import { areaFor } from "~/lib/auth/areas";
import type { InboxAnswer } from "~/lib/inbox-watch";
import { answerInJson } from "~/lib/message-answers.server";
import { inboxQuerySchema, readInbox } from "~/lib/messages.server";
import type { Route } from "./+types/api.messages.inbox";

/** The office inbox (Phase 6A spec §6): `?find=` a person or job, `?before=` for older ones. Owner and office only. */
export function loader({ request }: Route.LoaderArgs) {
  return answerInJson<InboxAnswer | { error: string }>(request, "Reading the inbox", async (session) => {
    if (areaFor(session.user.role) !== "office") return { body: { error: "Not found" }, status: 404 };
    const query = inboxQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return { body: { error: "Check the address." }, status: 400 };
    return { body: await readInbox(session, query.data) };
  });
}
