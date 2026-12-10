import { describe, expect, it } from "vitest";
import { JOB_GONE } from "~/lib/jobs";
import { JobActionError, jobActionErrorFor } from "~/lib/jobs.server";

describe("jobActionErrorFor", () => {
  it("a missing job reads as gone", () => {
    expect(jobActionErrorFor({ code: "P0002", message: "Job not found" })).toEqual(new JobActionError("not_found", JOB_GONE));
  });
  it("a job deleted mid-change (foreign key) reads as gone", () => {
    expect(jobActionErrorFor({ code: "23503", message: "insert or update violates foreign key" })).toEqual(new JobActionError("not_found", JOB_GONE));
  });
  it("a missing person is not reported as a missing job", () => {
    const error = jobActionErrorFor({ code: "P0002", message: "Person not found" });
    expect(error).toEqual(new JobActionError("refused", "That person can't be added. Reload and try again."));
  });
  it("refusals keep the database's reason", () => {
    expect(jobActionErrorFor({ code: "22023", message: "This person is disabled" })).toEqual(new JobActionError("refused", "This person is disabled"));
    expect(jobActionErrorFor({ code: "42501", message: "Only owner or office can add job members" })?.kind).toBe("refused");
  });
  it("anything else is not a refusal", () => {
    expect(jobActionErrorFor({ code: "XX000", message: "boom" })).toBeNull();
  });
});
