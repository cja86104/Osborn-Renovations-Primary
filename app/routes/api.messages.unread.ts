import { answerInJson } from "~/lib/message-answers.server";
import { hasUnreadMessages } from "~/lib/messages.server";
import type { Route } from "./+types/api.messages.unread";

/** Whether any message is unread, for the New tag (Phase 6A spec §8). */
export function loader({ request }: Route.LoaderArgs) {
  return answerInJson(request, "Checking for unread messages", async (session) => ({ body: { unread: await hasUnreadMessages(session) } }));
}
