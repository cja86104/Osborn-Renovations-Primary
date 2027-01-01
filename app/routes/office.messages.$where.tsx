import { data, Link, redirect, useOutletContext, type ShouldRevalidateFunctionArgs } from "react-router";
import { Conversation, ConversationHeader, NoSuchConversation } from "~/components/messages/Conversation";
import { NewMessage, NewMessageOnJob } from "~/components/messages/NewMessage";
import { requireArea } from "~/lib/auth/area-guard.server";
import { getCompanyPublic } from "~/lib/company.server";
import { normalizeId } from "~/lib/ids";
import { peopleLine, titleOf, type ConversationAnswer, type Message, type Viewer } from "~/lib/messages";
import { findRecipients, jobTargets, readConversation, readConversationFor, targetFrom } from "~/lib/messages.server";
import type { Route } from "./+types/office.messages.$where";
import type { InboxContext } from "./office.messages";

const LIST = "/office/messages";

export function meta({ loaderData }: Route.MetaArgs) {
  const title = loaderData.view === "conversation" ? titleOf(loaderData.page, loaderData.viewer) : loaderData.view === "gone" ? "Messages" : "New message";
  return [{ title: `${title} · Command Center` }];
}

/** Changing what the list shows leaves what is open as it is. */
export function shouldRevalidate({ currentUrl, nextUrl, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs): boolean {
  const open = (url: URL) => {
    const query = new URLSearchParams(url.search);
    query.delete("show");
    return `${url.pathname}?${query.toString()}`;
  };
  return defaultShouldRevalidate && open(currentUrl) !== open(nextUrl);
}

/**
 * One conversation by its id; `new`, a new message: who it is for (`?job=` for one job's people), then `?kind=…` for one
 * nobody has written in yet, which goes on to the real one once somebody has.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const query = new URL(request.url).searchParams;
  const answer = <T,>(body: T, status = 200) => data(body, { status, headers: session.headers });
  const gone = () => answer({ view: "gone" as const }, 404);

  if (params.where === "new" && !query.has("kind")) {
    if (!query.has("job")) return answer({ view: "find" as const, recipients: await findRecipients(session, "") });
    const jobId = normalizeId(query.get("job") ?? "");
    const found = jobId === null ? null : await jobTargets(session, jobId);
    return found === null ? gone() : answer({ view: "job" as const, ...found });
  }

  const id = normalizeId(params.where);
  const target = params.where === "new" ? targetFrom(session, query) : null;
  const read = async (): Promise<ConversationAnswer> => {
    if (id !== null) return readConversation(session, id, {});
    return target === null ? { kind: "gone" } : readConversationFor(session, target);
  };
  const [read1, company] = await Promise.all([read(), getCompanyPublic(session.supabase)]);
  if (read1.kind !== "page") return gone();
  const { page } = read1;
  const show = query.get("show");
  if (id === null && page.id !== null) throw redirect(`${LIST}/${page.id}${show === null ? "" : `?${new URLSearchParams({ show }).toString()}`}`, { headers: session.headers });
  const viewer: Viewer = { id: session.user.id, role: session.user.role };
  return answer({ view: "conversation" as const, page, target, viewer, timeZone: company?.timezone ?? "UTC", readAt: new Date().toISOString() });
}

export default function OfficeConversation({ loaderData }: Route.ComponentProps) {
  const { all, listAddress, filter } = useOutletContext<InboxContext>();
  switch (loaderData.view) {
    case "find":
      return <NewMessage first={loaderData.recipients} />;
    case "job":
      return <NewMessageOnJob key={loaderData.job.id} job={loaderData.job} targets={loaderData.targets} />;
    case "gone":
      return <NoSuchConversation back={listAddress} />;
    case "conversation":
  }
  const { page, target, viewer, timeZone, readAt } = loaderData;
  // What it is about, which stays the same when its first message gives it an id.
  const about = page.kind === "private" ? (page.id ?? "") : [page.kind, page.job?.id, page.company?.id, page.person?.id].filter((part) => part !== undefined).join(":");
  // Someone else may have pressed No reply needed. The list says so: all that wait are in it, so one that isn't there
  // was answered, unless its message came after the list did.
  const answered = (id: string, newest: Message) => {
    const row = all.rows.find((r) => r.id === id);
    if (row === undefined) return Date.parse(newest.sentAt) < Date.parse(all.readAt);
    return !row.needsAnswer && (row.last?.seq ?? 0) >= newest.seq;
  };
  const line = peopleLine(page, viewer);
  const job = page.kind === "team" || page.job === null ? null : page.job;
  return (
    <Conversation
      key={about}
      page={page}
      target={target}
      viewer={viewer}
      tone="dark"
      timeZone={timeZone}
      readAt={readAt}
      phone={null}
      header={(tools) => (
        <ConversationHeader
          title={titleOf(page, viewer)}
          line={
            page.kind === "team" && page.job !== null ? (
              <Link to={`/office/jobs/${page.job.id}`} className="text-accent underline underline-offset-4">{line}</Link>
            ) : job === null ? (
              line
            ) : (
              <>
                {line.slice(0, line.length - job.name.length)}
                <Link to={`/office/jobs/${job.id}`} className="text-accent underline underline-offset-4">{job.name}</Link>
              </>
            )
          }
          back={listAddress}
          tone="dark"
          tools={tools}
          locked={page.kind === "private"}
        />
      )}
      back={listAddress}
      draftKey={`message:${viewer.id}:${about}`}
      answered={answered}
      {...(page.kind === "private" && viewer.role === "owner"
        ? {
            under: (
              <Link to={`${LIST}/${page.id ?? ""}/people${filter}`} className="flex min-h-12 items-center justify-center border border-line-strong px-4 text-[15px] font-medium text-ink no-underline hover:border-accent">
                People
              </Link>
            ),
          }
        : {})}
    />
  );
}
