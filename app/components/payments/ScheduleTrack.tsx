import type { TrackSegment } from "~/lib/payments";
import { cn } from "~/lib/utils";

const LOOK: Record<TrackSegment["state"], string> = {
  paid: "bg-accent",
  processing: "border border-accent bg-[repeating-linear-gradient(135deg,var(--color-accent)_0_4px,transparent_4px_9px)]",
  due: "border border-accent bg-accent/15",
  problem: "border border-danger bg-danger/20",
  next: "border border-line-strong",
};

/** The contract bar (locked mockups, Phase 5A): one piece per payment, as wide as its share of the price. */
export function ScheduleTrack({ segments, label }: { segments: readonly TrackSegment[]; label: string }) {
  return (
    <div role="img" aria-label={label} className="flex h-3.5 gap-1">
      {segments.map((s, i) => (
        <span key={i} className={cn("min-w-1.5 basis-0", LOOK[s.state])} style={{ flexGrow: s.cents }} />
      ))}
    </div>
  );
}
