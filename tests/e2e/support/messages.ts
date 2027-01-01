import type { MessageTarget } from "~/lib/messages";
import { adminClient } from "../../integration/support/clients";
import { signInAs, type TestIdentity } from "../../integration/support/identities";

/** Writes a message as this person, through the same function the app uses. Its conversation. */
export async function writeMessage(by: TestIdentity, to: MessageTarget, body: string): Promise<string> {
  const { data, error } = await (await signInAs(by)).rpc("send_message", { p_id: crypto.randomUUID(), p_to: to, p_body: body });
  if (error !== null) throw new Error(`send_message: ${error.message}`);
  const answer = data as { ok: boolean; conversation?: string };
  if (!answer.ok || answer.conversation === undefined) throw new Error(`send_message: ${JSON.stringify(data)}`);
  return answer.conversation;
}

/** What Postgres holds of a conversation, oldest first. */
export async function messagesIn(conversation: string) {
  const { data, error } = await adminClient().from("messages").select("id, body, for_owner, edited_at, unsent_at, message_files(name)").eq("conversation_id", conversation).order("seq");
  if (error !== null) throw new Error(error.message);
  return data;
}

/** The conversation a screen is on, once it has one. */
export async function conversationOf(filter: { job: string; kind: string } | { person: string }): Promise<string | null> {
  const read = adminClient().from("conversations").select("id");
  const { data, error } = await ("person" in filter ? read.eq("person_id", filter.person) : read.eq("job_id", filter.job).eq("kind", filter.kind)).maybeSingle();
  if (error !== null) throw new Error(error.message);
  return data?.id ?? null;
}
