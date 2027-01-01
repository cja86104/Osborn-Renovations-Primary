import { useId } from "react";
import { Link } from "react-router";
import { Panel } from "~/components/command/Panel";
import { InboxLine, type InboxLineData } from "~/components/messages/InboxLine";

/** The job panel's Messages card (Phase 6A spec §6; locked mockup Office): this job's conversations, and a new one. */
export function JobMessagesCard({ jobId, lines, waiting }: { jobId: string; lines: InboxLineData[]; waiting: number }) {
  const headingId = useId();
  return (
    <Panel
      title="Messages"
      headingId={headingId}
      aside={waiting > 0 && <span className="bg-accent px-1.5 py-1 text-[10px] leading-none font-semibold whitespace-nowrap text-accent-ink">{waiting === 1 ? "1 needs an answer" : `${String(waiting)} need an answer`}</span>}
      bodyClassName="px-4 pt-0 pb-4"
    >
      {lines.length === 0 ? (
        <p className="m-0 py-4 text-[15px] leading-normal text-ink">Nobody has written about this job yet.</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-line border-b border-line p-0">
          {lines.map((line) => (
            <li key={line.to}>
              <InboxLine data={line} />
            </li>
          ))}
        </ul>
      )}
      <Link to={`/office/messages/new?job=${jobId}`} className={`flex min-h-12 items-center justify-center border border-line-strong px-4 text-[15px] font-medium text-ink no-underline hover:border-accent ${lines.length === 0 ? "" : "mt-3.5"}`}>
        New message
      </Link>
    </Panel>
  );
}
