import { describe, expect, it } from "vitest";
import { JOB_STATUSES, jobStatusLabel, jobStatusTone } from "~/lib/jobs";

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

describe("jobStatusTone", () => {
  it("gives every status a tone of its own kind (never neutral)", () => {
    for (const status of JOB_STATUSES) expect(jobStatusTone(status), status).not.toBe("neutral");
  });
  it("follows the locked Command Center mockup", () => {
    expect(jobStatusTone("in_progress")).toBe("progress");
    expect(jobStatusTone("scheduled")).toBe("scheduled");
    expect(jobStatusTone("punch_list")).toBe("finishing");
    expect(jobStatusTone("pre_construction")).toBe("estimate");
    expect(jobStatusTone("on_hold")).toBe("hold");
    expect(jobStatusTone("complete")).toBe("done");
    expect(jobStatusTone("warranty")).toBe("done");
  });
  it("an unknown status is neutral", () => {
    expect(jobStatusTone("something_new")).toBe("neutral");
  });
});
