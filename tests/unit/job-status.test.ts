import { describe, expect, it } from "vitest";
import { JOB_STATUSES, jobStatusLabel, jobStatusTone, toneColor } from "~/lib/jobs";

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
    expect(jobStatusTone("warranty")).toBe("warranty");
  });
  it("Warranty has its own tone, apart from Complete (9 Dec 2026)", () => {
    expect(jobStatusTone("warranty")).not.toBe(jobStatusTone("complete"));
  });
  it("an unknown status is neutral", () => {
    expect(jobStatusTone("something_new")).toBe("neutral");
  });
});

describe("toneColor", () => {
  const ACCENT = "#C8A878";
  it("in progress follows the installation's accent; the rest are fixed status colors", () => {
    expect(toneColor("progress", ACCENT)).toBe(ACCENT);
    expect(toneColor("progress", "#B87333")).toBe("#B87333");
    expect(toneColor("scheduled", ACCENT)).toBe("#EFE6D6");
    expect(toneColor("estimate", ACCENT)).toBe("#6F8FB8");
    expect(toneColor("finishing", ACCENT)).toBe("#7FAE6E");
    expect(toneColor("hold", ACCENT)).toBe("#E58A3A");
    expect(toneColor("done", ACCENT)).toBe("#A9B6C8");
    expect(toneColor("warranty", ACCENT)).toBe("#4FA39A");
  });
  it("gives every status a distinct color", () => {
    const colors = JOB_STATUSES.map((s) => toneColor(jobStatusTone(s), ACCENT));
    expect(new Set(colors).size).toBe(colors.length);
  });
});
