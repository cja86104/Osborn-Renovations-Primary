import { describe, expect, it } from "vitest";
import { milesBetween, rulerTicks } from "~/lib/map/ruler";

describe("rulerTicks", () => {
  it("picks the mockup's 0-5-10-20-30 miles when 40 miles span the space", () => {
    const ruler = rulerTicks(40, 280);
    expect(ruler.totalMiles).toBe(30);
    expect(ruler.widthPx).toBe(210);
    expect(ruler.ticks.map((t) => t.miles)).toEqual([0, 5, 10, 20, 30]);
    expect(ruler.ticks.map((t) => t.label)).toEqual(["0", "5", "10", "20", "30 Miles"]);
  });

  it("falls back to the smallest span when zoomed far in", () => {
    const ruler = rulerTicks(0.2, 280);
    expect(ruler.totalMiles).toBe(0.3);
    expect(ruler.ticks.map((t) => t.label)).toEqual(["0", "0.05", "0.1", "0.2", "0.3 Miles"]);
  });

  it("uses a large span when zoomed far out", () => {
    expect(rulerTicks(400, 280).totalMiles).toBe(300);
  });

  it.each([0.2, 0.9, 7, 40, 400, 5000])("keeps every tick inside the ruler, left to right (%s miles across)", (miles) => {
    const ruler = rulerTicks(miles, 280);
    expect(ruler.widthPx).toBeLessThanOrEqual(miles < 0.3 ? Infinity : 280);
    let last = -1;
    for (const tick of ruler.ticks) {
      expect(tick.x).toBeGreaterThan(last);
      expect(tick.x).toBeGreaterThanOrEqual(0);
      expect(tick.x).toBeLessThanOrEqual(ruler.widthPx);
      last = tick.x;
    }
  });

  it("never draws a ruler from a span it cannot measure", () => {
    expect(rulerTicks(Number.NaN, 280).ticks).toEqual([]);
    expect(rulerTicks(0, 280).ticks).toEqual([]);
  });
});

describe("milesBetween", () => {
  it("measures Carlisle to Mechanicsburg at about 9.6 miles", () => {
    const miles = milesBetween({ lat: 40.2015, lng: -77.1889 }, { lat: 40.2143, lng: -77.0086 });
    expect(miles).toBeGreaterThan(9.4);
    expect(miles).toBeLessThan(9.8);
  });
});
