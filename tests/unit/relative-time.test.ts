import { describe, expect, it } from "vitest";
import { relativeTime } from "~/lib/relative-time";

const NOW = new Date("2026-12-08T15:00:00Z");

describe("relativeTime", () => {
  it("says just now under a minute", () => {
    expect(relativeTime(new Date("2026-12-08T14:59:30Z"), NOW)).toBe("just now");
  });
  it("counts minutes", () => {
    expect(relativeTime(new Date("2026-12-08T14:55:00Z"), NOW)).toBe("5 minutes ago");
  });
  it("counts hours", () => {
    expect(relativeTime(new Date("2026-12-08T12:00:00Z"), NOW)).toBe("3 hours ago");
  });
  it("says yesterday for one day", () => {
    expect(relativeTime(new Date("2026-12-07T15:00:00Z"), NOW)).toBe("yesterday");
  });
  it("counts days up to a week", () => {
    expect(relativeTime(new Date("2026-12-04T15:00:00Z"), NOW)).toBe("4 days ago");
  });
});
