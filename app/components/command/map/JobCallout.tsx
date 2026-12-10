import { jobStatusLabel } from "~/lib/jobs";
import type { MapJob } from "~/lib/job-site";

/** The tag beside a job's column: name over its status in HUD caps (locked mockup). A real button. */
export function JobCallout({ job, onSelect }: { job: MapJob; onSelect: (jobId: string) => void }) {
  const status = jobStatusLabel(job.status);
  return (
    <button
      type="button"
      data-job-id={job.id}
      aria-label={`${job.name}, ${status}`}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(job.id);
      }}
      className="flex max-w-56 cursor-pointer flex-col items-start border border-accent bg-(--cc-deep)/92 px-2.5 py-1 text-left text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <span className="w-full truncate font-heading text-[15px] leading-tight">{job.name}</span>
      <span className="hud text-[10px] text-ink-muted">{status}</span>
    </button>
  );
}
