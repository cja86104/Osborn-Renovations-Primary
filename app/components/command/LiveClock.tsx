import { useEffect, useState } from "react";
import { formatClock } from "~/lib/clock";
import { cn } from "~/lib/utils";

type LiveClockProps = { timeZone: string | undefined; showDate?: boolean; className?: string };

/**
 * Ticks every second in the company time zone. The server and the first client render show an empty
 * clock, so the server's time never has to match the browser's (no hydration mismatch).
 */
export function LiveClock({ timeZone, showDate = true, className }: LiveClockProps) {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => {
      window.clearInterval(id);
    };
  }, []);

  const shown = now === null ? null : formatClock(now, timeZone);
  return (
    <span className={cn("flex items-baseline gap-3", className)}>
      <time
        dateTime={now?.toISOString()}
        className="hud tabular min-w-[8ch] text-2xl font-semibold tracking-[0.04em] text-ink lg:text-[28px]"
      >
        {shown?.time ?? ""}
      </time>
      {showDate && <span className="hud hidden text-xs text-ink-muted md:inline">{shown?.date ?? ""}</span>}
    </span>
  );
}
