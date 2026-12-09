import { Link } from "react-router";
import { Panel } from "~/components/command/Panel";
import { BellIcon, ChevronIcon } from "~/components/command/PanelIcons";
import type { NotificationSummary } from "~/lib/notifications.server";

function Row({ title, body, when }: { title: string; body: string | null; when: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex items-baseline justify-between gap-3">
        <span className="truncate text-[17px] font-medium">{title}</span>
        <span className="shrink-0 text-xs text-ink-muted">{when}</span>
      </span>
      {body !== null && <span className="line-clamp-2 text-[15px] text-ink-muted">{body}</span>}
    </div>
  );
}

/** The latest notifications with a "View all" link (locked mockups). */
export function NotificationsPanel({ items, viewAllTo, className }: { items: NotificationSummary[]; viewAllTo: string; className?: string }) {
  return (
    <Panel
      title="Notifications"
      icon={<BellIcon />}
      className={className}
      aside={
        <Link to={viewAllTo} className="-my-2 inline-flex min-h-11 items-center px-2 text-ink hover:text-accent">
          View all
        </Link>
      }
      bodyClassName="p-0"
    >
      {items.length === 0 ? (
        <p className="m-0 p-4 text-[15px] text-ink-muted">Nothing yet</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-line p-0">
          {items.map((n) => (
            <li key={n.id}>
              {n.link === null ? (
                <div className="flex gap-3 px-4 py-3">
                  <Row title={n.title} body={n.body} when={n.when} />
                </div>
              ) : (
                <Link to={n.link} className="flex items-center gap-3 px-4 py-3 text-ink hover:bg-paper-deep">
                  <Row title={n.title} body={n.body} when={n.when} />
                  <ChevronIcon />
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
