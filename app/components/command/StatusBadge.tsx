import { type JobStatusTone, jobStatusLabel, jobStatusTone } from "~/lib/jobs";
import { cn } from "~/lib/utils";

/**
 * Status colors from spec §5.3 and the locked Command Center mockup; always shown with the status's words. In
 * progress and scheduled follow the installation's accent and ink; the others are product status colors.
 */
export const TONE_CLASSES: Record<JobStatusTone, { badge: string; dot: string }> = {
  progress: { badge: "border-accent text-accent bg-accent/15", dot: "bg-accent" },
  scheduled: { badge: "border-ink/70 text-ink bg-ink/10", dot: "bg-ink" },
  estimate: { badge: "border-[#6F8FB8] text-[#A9C0DE] bg-[#6F8FB8]/15", dot: "bg-[#6F8FB8]" },
  finishing: { badge: "border-[#7FAE6E] text-[#A9D69A] bg-[#7FAE6E]/15", dot: "bg-[#7FAE6E]" },
  hold: { badge: "border-[#E58A3A] text-[#F2A66A] bg-[#E58A3A]/15", dot: "bg-[#E58A3A]" },
  done: { badge: "border-[#A9B6C8]/70 text-[#A9B6C8] bg-[#A9B6C8]/10", dot: "bg-[#A9B6C8]" },
  warranty: { badge: "border-[#4FA39A] text-[#8FD3CB] bg-[#4FA39A]/15", dot: "bg-[#4FA39A]" },
  neutral: { badge: "border-line-strong text-ink-muted", dot: "bg-ink-muted" },
};

/** An outlined status pill in HUD caps, as in the locked mockups. */
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <span
      className={cn(
        "hud inline-flex min-h-7 shrink-0 items-center rounded-sm border px-2.5 text-[11px] font-semibold",
        TONE_CLASSES[jobStatusTone(status)].badge,
        className,
      )}
    >
      {jobStatusLabel(status)}
    </span>
  );
}

/** The colored dot beside a status in the Job Status panel (decorative: the label carries the meaning). */
export function StatusDot({ status }: { status: string }) {
  return <span aria-hidden="true" className={cn("size-3.5 shrink-0 rounded-full", TONE_CLASSES[jobStatusTone(status)].dot)} />;
}
