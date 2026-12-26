import { describe, expect, it } from "vitest";
import { fitSignature, hasInk, strokesToPath, type Stroke } from "~/lib/signature-path";

const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe("fitSignature (Phase 4 Task 8)", () => {
  it("scales a drawing to its box whatever the size of the pad it was drawn on", () => {
    const small = fitSignature("M10 10L110 60", 150, 40);
    const large = fitSignature("M100 100L1100 600", 150, 40);
    expect(small).toBe(large);
    const n = numbers(small ?? "");
    expect(Math.min(...n)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...n.filter((_, i) => i % 2 === 0))).toBeLessThanOrEqual(150);
    expect(Math.max(...n.filter((_, i) => i % 2 === 1))).toBeLessThanOrEqual(40);
  });
  it("reads relative, repeated and run-together commands (the mockup's drawing)", () => {
    const d = fitSignature("M20 70c14-30 28-44 34-36s-10 44-2 44".replace("s-10 44-2 44", "") + "l10-5 5.5.5M140 74c20-6 60-10 150-12", 150, 40);
    expect(d).toMatch(/^M[\d. ]+C[\d. ]+L[\d. ]+L[\d. ]+M[\d. ]+C[\d. ]+$/);
  });
  it("keeps the drawing's proportions", () => {
    const n = numbers(fitSignature("M0 0L100 0L100 100Z", 150, 40) ?? "");
    const width = (n[2] ?? 0) - (n[0] ?? 0);
    const height = (n[5] ?? 0) - (n[3] ?? 0);
    expect(width).toBeCloseTo(height, 1);
  });
  it("refuses what isn't a drawing: no strokes, a single point, cut short, or not starting with a move", () => {
    for (const bad of ["", "M", "Z", "zzz", "M10 10", "M5 5L5 5", "M1 2L3", "L1 2L3 4", "M1 2C1 2 3 4", "M1 2 . 3", "M1 2A3 4", "M1 2L3 4 5"]) {
      expect(fitSignature(bad, 150, 40), bad).toBeNull();
    }
  });
});

describe("recording strokes (Phase 4 Task 10)", () => {
  const wave = (n: number): Stroke => Array.from({ length: n }, (_, i) => ({ x: i * 1.37, y: 60 + 40 * Math.sin(i / 7) }));

  it("gives a path the PDF can draw, one move per stroke", () => {
    const path = strokesToPath([wave(40), [{ x: 80, y: 10 }]]);
    expect(path.match(/M/g)).toHaveLength(2);
    expect(path).toMatch(/^[MmLlCcQqZz0-9 .,-]+$/);
    expect(fitSignature(path, 150, 40)).not.toBeNull();
  });
  it("keeps a dot, as on an i", () => {
    expect(strokesToPath([[{ x: 5, y: 5 }]])).toBe("M5 5L5.5 5");
  });
  it("stays within what Postgres takes however long someone draws, without dropping a stroke", () => {
    const long = Array.from({ length: 30 }, () => wave(900));
    const path = strokesToPath(long);
    expect(path.length).toBeLessThanOrEqual(20000);
    expect(path.match(/M/g)).toHaveLength(30);
    expect(fitSignature(path, 150, 40)).not.toBeNull();
    expect(strokesToPath(Array.from({ length: 3000 }, () => [{ x: 101.5, y: 55.5 }])).length).toBeLessThanOrEqual(20000);
  });
  it("needs a real stroke: an empty pad or a tap isn't a signature", () => {
    expect(hasInk([])).toBe(false);
    expect(hasInk([[{ x: 5, y: 5 }], [{ x: 50, y: 5 }]])).toBe(false);
    expect(hasInk([[{ x: 5, y: 5 }, { x: 9, y: 5 }]])).toBe(false);
    expect(hasInk([wave(40)])).toBe(true);
  });
});
