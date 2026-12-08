import { describe, expect, it } from "vitest";
import { jobStatusLabel } from "~/lib/jobs";

describe("jobStatusLabel", () => {
  it("labels every Phase 7 status for people", () => {
    expect(jobStatusLabel("pre_construction")).toBe("Pre-construction");
    expect(jobStatusLabel("scheduled")).toBe("Scheduled");
    expect(jobStatusLabel("in_progress")).toBe("In progress");
    expect(jobStatusLabel("on_hold")).toBe("On hold");
    expect(jobStatusLabel("punch_list")).toBe("Punch list");
    expect(jobStatusLabel("complete")).toBe("Complete");
    expect(jobStatusLabel("warranty")).toBe("Warranty");
  });
  it("shows an unknown value as-is rather than hiding it", () => {
    expect(jobStatusLabel("something_new")).toBe("something_new");
  });
});
