import { describe, expect, it } from "vitest";
import { pickJob } from "~/lib/portal";

const jobs = [
  { id: "a", created_at: "2026-11-01T10:00:00Z" },
  { id: "b", created_at: "2026-12-01T10:00:00Z" },
  { id: "c", created_at: "2026-10-01T10:00:00Z" },
];

describe("pickJob", () => {
  it("the requested job when the homeowner is on it", () => {
    expect(pickJob(jobs, "c")?.id).toBe("c");
  });
  it("the newest job when the requested one is not theirs", () => {
    expect(pickJob(jobs, "zzz")?.id).toBe("b");
  });
  it("the newest job when none is requested", () => {
    expect(pickJob(jobs, null)?.id).toBe("b");
  });
  it("null when they have no jobs", () => {
    expect(pickJob([], "a")).toBeNull();
  });
});
