import { describe, expect, it } from "vitest";
import { maskEmail } from "~/lib/auth/mask-email";

describe("maskEmail", () => {
  it("keeps the first character and the domain", () => {
    expect(maskEmail("john@johnosbornrenovations.com")).toBe("j•••@johnosbornrenovations.com");
  });
  it("masks a one-character local part completely", () => {
    expect(maskEmail("j@example.com")).toBe("•••@example.com");
  });
  it("returns a fully masked value for malformed input", () => {
    expect(maskEmail("not-an-email")).toBe("•••");
  });
});
