import { data, redirect, useActionData, useNavigation, useOutletContext } from "react-router";
import { ChannelForm } from "~/components/messages/ChannelForm";
import { requireArea } from "~/lib/auth/area-guard.server";
import type { RequiredSession } from "~/lib/auth/session.server";
import { channelSchema, createChannel, peopleForChannels } from "~/lib/messages.server";
import { tellMessagesRead } from "~/lib/use-unread-messages";
import type { Route } from "./+types/office.messages.channel";
import type { InboxContext } from "./office.messages";

export function meta() {
  return [{ title: "New private channel · Command Center" }];
}

/** Owners only (Phase 6A spec §6): anyone else goes back to the list. */
async function ownerSession(request: Request): Promise<RequiredSession> {
  const session = await requireArea(request, "office");
  if (session.user.role !== "owner") throw redirect("/office/messages", { headers: session.headers });
  return session;
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await ownerSession(request);
  return data({ people: await peopleForChannels(session) }, { headers: session.headers });
}

export async function action({ request }: Route.ActionArgs) {
  const session = await ownerSession(request);
  const form = await request.formData();
  const input = channelSchema.safeParse({ name: form.get("name"), people: form.getAll("people") });
  if (!input.success) return data({ error: input.error.issues.find((i) => i.code === "custom")?.message ?? "Check who you picked, then try again." }, { status: 400, headers: session.headers });
  const made = await createChannel(session, input.data);
  if (!made.ok) return data({ error: made.message }, { status: 409, headers: session.headers });
  throw redirect(`/office/messages/${made.conversation}?show=private`, { headers: session.headers });
}

/** With no signal the form says so and stays, with the name and the picks. It may have been made and only the answer lost. */
export async function clientAction({ serverAction }: Route.ClientActionArgs) {
  try {
    return await serverAction();
  } catch (error) {
    if (error instanceof Response) {
      tellMessagesRead();
      throw error;
    }
    return data({ error: "No answer came back. Check your signal, and look under Private channels before you try again, so it isn’t made twice." }, { status: 503 });
  }
}

export default function NewChannel({ loaderData }: Route.ComponentProps) {
  const refusal = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const { listAddress } = useOutletContext<InboxContext>();
  return (
    <div className="mx-auto w-full max-w-xl px-4 py-5 lg:px-8 lg:py-6.5">
      <ChannelForm people={loaderData.people} busy={busy} error={busy ? null : (refusal?.error ?? null)} back={listAddress} />
    </div>
  );
}
