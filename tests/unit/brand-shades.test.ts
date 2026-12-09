import { describe, expect, it } from "vitest";
import { accentOnDark, accentOnLight, accentOnPrimary, brandCssVariables, brandShades, contrastRatio, toOklch } from "~/lib/theme/brand";

const CREAM = "#EFE6D6";
const PAPER = "#F7F2EA";
const PRIMARIES = ["#0F2340", "#1B5E20", "#B00020", "#FFD400", "#FFFFFF", "#000000", "#7A7A7A"];

describe("brandShades", () => {
  it("keeps Osborn navy's dark family as drawn in the locked mockups", () => {
    const shades = brandShades("#0F2340");
    expect(toOklch(shades.midnight).l).toBeCloseTo(0.168, 2);
    expect(toOklch(shades.raised).l).toBeCloseTo(0.249, 2);
    expect(toOklch(shades.ink).l).toBeCloseTo(0.203, 2);
    expect(Math.abs(toOklch(shades.midnight).h - toOklch("#0F2340").h)).toBeLessThan(3);
  });

  it("follows the primary color's hue", () => {
    const green = brandShades("#1B5E20");
    expect(Math.abs(toOklch(green.midnight).h - toOklch("#1B5E20").h)).toBeLessThan(5);
    expect(green.midnight).not.toBe(brandShades("#0F2340").midnight);
  });

  it.each(PRIMARIES)("stays readable whatever the primary (%s)", (primary) => {
    const shades = brandShades(primary);
    for (const value of Object.values(shades)) expect(value).toMatch(/^#[0-9A-F]{6}$/);
    for (const dark of [shades.midnight, shades.deep, shades.surface, shades.raised]) {
      expect(contrastRatio(CREAM, dark)).toBeGreaterThanOrEqual(10);
    }
    expect(contrastRatio(shades.ink, PAPER)).toBeGreaterThanOrEqual(12);
    expect(contrastRatio(shades.inkMuted, PAPER)).toBeGreaterThanOrEqual(4.5);
  });

  it("darkens in order: midnight, deep, surface, glow, raised", () => {
    const s = brandShades("#0F2340");
    const l = (hex: string) => toOklch(hex).l;
    expect(l(s.midnight)).toBeLessThan(l(s.deep));
    expect(l(s.deep)).toBeLessThan(l(s.surface));
    expect(l(s.surface)).toBeLessThan(l(s.glow));
    expect(l(s.glow)).toBeLessThan(l(s.raised));
  });
});

describe("brandCssVariables shades", () => {
  it("declares the dark family and the daylight ink from the primary", () => {
    const css = brandCssVariables({ primary: "#1B5E20", secondary: "#C8A064" });
    const shades = brandShades("#1B5E20");
    const expected: Record<string, string> = {
      "--brand-midnight": shades.midnight,
      "--brand-deep": shades.deep,
      "--brand-surface": shades.surface,
      "--brand-raised": shades.raised,
      "--brand-glow": shades.glow,
      "--brand-ink": shades.ink,
      "--brand-ink-muted": shades.inkMuted,
    };
    for (const [name, value] of Object.entries(expected)) expect(css).toContain(`${name}:${value};`);
  });
});

describe("accent variants", () => {
  const SECONDARIES = ["#C8A878", "#1B5E20", "#0F2340", "#FFD400", "#FFFFFF", "#000000", "#B87333"];

  it.each(SECONDARIES)("keep the accent visible on the dark family (%s)", (secondary) => {
    for (const primary of PRIMARIES) {
      const shades = brandShades(primary);
      const accent = accentOnDark(secondary, primary);
      for (const ground of [shades.midnight, shades.surface, shades.raised]) expect(contrastRatio(accent, ground)).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(SECONDARIES)("keep the accent visible on daylight paper (%s)", (secondary) => {
    expect(contrastRatio(accentOnLight(secondary), PAPER)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(accentOnLight(secondary), "#FCF9F4")).toBeGreaterThanOrEqual(3);
  });

  it.each(PRIMARIES)("keep the accent readable as text on the primary color itself (%s)", (primary) => {
    for (const secondary of SECONDARIES) expect(contrastRatio(accentOnPrimary(secondary, primary), primary)).toBeGreaterThanOrEqual(4.5);
  });

  it("leave a color that already reads unchanged (Osborn's tan on navy)", () => {
    expect(accentOnDark("#C8A878", "#0F2340")).toBe("#C8A878");
    expect(accentOnPrimary("#C8A878", "#0F2340")).toBe("#C8A878");
  });

  it("keep the accent's hue when they adjust it", () => {
    expect(Math.abs(toOklch(accentOnLight("#C8A878")).h - toOklch("#C8A878").h)).toBeLessThan(4);
  });

  it("are declared for the theme", () => {
    const css = brandCssVariables({ primary: "#0F2340", secondary: "#1B5E20" });
    expect(css).toContain(`--brand-accent-on-dark:${accentOnDark("#1B5E20", "#0F2340")};`);
    expect(css).toContain(`--brand-accent-on-light:${accentOnLight("#1B5E20")};`);
    expect(css).toContain(`--brand-accent-on-primary:${accentOnPrimary("#1B5E20", "#0F2340")};`);
    expect(css).toMatch(/--brand-accent-on-dark-ink:#(FFFFFF|111111);/);
    expect(css).toMatch(/--brand-accent-on-light-ink:#(FFFFFF|111111);/);
  });
});
