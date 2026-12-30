import { describe, expect, it } from "vitest";
import { formatClock, formatDate, formatDateTime, formatDay, todayIn } from "~/lib/clock";

describe("formatClock", () => {
  it("shows 12-hour time, AM/PM and the short HUD date in the company time zone", () => {
    expect(formatClock(new Date("2027-01-28T15:24:09Z"), "America/New_York")).toEqual({
      time: "10:24",
      meridiem: "AM",
      date: "THU, JAN 28",
    });
  });

  it("midnight is 12:00 AM and noon is 12:00 PM", () => {
    expect(formatClock(new Date("2027-01-28T05:00:00Z"), "America/New_York")).toMatchObject({ time: "12:00", meridiem: "AM" });
    expect(formatClock(new Date("2027-01-28T17:00:00Z"), "America/New_York")).toMatchObject({ time: "12:00", meridiem: "PM" });
  });

  it("an afternoon hour has no leading zero", () => {
    expect(formatClock(new Date("2027-01-28T20:07:00Z"), "America/New_York")).toMatchObject({ time: "3:07", meridiem: "PM" });
  });

  it("rolls the date over in a time zone ahead of UTC", () => {
    expect(formatClock(new Date("2026-12-08T13:05:09Z"), "Pacific/Auckland").date).toBe("WED, DEC 9");
  });

  it("uses the device time zone when none is given", () => {
    const now = new Date("2026-12-08T13:05:09Z");
    const local = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hourCycle: "h12" })
      .formatToParts(now)
      .filter((p) => p.type === "hour" || p.type === "minute")
      .map((p) => p.value)
      .join(":");
    expect(formatClock(now, undefined).time).toBe(local);
  });
});

describe("todayIn", () => {
  it("gives the calendar date in the company time zone", () => {
    const lateEvening = new Date("2026-12-09T03:30:00Z");
    expect(todayIn(lateEvening, "America/New_York")).toBe("2026-12-08");
    expect(todayIn(lateEvening, "Europe/London")).toBe("2026-12-09");
  });
});

describe("formatDay", () => {
  it("gives the field Today line in the company time zone", () => {
    expect(formatDay(new Date("2027-06-11T14:00:00Z"), "America/New_York")).toBe("Fri, June 11");
  });
  it("uses the company's date late in the evening", () => {
    expect(formatDay(new Date("2027-06-12T02:30:00Z"), "America/New_York")).toBe("Fri, June 11");
  });
});

describe("formatDate", () => {
  it("writes the calendar date in the company's time zone", () => {
    // 02:30 UTC on 5 Dec is still 4 Dec in New York.
    expect(formatDate(new Date("2026-12-05T02:30:00Z"), "America/New_York")).toBe("Dec 4, 2026");
    expect(formatDate(new Date("2026-12-05T02:30:00Z"), "UTC")).toBe("Dec 5, 2026");
  });
});

describe("formatDateTime", () => {
  it("writes the day and time in the company's time zone, with ordinary spaces only", () => {
    expect(formatDateTime(new Date("2027-03-04T19:48:00Z"), "America/New_York")).toBe("Mar 4, 2027, 2:48 PM");
    expect(formatDateTime(new Date("2027-03-05T03:05:00Z"), "America/New_York")).toBe("Mar 4, 2027, 10:05 PM");
  });
});
