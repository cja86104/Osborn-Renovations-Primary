export type ClockReading = { time: string; meridiem: "AM" | "PM"; date: string };

/**
 * The title-bar clock as the locked mockups draw it: 12-hour time ("10:24"), AM/PM, and a short date in HUD
 * caps ("THU, JAN 28"), in the given IANA time zone (device zone when undefined).
 */
export function formatClock(now: Date, timeZone: string | undefined): ClockReading {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h12",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  const meridiem = part("dayPeriod").toUpperCase() === "PM" ? "PM" : "AM";
  return {
    time: `${part("hour")}:${part("minute")}`,
    meridiem,
    date: `${part("weekday")}, ${part("month")} ${part("day")}`.toUpperCase(),
  };
}

/** The calendar date (YYYY-MM-DD) at `now` in the given IANA time zone. */
export function todayIn(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** The field "Today" date line ("Fri, June 11") in the given IANA time zone. */
export function formatDay(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "long", day: "numeric" }).format(now);
}

/** "Dec 4, 2026": a calendar date in the company's time zone, the same on the server and in the browser. */
export function formatDate(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", year: "numeric" }).format(at);
}

/** "Mar 4, 2027, 2:48 PM" in the company's time zone. Put together from parts: browsers and the server space it differently. */
export function formatDateTime(at: Date, timeZone: string): string {
  const { time, meridiem } = formatClock(at, timeZone);
  return `${formatDate(at, timeZone)}, ${time} ${meridiem}`;
}
