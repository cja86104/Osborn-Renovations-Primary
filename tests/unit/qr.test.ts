import QRCode from "qrcode";
import { describe, expect, it } from "vitest";
import { qrCode } from "~/lib/qr.server";
import { KEY } from "./support/quick-job-fixture";

describe("the code to scan", () => {
  it("holds the address it was given, square for square, with a quiet edge", () => {
    const url = `https://app.example.com/pay/${KEY}`;
    const { size, path } = qrCode(url);
    const { modules } = QRCode.create(url, { errorCorrectionLevel: "M" });
    expect(size).toBe(modules.size + 8);
    const drawn = Array.from({ length: size }, () => new Array<number>(size).fill(0));
    for (const [, x, y, width] of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      const row = drawn[Number(y)];
      if (row !== undefined) for (let i = 0; i < Number(width); i += 1) row[Number(x) + i] = 1;
    }
    expect(path.replace(/M\d+ \d+h\d+v1h-\d+z/g, "")).toBe("");
    const inner = drawn.slice(4, -4).flatMap((row) => row.slice(4, -4));
    expect(inner).toEqual([...modules.data].map((m) => (m === 0 ? 0 : 1)));
    const dark = (rows: number[][]) => rows.flat().reduce((a, b) => a + b, 0);
    expect(dark(drawn)).toBe(inner.reduce((a, b) => a + b, 0));
  });
});
