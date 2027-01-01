import { NavLink } from "react-router";
import { agoLabel, forTag, previewOf, type MessageRow } from "~/lib/messages";
import { cn } from "~/lib/utils";

/** One conversation in the office's lists: the inbox and a job's card (locked mockups Main, InboxPhone and Office). */
export type InboxLineData = { to: string; title: string; line: string; when: string | null; preview: string | null; unread: boolean; forWho: string | null };

export function lineData(row: MessageRow, { to, title, line, now, timeZone }: { to: string; title: string; line: string; now: Date; timeZone: string }): InboxLineData {
  return {
    to,
    title,
    line,
    when: row.last === null ? null : agoLabel(row.last.at, now, timeZone, { waiting: row.needsAnswer }),
    preview: previewOf(row),
    unread: row.unread > 0,
    forWho: forTag(row.forOwners),
  };
}

const TAG = "hud bg-accent px-1.5 py-1 text-[10px] leading-none font-semibold whitespace-nowrap text-accent-ink";

export function InboxLine({ data, className }: { data: InboxLineData; className?: string }) {
  return (
    <NavLink
      to={data.to}
      className={({ isActive }) => cn("flex flex-col gap-1 py-3.5 text-ink no-underline hover:bg-(--cc-raised)/50", isActive && "bg-(--cc-raised) shadow-[inset_0_0_0_1px_var(--color-accent)]", className)}
    >
      <span className="flex items-baseline justify-between gap-2.5">
        <span className="min-w-0 text-[17px] leading-snug font-semibold [overflow-wrap:anywhere] lg:text-base">{data.title}</span>
        {data.when !== null && <span className="tabular shrink-0 font-hud text-[13px] whitespace-nowrap text-ink-muted">{data.when}</span>}
      </span>
      <span className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">{data.line}</span>
      {data.preview !== null && <span className={cn("truncate text-[15px] leading-[1.4]", data.unread ? "font-semibold" : "text-ink/90")}>{data.preview}</span>}
      {(data.forWho !== null || data.unread) && (
        <span className="flex flex-wrap gap-1.5 pt-0.5">
          {data.forWho !== null && <span className={TAG}>{data.forWho}</span>}
          {data.unread && <span className={TAG}>New</span>}
        </span>
      )}
    </NavLink>
  );
}
