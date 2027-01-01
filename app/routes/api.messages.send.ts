import { answerInJson } from "~/lib/message-answers.server";
import type { SendAnswer } from "~/lib/messages";
import { invalidMessage, sendMessage, sendMessageSchema } from "~/lib/messages.server";
import type { Route } from "./+types/api.messages.send";

/** Sends a message (Phase 6A spec §8): JSON in. The same id again gives the first answer, never a second message. */
export function action({ request }: Route.ActionArgs) {
  return answerInJson<SendAnswer | { error: string }>(request, "Sending a message", async (session) => {
    if (request.method !== "POST") return { body: { error: "Use POST." }, status: 405 };
    const sent: unknown = await request.json().catch(() => null);
    const input = sendMessageSchema.safeParse(sent);
    if (!input.success) return { body: invalidMessage(input.error), status: 400 };
    return { body: await sendMessage(session, input.data) };
  });
}
