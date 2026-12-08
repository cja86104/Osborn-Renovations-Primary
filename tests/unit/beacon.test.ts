import { describe, expect, it } from "vitest";
import { beaconPulse } from "~/lib/map/beacon";

describe("beaconPulse", () => {
  it("starts each pulse at full size 1", () => {
    expect(beaconPulse(0, false)).toBe(1);
  });

  it("is halfway grown halfway through the 2.4 s period", () => {
    expect(beaconPulse(1.2, false)).toBeCloseTo(1.4, 6);
  });

  it("starts over after one period", () => {
    expect(beaconPulse(2.4, false)).toBeCloseTo(1, 6);
  });

  it("stays still when the person prefers reduced motion", () => {
    expect(beaconPulse(1.2, true)).toBe(1);
  });
});
