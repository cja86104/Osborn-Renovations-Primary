// The 3D job map's light beams (locked mockup command-center.png; Chris, 10 Dec 2026): each job is a beam of light in
// its status colour with a pulsing glow at its base, the same size on screen at every zoom; HQ is the pin with a
// pulsing ground glow. Height becomes contract value in Phase 4 (spec 2026-12-07 §5.3).
import { describe, expect, it } from "vitest";
import { beamFade, HQ_GLOW, jobBeamShape, metersPerPixel } from "~/lib/map/columns";

describe("metersPerPixel", () => {
  it("matches MapLibre's scale (512-pixel tiles): the equator's 40,075 km across 512 pixels at zoom 0", () => {
    expect(metersPerPixel(0, 0)).toBeCloseTo(40075016.686 / 512, 1);
  });
  it("halves with every zoom level", () => {
    expect(metersPerPixel(40.2, 13)).toBeCloseTo(metersPerPixel(40.2, 12) / 2, 6);
  });
  it("shrinks with latitude (Carlisle is about 0.76 of the equator's)", () => {
    expect(metersPerPixel(40.2, 12) / metersPerPixel(0, 12)).toBeCloseTo(Math.cos((40.2 * Math.PI) / 180), 6);
  });
});

describe("jobBeamShape", () => {
  it("a beam has a narrow bright core inside a wider halo, and a glow disc and ring at its base", () => {
    const beam = jobBeamShape("in_progress");
    expect(beam.coreRadius).toBeGreaterThan(0);
    expect(beam.haloRadius).toBeGreaterThan(beam.coreRadius);
    expect(beam.discRadius).toBeGreaterThan(beam.haloRadius);
    expect(beam.ringOuter).toBeGreaterThan(beam.ringInner);
    expect(beam.height).toBeGreaterThan(beam.discRadius * 2);
  });
  it("Warranty beams are a third of the height, with the same base glow", () => {
    const full = jobBeamShape("in_progress");
    const warranty = jobBeamShape("warranty");
    expect(warranty.height).toBeCloseTo(full.height / 3);
    expect(warranty.discRadius).toBe(full.discRadius);
  });
  it("HQ's ground glow is larger than any job's", () => {
    expect(HQ_GLOW.ringOuter).toBeGreaterThan(jobBeamShape("in_progress").ringOuter);
    expect(HQ_GLOW.discRadius).toBeGreaterThan(jobBeamShape("in_progress").discRadius);
  });
});

describe("beamFade", () => {
  it("is fully bright at the ground and gone at the top", () => {
    expect(beamFade(0)).toBe(1);
    expect(beamFade(1)).toBe(0);
  });
  it("fades steadily upwards", () => {
    const steps = [0, 0.25, 0.5, 0.75, 1].map(beamFade);
    for (let i = 1; i < steps.length; i += 1) expect(steps[i]).toBeLessThan(steps[i - 1] ?? Infinity);
  });
  it("stays within 0 to 1 outside the beam", () => {
    expect(beamFade(-1)).toBe(1);
    expect(beamFade(2)).toBe(0);
  });
});
