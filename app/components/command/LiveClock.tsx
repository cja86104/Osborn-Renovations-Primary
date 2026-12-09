import { useEffect, useState } from "react";
import { formatClock } from "~/lib/clock";
import { cn } from "~/lib/utils";

type LiveClockProps = { timeZone: string | undefined; showDate?: boolean; className?: string };

/**
 * The 12-hour clock with its HUD date line (locked mockups), in the company time zone. The server and the first
 * client render show an empty clock, so the server's time never has to match the browser's (no hydration mismatch).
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
    <span className={cn("flex flex-col items-end leading-none", className)}>
      <time dateTime={now?.toISOString()} className="hud tabular min-w-[7ch] text-right text-ink">
        <span className="text-2xl font-semibold tracking-[0.04em] lg:text-[32px]">{shown?.time ?? ""}</span>
        {shown !== null && <span className="ml-1.5 text-sm font-semibold lg:text-lg">{shown.meridiem}</span>}
      </time>
      {showDate && <span className="hud mt-1.5 hidden text-[11px] tracking-[0.18em] text-ink-muted md:inline">{shown?.date ?? ""}</span>}
    </span>
  );
}
