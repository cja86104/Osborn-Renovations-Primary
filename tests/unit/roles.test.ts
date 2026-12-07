import { describe, expect, it } from "vitest";
import { canInvite, jobRoleFor, ORG_ROLES, roleLabel, STAFF_ROLES } from "~/lib/auth/roles";

describe("canInvite", () => {
  it("lets office invite crew", () => {
    expect(canInvite("office", "crew")).toBe(true);
  });
  it("lets office invite crew leads, subs and homeowners", () => {
    expect(canInvite("office", "crew_lead")).toBe(true);
    expect(canInvite("office", "sub")).toBe(true);
    expect(canInvite("office", "homeowner")).toBe(true);
  });
  it("does not let office invite office or owner", () => {
    expect(canInvite("office", "office")).toBe(false);
    expect(canInvite("office", "owner")).toBe(false);
  });
  it("lets the owner invite office and owner", () => {
    expect(canInvite("owner", "office")).toBe(true);
    expect(canInvite("owner", "owner")).toBe(true);
  });
  it("does not let field, sub or homeowner users invite anyone", () => {
    expect(canInvite("crew_lead", "crew")).toBe(false);
    expect(canInvite("crew", "crew")).toBe(false);
    expect(canInvite("sub", "sub")).toBe(false);
    expect(canInvite("homeowner", "homeowner")).toBe(false);
  });
});

describe("jobRoleFor", () => {
  it("has no job role for org-wide roles", () => {
    expect(jobRoleFor("owner")).toBeNull();
    expect(jobRoleFor("office")).toBeNull();
  });
  it("maps membership roles to themselves", () => {
    expect(jobRoleFor("crew_lead")).toBe("crew_lead");
    expect(jobRoleFor("crew")).toBe("crew");
    expect(jobRoleFor("sub")).toBe("sub");
    expect(jobRoleFor("homeowner")).toBe("homeowner");
  });
});

describe("role groups", () => {
  it("org roles are owner and office", () => {
    expect([...ORG_ROLES]).toEqual(["owner", "office"]);
  });
  it("staff are owner, office, crew lead and crew", () => {
    expect([...STAFF_ROLES]).toEqual(["owner", "office", "crew_lead", "crew"]);
  });
});

describe("roleLabel", () => {
  it("names every role for people, not code", () => {
    expect(roleLabel("owner")).toBe("Owner");
    expect(roleLabel("office")).toBe("Office");
    expect(roleLabel("crew_lead")).toBe("Crew lead");
    expect(roleLabel("crew")).toBe("Crew");
    expect(roleLabel("sub")).toBe("Trade partner");
    expect(roleLabel("homeowner")).toBe("Homeowner");
  });
});
