// Chris, 10 Dec 2026: a notification row whose link shows the page and project you're already on opens the
// Notifications page instead, so tapping it always does something visible.
import { describe, expect, it } from "vitest";
import { linkShowsCurrentPage } from "~/lib/notification-link";

const JOB = "0b9f7d5e-1c2a-4d8e-9f00-1a2b3c4d5e6f";
const OTHER = "7c1e2d3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f";

describe("linkShowsCurrentPage", () => {
  it("is true for the project being shown", () => {
    expect(linkShowsCurrentPage(`/portal?job=${JOB}`, { pathname: "/portal", jobId: JOB })).toBe(true);
  });
  it("is true for the page itself with no project named", () => {
    expect(linkShowsCurrentPage("/portal", { pathname: "/portal", jobId: JOB })).toBe(true);
  });
  it("is false for another project, which the link switches to", () => {
    expect(linkShowsCurrentPage(`/portal?job=${OTHER}`, { pathname: "/portal", jobId: JOB })).toBe(false);
  });
  it("is false for another page", () => {
    expect(linkShowsCurrentPage("/portal/notifications", { pathname: "/portal", jobId: JOB })).toBe(false);
    expect(linkShowsCurrentPage(`/office/jobs/${JOB}`, { pathname: "/portal", jobId: JOB })).toBe(false);
  });
  it("ignores a trailing slash", () => {
    expect(linkShowsCurrentPage(`/portal/?job=${JOB}`, { pathname: "/portal", jobId: JOB })).toBe(true);
  });
});
