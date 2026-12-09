import { describe, expect, it } from "vitest";
import { initialsOf } from "~/lib/initials";

describe("initialsOf", () => {
  it("first and last name", () => {
    expect(initialsOf("Olivia Owner")).toBe("OO");
    expect(initialsOf("John Q. Osborn")).toBe("JO");
  });
  it("one name gives one letter", () => {
    expect(initialsOf("Cher")).toBe("C");
  });
  it("ignores extra spaces and lowercase", () => {
    expect(initialsOf("  hana   home ")).toBe("HH");
  });
  it("blank names fall back to a neutral mark", () => {
    expect(initialsOf("   ")).toBe("?");
  });
  it("keeps letters outside A–Z whole", () => {
    expect(initialsOf("Émile Zoë")).toBe("ÉZ");
  });
});
