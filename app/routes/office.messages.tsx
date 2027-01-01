import { data, Outlet, useParams, useSearchParams, type ShouldRevalidateFunctionArgs } from "react-router";
import { Inbox } from "~/components/messages/Inbox";
import { requireArea } from "~/lib/auth/area-guard.server";
import { getCompanyPublic } from "~/lib/company.server";
import type { InboxAnswer } from "~/lib/inbox-watch";
import { inboxShow, type Viewer } from "~/lib/messages";
import { activeOwners, readInbox } from "~/lib/messages.server";
import { useInbox } from "~/lib/use-inbox";
import type { Route } from "./+types/office.messages";

export function meta() {
  return [{ title: "Messages · Command Center" }];
}

/** The list asks for itself once it is open (useInbox), so moving between conversations and filters never reads it again. */
export function shouldRevalidate({ formMethod, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs): boolean {
  return formMethod !== undefined && formMethod !== "GET" && defaultShouldRevalidate;
}

/** Messages for owner and office (Phase 6A spec §6). */
export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const [inbox, owners, company] = await Promise.all([readInbox(session), activeOwners(session), getCompanyPublic(session.supabase)]);
  const viewer: Viewer = { id: session.user.id, role: session.user.role };
  return data({ inbox, owners, viewer, timeZone: company?.timezone ?? "UTC" }, { headers: session.headers });
}

/** What an open conversation needs from the list beside it. */
export type InboxContext = { all: InboxAnswer; listAddress: string };

/** The list beside what is open on a desktop; on a phone, one at a time (locked mockups Main, InboxPhone and ThreadPhone). */
export default function OfficeMessages({ loaderData }: Route.ComponentProps) {
  const { inbox, owners, viewer, timeZone } = loaderData;
  const { state, watch } = useInbox(inbox);
  const [query] = useSearchParams();
  const show = inboxShow(query.get("show"));
  const beside = useParams().where !== undefined;
  const context: InboxContext = { all: state.all, listAddress: show === "all" ? "/office/messages" : `/office/messages?show=${show}` };
  return (
    <div data-fills="" data-wide="" className="flex min-w-0 flex-1 flex-col lg:flex-row">
      <Inbox
        state={state}
        watch={watch}
        show={show}
        viewer={viewer}
        owners={owners}
        timeZone={timeZone}
        beside={beside}
        className={`lg:sticky lg:top-[calc(var(--titlebar-h)+0.75rem)] lg:h-[calc(100dvh-var(--titlebar-h)-1.5rem)] lg:w-[min(36%,440px)] lg:shrink-0 lg:overflow-y-auto lg:border-r lg:border-line ${beside ? "hidden lg:flex" : ""}`}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Outlet context={context} />
      </div>
    </div>
  );
}
