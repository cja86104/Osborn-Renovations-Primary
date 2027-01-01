import { describe, expect, it } from "vitest";
import { areaFor, areaRedirect, homePathFor } from "~/lib/auth/areas";
import { APP_ROLES } from "~/lib/auth/roles";

describe("areas", () => {
  it("maps roles to areas", () => {
    expect(areaFor("owner")).toBe("office");
    expect(areaFor("office")).toBe("office");
    expect(areaFor("homeowner")).toBe("portal");
    expect(areaFor("sub")).toBe("sub");
    expect(areaFor("crew_lead")).toBe("field");
    expect(areaFor("crew")).toBe("field");
  });

  it("home paths", () => {
    expect(homePathFor("owner")).toBe("/office");
    expect(homePathFor("homeowner")).toBe("/portal");
    expect(homePathFor("sub")).toBe("/sub");
    expect(homePathFor("crew")).toBe("/field");
  });

  it("own area: no redirect", () => {
    expect(areaRedirect("homeowner", "/portal")).toBeNull();
    expect(areaRedirect("homeowner", "/portal/notifications")).toBeNull();
    expect(areaRedirect("office", "/office/settings")).toBeNull();
    expect(areaRedirect("crew_lead", "/field/account")).toBeNull();
  });

  it("old /office links move to the same page in the reader's area", () => {
    expect(areaRedirect("homeowner", "/office/notifications")).toBe("/portal/notifications");
    expect(areaRedirect("sub", "/office/account")).toBe("/sub/account");
    expect(areaRedirect("crew", "/office")).toBe("/field");
    expect(areaRedirect("crew", "/office/people")).toBe("/field");
    expect(areaRedirect("sub", "/office/settings/financial")).toBe("/sub");
  });

  it("Messages moves between areas; one conversation's address goes home (Phase 6A)", () => {
    expect(areaRedirect("crew", "/portal/messages")).toBe("/field/messages");
    expect(areaRedirect("owner", "/field/messages")).toBe("/office/messages");
    expect(areaRedirect("sub", "/office/messages/8d7a3c1e-2f4b-4c6d-9e8f-0a1b2c3d4e5f")).toBe("/sub");
  });

  it("staff outside /office go to the same page in /office", () => {
    expect(areaRedirect("owner", "/portal")).toBe("/office");
    expect(areaRedirect("office", "/field/notifications")).toBe("/office/notifications");
  });

  it("a trailing slash counts as the same page", () => {
    expect(areaRedirect("homeowner", "/portal/")).toBeNull();
    expect(areaRedirect("homeowner", "/office/notifications/")).toBe("/portal/notifications");
  });

  it("never redirects to the path it was given", () => {
    const paths = ["/office", "/portal", "/sub", "/field", "/office/notifications", "/sub/account", "/field/x"];
    for (const role of APP_ROLES) {
      for (const p of paths) expect(areaRedirect(role, p)).not.toBe(p);
    }
  });
});
