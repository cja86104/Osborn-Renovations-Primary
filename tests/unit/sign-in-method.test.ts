import { describe, expect, it } from "vitest";
import { amrMethods, signInMethodAllowed } from "~/lib/auth/sign-in-method";

describe("amrMethods", () => {
  it("reads the detailed amr format", () => {
    expect(amrMethods([{ method: "otp", timestamp: 1 }, { method: "password", timestamp: 2 }])).toEqual(["otp", "password"]);
  });
  it("reads the plain string format", () => {
    expect(amrMethods(["magiclink"])).toEqual(["magiclink"]);
  });
  it("returns nothing for a missing or malformed claim", () => {
    expect(amrMethods(undefined)).toEqual([]);
    expect(amrMethods("password")).toEqual([]);
    expect(amrMethods([{ nope: 1 }])).toEqual([]);
  });
});

describe("signInMethodAllowed", () => {
  it("lets staff use a password", () => {
    for (const role of ["owner", "office", "crew_lead", "crew"] as const) {
      expect(signInMethodAllowed(role, ["password"])).toBe(true);
    }
  });
  it("refuses a password session for homeowners and subs", () => {
    expect(signInMethodAllowed("homeowner", ["password"])).toBe(false);
    expect(signInMethodAllowed("sub", ["password"])).toBe(false);
    expect(signInMethodAllowed("sub", ["otp", "password"])).toBe(false);
  });
  it("accepts email-link sessions for homeowners and subs", () => {
    expect(signInMethodAllowed("homeowner", ["otp"])).toBe(true);
    expect(signInMethodAllowed("sub", ["magiclink"])).toBe(true);
  });
  it("refuses homeowners and subs when the method is unknown", () => {
    expect(signInMethodAllowed("homeowner", [])).toBe(false);
  });
});
