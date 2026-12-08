import { describe, expect, it } from "vitest";
import { shouldRevalidateBrand } from "~/lib/theme/brand-revalidate";

describe("shouldRevalidateBrand", () => {
  it("does not reload the brand on a plain navigation", () => {
    expect(shouldRevalidateBrand({ formMethod: undefined, defaultShouldRevalidate: true })).toBe(false);
  });

  it("reloads the brand after a form submission, such as saving settings", () => {
    expect(shouldRevalidateBrand({ formMethod: "POST", defaultShouldRevalidate: true })).toBe(true);
  });

  it("follows React Router when it would not revalidate anyway", () => {
    expect(shouldRevalidateBrand({ formMethod: "POST", defaultShouldRevalidate: false })).toBe(false);
  });
});
