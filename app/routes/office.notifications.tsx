import { data, Link } from "react-router";
import { Panel } from "~/components/command/Panel";
import { EmptyState } from "~/components/shell/PageHeader";
import { safeRedirectPath } from "~/lib/auth/redirects";
import { requireUser } from "~/lib/auth/session.server";
import { getCompanyPublic } from "~/lib/company.server";
import { listNotifications, markRead } from "~/lib/notifications.server";
import type { Route } from "./+types/office.notifications";

export function meta() {
  return [{ title: "Notifications" }];
}

/** Opening the list marks what it shows as read; the items keep their "New" marker for this view. */
export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireUser(request);
  const [items, company] = await Promise.all([listNotifications(session, { limit: 50 }), getCompanyPublic(session.supabase)]);
  await markRead(
    session,
    items.filter((n) => n.read_at === null).map((n) => n.id),
  );
  return data(
    {
      timezone: company?.timezone ?? "UTC",
      items: items.map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body,
        // The database only accepts site paths; checked again here so a bad link is shown as plain text.
        link: n.link_path === null ? null : safeRedirectPath(n.link_path, "") || null,
        createdAt: n.created_at,
        isNew: n.read_at === null,
      })),
    },
    { headers: session.headers },
  );
}

export default function Notifications({ loaderData }: Route.ComponentProps) {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: loaderData.timezone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    <>
      <Panel title="Notifications" headingLevel={1} bodyClassName="p-0">
        {loaderData.items.length === 0 ? (
          <div className="p-4">
            <EmptyState title="Nothing yet">New activity on your jobs and account will show up here.</EmptyState>
          </div>
        ) : (
          <ul className="m-0 list-none divide-y divide-line p-0">
            {loaderData.items.map((n) => {
              const content = (
                <div className="flex items-start justify-between gap-4 px-4 py-3.5">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="font-medium">{n.title}</p>
                    {n.body !== null && <p className="text-[15px] text-ink-muted">{n.body}</p>}
                    <p className="text-sm text-ink-muted">{format.format(new Date(n.createdAt))}</p>
                  </div>
                  {n.isNew && <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-ink">New</span>}
                </div>
              );
              return (
                <li key={n.id}>
                  {n.link !== null ? (
                    <Link to={n.link} className="block hover:bg-paper">
                      {content}
                    </Link>
                  ) : (
                    content
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </>
  );
}
