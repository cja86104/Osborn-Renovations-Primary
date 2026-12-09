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

  it("switches to feet when zoomed to street level", () => {
    // About 0.1 mile across 280px: street level on the tilted map.
    const ruler = rulerTicks(0.1, 280);
    expect(ruler.unit).toBe("ft");
    expect(ruler.widthPx).toBeLessThanOrEqual(280);
    expect(ruler.ticks.at(-1)?.label).toMatch(/ Feet$/);
  });

  it("draws no ruler rather than one wider than its space", () => {
    expect(rulerTicks(0.0005, 280).ticks).toEqual([]);
  });

  it("uses a large span when zoomed far out", () => {
    expect(rulerTicks(400, 280).totalMiles).toBe(300);
  });

  it.each([0.005, 0.02, 0.1, 0.2, 0.9, 7, 40, 400, 5000])("keeps every tick inside its space, left to right (%s miles across)", (miles) => {
    const ruler = rulerTicks(miles, 280);
    expect(ruler.widthPx).toBeLessThanOrEqual(280);
    let last = -1;
    for (const tick of ruler.ticks) {
      expect(tick.x).toBeGreaterThan(last);
      expect(tick.x).toBeGreaterThanOrEqual(0);
      expect(tick.x).toBeLessThanOrEqual(ruler.widthPx);
      last = tick.x;
    }
  });

  it.each([140, 200, 280])("never sets two labels closer than 28px (%spx of space)", (maxPx) => {
    for (const miles of [0.004, 0.05, 0.3, 2, 30, 900]) {
      const labelled = rulerTicks(miles, maxPx).ticks.filter((t) => t.label !== "");
      for (let i = 1; i < labelled.length; i += 1) {
        expect((labelled[i]?.x ?? 0) - (labelled[i - 1]?.x ?? 0)).toBeGreaterThanOrEqual(28);
      }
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
