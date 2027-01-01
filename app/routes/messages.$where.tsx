import { data, redirect } from "react-router";
import { BackToMessages, Conversation, ConversationHeader, Notice } from "~/components/messages/Conversation";
import { areaFor } from "~/lib/auth/areas";
import { requireUser } from "~/lib/auth/session.server";
import { getBrand } from "~/lib/brand.server";
import { normalizeId } from "~/lib/ids";
import { peopleLine, titleOf, type ConversationAnswer, type MessageTarget, type Viewer } from "~/lib/messages";
import { readConversation, readConversationFor, targetFrom } from "~/lib/messages.server";
import type { Route } from "./+types/messages.$where";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData.page === null ? "Messages" : titleOf(loaderData.page, loaderData.viewer) }];
}

/**
 * One conversation, by its id, or `new?kind=&job=` for one nobody has written in yet; once somebody has, that address goes
 * on to the real one. One that isn't this person's and one that doesn't exist are answered the same.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const session = await requireUser(request);
  const area = areaFor(session.user.role);
  const list = `/${area}/messages`;
  if (area === "office" || !url.pathname.startsWith(`${list}/`)) throw redirect(list, { headers: session.headers });
  const id = normalizeId(params.where);
  const target: MessageTarget | null = params.where === "new" ? targetFrom(session, url.searchParams) : null;
  const read = async (): Promise<ConversationAnswer> => {
    if (id !== null) return readConversation(session, id, {});
    return target === null ? { kind: "gone" } : readConversationFor(session, target);
  };
  const [answer, brand] = await Promise.all([read(), getBrand(session.supabase)]);
  if (brand === null) throw data("The company isn't set up yet.", { status: 503, headers: session.headers });
  const page = answer.kind === "page" ? answer.page : null;
  if (id === null && page !== null && page.id !== null) throw redirect(`${list}/${page.id}`, { headers: session.headers });
  const viewer: Viewer = { id: session.user.id, role: session.user.role };
  return data(
    { page, target, viewer, area, list, timeZone: brand.timeZone, phone: brand.phone, readAt: new Date().toISOString() },
    { status: page === null ? 404 : 200, headers: session.headers },
  );
}

export default function OneConversation({ loaderData }: Route.ComponentProps) {
  const { page, target, viewer, area, list, timeZone, phone, readAt } = loaderData;
  const tone = area === "field" ? ("daylight" as const) : ("dark" as const);
  if (page === null) {
    return (
      <div data-fills="" className="flex flex-1 flex-col">
        <ConversationHeader title="Messages" line={null} back={list} tone={tone} />
        <Notice>
          <p className="m-0">This conversation isn’t here. If you were sent a link to it, you may have been taken off the job.</p>
          <BackToMessages to={list} />
        </Notice>
      </div>
    );
  }
  // What it is about, which stays the same when its first message gives it an id.
  const about = page.kind === "private" ? (page.id ?? "") : [page.kind, page.job?.id, page.company?.id].filter((part) => part !== undefined).join(":");
  // "The office" says it all; the list's hint about what to write there isn't who reads it.
  const line = page.kind === "direct" ? null : peopleLine(page, viewer);
  return (
    <Conversation
      key={about}
      page={page}
      target={target}
      viewer={viewer}
      tone={tone}
      timeZone={timeZone}
      readAt={readAt}
      phone={phone}
      header={<ConversationHeader title={titleOf(page, viewer)} line={line} back={list} tone={tone} locked={page.kind === "private"} />}
      back={list}
      draftKey={`message:${viewer.id}:${about}`}
    />
  );
}
