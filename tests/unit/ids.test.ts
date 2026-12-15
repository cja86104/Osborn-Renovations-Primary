import { describe, expect, it } from "vitest";
import { normalizeId } from "~/lib/ids";

describe("normalizeId (branch review M-5)", () => {
  it("returns a row id as Postgres writes it", () => {
    expect(normalizeId(" 8D7A3C1E-2F4B-4C6D-9E8F-0A1B2C3D4E5F ")).toBe("8d7a3c1e-2f4b-4c6d-9e8f-0a1b2c3d4e5f");
  });
  it("returns null for anything that isn't one", () => {
    for (const bad of ["", "nope", "8d7a3c1e2f4b4c6d9e8f0a1b2c3d4e5f", "8d7a3c1e-2f4b-4c6d-9e8f-0a1b2c3d4e5", "{8d7a3c1e-2f4b-4c6d-9e8f-0a1b2c3d4e5f}"]) {
      expect(normalizeId(bad)).toBeNull();
    }
  });
});
