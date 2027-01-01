import { answerInJson } from "~/lib/message-answers.server";
import { unreadFlags } from "~/lib/notifications.server";
import type { Route } from "./+types/api.messages.unread";

/** Whether any message, and any notification, is unread, for the New tags (Phase 6A spec §8). */
export function loader({ request }: Route.LoaderArgs) {
  return answerInJson(request, "Checking for unread messages", async (session) => {
    const flags = await unreadFlags(session);
    return { body: { unread: flags.messages, notifications: flags.any } };
  });
}
