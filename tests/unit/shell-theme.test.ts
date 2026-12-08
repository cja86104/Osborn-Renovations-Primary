import { describe, expect, it } from "vitest";
import { APP_ROLES } from "~/lib/auth/roles";
import { shellThemeFor } from "~/lib/theme/shell-theme";

describe("shellThemeFor", () => {
  it("gives owner and office the Command Center theme", () => {
    expect(shellThemeFor("owner")).toBe("command");
    expect(shellThemeFor("office")).toBe("command");
  });

  it("gives field roles, subs and homeowners the daylight theme", () => {
    expect(shellThemeFor("crew_lead")).toBe("daylight");
    expect(shellThemeFor("crew")).toBe("daylight");
    expect(shellThemeFor("sub")).toBe("daylight");
    expect(shellThemeFor("homeowner")).toBe("daylight");
  });

  it("maps every role to one of the two themes", () => {
    for (const role of APP_ROLES) {
      expect(["command", "daylight"]).toContain(shellThemeFor(role));
    }
  });
});
