import { data, redirect, useOutletContext } from "react-router";
import { z } from "zod";
import { ChannelPeople } from "~/components/messages/ChannelPeople";
import { NoSuchConversation } from "~/components/messages/Conversation";
import { requireArea } from "~/lib/auth/area-guard.server";
import { normalizeId } from "~/lib/ids";
import { SEND_REFUSALS, type ChangeAnswer } from "~/lib/messages";
import { addToChannel, channelPeople, closeChannel, peopleForChannels, removeFromChannel } from "~/lib/messages.server";
import { tellMessagesRead } from "~/lib/use-unread-messages";
import type { Route } from "./+types/office.messages.$where.people";
import type { InboxContext } from "./office.messages";

export function meta() {
  return [{ title: "Messages · Command Center" }];
}

/** Who is in a private channel. Anyone but an owner who is in it gets what they would for one that isn't there. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const id = normalizeId(params.where);
  const channel = id === null ? null : await channelPeople(session, id);
  if (id === null || channel === null) return data({ channel: null }, { status: 404, headers: session.headers });
  const inIt = new Set(channel.people.map((p) => p.id));
  const others = channel.closed ? [] : (await peopleForChannels(session)).filter((p) => !inIt.has(p.id));
  return data({ channel: { id, ...channel, others, me: session.user.id } }, { headers: session.headers });
}

const changeSchema = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("add"), person: z.uuid() }),
  z.object({ intent: z.literal("remove"), person: z.uuid() }),
  z.object({ intent: z.literal("close") }),
]);

export async function action({ request, params }: Route.ActionArgs) {
  const session = await requireArea(request, "office");
  const reply = (answer: ChangeAnswer, status: number) => data(answer, { status, headers: session.headers });
  const id = normalizeId(params.where);
  if (id === null) return reply({ ok: false, reason: "gone", message: SEND_REFUSALS.gone }, 404);
  const change = changeSchema.safeParse(Object.fromEntries(await request.formData()));
  if (!change.success) return reply({ ok: false, reason: "invalid", message: "That didn’t work. Reload the page, then try again." }, 400);
  const run = (): Promise<ChangeAnswer> => {
    switch (change.data.intent) {
      case "add":
        return addToChannel(session, id, change.data.person);
      case "remove":
        return removeFromChannel(session, id, change.data.person);
      case "close":
        return closeChannel(session, id);
    }
  };
  const answer = await run();
  if (!answer.ok) return reply(answer, 409);
  // Having left, there is nothing here to go back to.
  if (change.data.intent === "remove" && change.data.person === session.user.id) throw redirect("/office/messages", { headers: session.headers });
  return reply(answer, 200);
}

/** With no signal it says so and stays; the error status keeps the router from reloading the page, which would fail too. */
export async function clientAction({ serverAction }: Route.ClientActionArgs) {
  try {
    return await serverAction();
  } catch (error) {
    if (error instanceof Response) {
      tellMessagesRead();
      throw error;
    }
    const lost: ChangeAnswer = { ok: false, reason: "invalid", message: "No answer came back. Check your signal, then try again." };
    return data(lost, { status: 503 });
  }
}

export default function People({ loaderData }: Route.ComponentProps) {
  const { listAddress, filter } = useOutletContext<InboxContext>();
  const { channel } = loaderData;
  if (channel === null) return <NoSuchConversation back={listAddress} />;
  return (
    <div className="mx-auto w-full max-w-xl px-4 py-5 lg:px-8 lg:py-6.5">
      <ChannelPeople key={channel.id} {...channel} back={`/office/messages/${channel.id}${filter}`} />
    </div>
  );
}
