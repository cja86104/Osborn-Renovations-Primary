import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "~/lib/auth/redirects";

describe("safeRedirectPath", () => {
  it("keeps a same-site path with its query", () => {
    expect(safeRedirectPath("/invite/abc?x=1", "/office")).toBe("/invite/abc?x=1");
  });
  it("falls back when missing", () => {
    expect(safeRedirectPath(null, "/office")).toBe("/office");
  });
  it("rejects absolute URLs", () => {
    expect(safeRedirectPath("https://evil.example/", "/office")).toBe("/office");
  });
  it("rejects protocol-relative URLs", () => {
    expect(safeRedirectPath("//evil.example/x", "/office")).toBe("/office");
  });
  it("rejects backslash tricks", () => {
    expect(safeRedirectPath("/\\evil.example", "/office")).toBe("/office");
  });
  it("rejects paths that do not start with a slash", () => {
    expect(safeRedirectPath("office", "/office")).toBe("/office");
  });
  it("rejects paths that normalize into a protocol-relative URL", () => {
    for (const next of ["/.//evil.example/x", "/a/..//evil.example", "/%2e//evil.example", "/./\\evil.example"]) {
      const out = safeRedirectPath(next, "/office");
      expect(new URL(out, "https://app.example").origin, next).toBe("https://app.example");
      expect(out, next).toBe("/office");
    }
  });
  it("still keeps a path whose dot segments resolve on this site", () => {
    expect(safeRedirectPath("/office/../office/jobs?x=1", "/office")).toBe("/office/jobs?x=1");
  });
});

