import { describe, expect, it } from "vitest";
import { formatClock, todayIn } from "~/lib/clock";

describe("formatClock", () => {
  it("shows 24-hour time and the long date in the company time zone", () => {
    expect(formatClock(new Date("2026-12-08T13:05:09Z"), "America/New_York")).toEqual({
      time: "08:05:09",
      date: "Tuesday, Dec 8, 2026",
    });
  });

  it("rolls the date over in a time zone ahead of UTC", () => {
    expect(formatClock(new Date("2026-12-08T13:05:09Z"), "Pacific/Auckland").date).toBe("Wednesday, Dec 9, 2026");
  });

  it("uses the device time zone when none is given", () => {
    const now = new Date("2026-12-08T13:05:09Z");
    const local = new Intl.DateTimeFormat("en-US", { hour: "2-digit", hourCycle: "h23" }).format(now);
    expect(formatClock(now, undefined).time.slice(0, 2)).toBe(local);
  });
});

describe("todayIn", () => {
  it("gives the calendar date in the company time zone", () => {
    const lateEvening = new Date("2026-12-09T03:30:00Z");
    expect(todayIn(lateEvening, "America/New_York")).toBe("2026-12-08");
    expect(todayIn(lateEvening, "Europe/London")).toBe("2026-12-09");
  });
});
