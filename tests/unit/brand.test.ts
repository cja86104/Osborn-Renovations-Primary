import { describe, expect, it } from "vitest";
import { brandCssVariables, contrastRatio, parseHexColor } from "~/lib/theme/brand";

describe("parseHexColor", () => {
  it("normalizes six-digit hex to uppercase", () => {
    expect(parseHexColor("#0f2340")).toBe("#0F2340");
  });
  it("expands three-digit hex", () => {
    expect(parseHexColor("#c8a")).toBe("#CC88AA");
  });
  it("rejects names and malformed values", () => {
    expect(parseHexColor("navy")).toBeNull();
    expect(parseHexColor("#12345")).toBeNull();
    expect(parseHexColor("0F2340")).toBeNull();
  });
});

describe("contrastRatio", () => {
  it("is 21 for white on black", () => {
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 2);
  });
  it("is above 14 for Osborn navy on white", () => {
    expect(contrastRatio("#0F2340", "#FFFFFF")).toBeGreaterThan(14);
  });
  it("is symmetric", () => {
    expect(contrastRatio("#C8A878", "#0F2340")).toBeCloseTo(contrastRatio("#0F2340", "#C8A878"), 10);
  });
});

describe("brandCssVariables", () => {
  const css = brandCssVariables({ primary: "#0F2340", secondary: "#C8A878" });
  it("declares the brand colors", () => {
    expect(css).toContain("--brand-primary:#0F2340");
    expect(css).toContain("--brand-secondary:#C8A878");
  });
  it("picks the more readable ink for each brand color", () => {
    expect(css).toContain("--brand-primary-ink:#FFFFFF");
    expect(css).toContain("--brand-secondary-ink:#111111");
  });
  it("wraps declarations in a :root block", () => {
    expect(css.startsWith(":root{")).toBe(true);
    expect(css.endsWith("}")).toBe(true);
  });
  it("throws on an invalid color instead of emitting broken CSS", () => {
    expect(() => brandCssVariables({ primary: "red;}body{display:none", secondary: "#C8A878" })).toThrow();
  });
});
