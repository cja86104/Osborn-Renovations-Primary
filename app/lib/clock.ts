/** The title-bar clock: 24-hour time and a long date, in the given IANA time zone (device zone when undefined). */
export function formatClock(now: Date, timeZone: string | undefined): { time: string; date: string } {
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(now);
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(now);
  return { time, date };
}

/** The calendar date (YYYY-MM-DD) at `now` in the given IANA time zone. */
export function todayIn(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
