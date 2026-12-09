import { describe, expect, it } from "vitest";
import { homeOrSignIn, signInPathFor } from "~/lib/auth/landing";

describe("the bare / address", () => {
  it("sends a signed-in person to their own area's home", () => {
    expect(homeOrSignIn("owner")).toBe("/office");
    expect(homeOrSignIn("homeowner")).toBe("/portal");
    expect(homeOrSignIn("sub")).toBe("/sub");
    expect(homeOrSignIn("crew")).toBe("/field");
  });
  it("sends a signed-out visitor to sign-in with no /office in the address", () => {
    expect(homeOrSignIn(null)).toBe("/auth/sign-in");
  });
});

describe("signInPathFor", () => {
  it("keeps the page someone was opening, so they return to it", () => {
    expect(signInPathFor("/portal/notifications", "")).toBe("/auth/sign-in?next=%2Fportal%2Fnotifications");
  });
  it("adds no next for the home address, so nobody is pointed at /office by default", () => {
    expect(signInPathFor("/", "")).toBe("/auth/sign-in");
  });
  it("carries the reason", () => {
    expect(signInPathFor("/", "", "inactive")).toBe("/auth/sign-in?reason=inactive");
  });
});
