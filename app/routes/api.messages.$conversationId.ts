import { normalizeId } from "~/lib/ids";
import { answerInJson } from "~/lib/message-answers.server";
import type { ChangeAnswer, ConversationAnswer } from "~/lib/messages";
import { clearNeedsAnswer, conversationChangeSchema, conversationQuerySchema, editMessage, invalidMessage, markConversationRead, readConversation, readConversationFor, targetFrom, unsendMessage } from "~/lib/messages.server";
import { createSupabaseAdminClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/api.messages.$conversationId";

/**
 * What is in a conversation now: `?known=` the version on the screen, `?before=` for older messages (Phase 6A spec §8).
 * `new?kind=&job=` is one nobody has written in yet, or the real one once somebody has.
 */
export function loader({ request, params }: Route.LoaderArgs) {
  return answerInJson<ConversationAnswer | { error: string }>(request, "Reading a conversation", async (session) => {
    const { searchParams } = new URL(request.url);
    const query = conversationQuerySchema.safeParse(Object.fromEntries(searchParams));
    if (!query.success) return { body: { error: "Check the address." }, status: 400 };
    if (params.conversationId === "new") {
      const target = targetFrom(session, searchParams);
      return { body: target === null ? { kind: "gone" } : await readConversationFor(session, target, query.data.known) };
    }
    const id = normalizeId(params.conversationId);
    if (id === null) return { body: { kind: "gone" } };
    return { body: await readConversation(session, id, query.data) };
  });
}

/** Edits or unsends one's own message, marks the conversation read, or says it needs no reply. JSON in. */
export function action({ request, params }: Route.ActionArgs) {
  return answerInJson<ChangeAnswer | { error: string }>(request, "Changing a conversation", async (session) => {
    if (request.method !== "POST") return { body: { error: "Use POST." }, status: 405 };
    const id = normalizeId(params.conversationId);
    if (id === null) return { body: { error: "Not found" }, status: 404 };
    const sent: unknown = await request.json().catch(() => null);
    const change = conversationChangeSchema.safeParse(sent);
    if (!change.success) return { body: invalidMessage(change.error), status: 400 };
    switch (change.data.intent) {
      case "edit":
        return { body: await editMessage(session, change.data) };
      case "unsend":
        return { body: await unsendMessage(session, createSupabaseAdminClient(), change.data.id) };
      case "read":
        return { body: await markConversationRead(session, id, change.data.seq) };
      case "answered":
        return { body: await clearNeedsAnswer(session, id, change.data.seq) };
    }
  });
}
