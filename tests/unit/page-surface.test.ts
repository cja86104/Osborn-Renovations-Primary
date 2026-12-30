import { describe, expect, it } from "vitest";
import { pageSurfaceFor } from "~/lib/theme/page-surface";

describe("pageSurfaceFor", () => {
  it.each(["/office", "/office/settings", "/portal", "/portal/notifications", "/sub", "/sub/account", "/pay/abc"])("%s sits on the dark family", (path) => {
    expect(pageSurfaceFor(path)).toBe("dark");
  });

  it.each(["/", "/field", "/field/account", "/auth/sign-in", "/invite/abc", "/officer", "/subway", "/portals", "/payments"])("%s sits on paper", (path) => {
    expect(pageSurfaceFor(path)).toBe("light");
  });
});
