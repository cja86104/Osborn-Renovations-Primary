import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { makeImageDerivatives } from "~/lib/files/derivatives.server";

/** A 600×300 JPEG stored sideways (EXIF orientation 6) with GPS coordinates, like a phone photo. */
async function phonePhoto(width = 600, height = 300): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 180, g: 160, b: 120 } } })
    .jpeg()
    .withExif({
      IFD0: { Make: "TestPhone", Model: "Camera" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "40/1 12/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "77/1 11/1 0/1" },
    })
    .withMetadata({ orientation: 6 })
    .toBuffer();
}

describe("makeImageDerivatives", () => {
  it("source fixture really carries EXIF and GPS", async () => {
    const meta = await sharp(await phonePhoto()).metadata();
    expect(meta.exif).toBeDefined();
    expect(meta.orientation).toBe(6);
  });

  it("returns w1600 and w400 WebP variants", async () => {
    const derivatives = await makeImageDerivatives(await phonePhoto());
    expect(derivatives.map((d) => d.variant)).toEqual(["w1600", "w400"]);
    for (const d of derivatives) expect(d.mimeType).toBe("image/webp");
  });

  it("strips EXIF, including GPS location", async () => {
    for (const d of await makeImageDerivatives(await phonePhoto())) {
      const meta = await sharp(d.data).metadata();
      expect(meta.exif).toBeUndefined();
      expect(meta.orientation).toBeUndefined();
    }
  });

  it("applies the EXIF rotation so the photo stands upright", async () => {
    const [large] = await makeImageDerivatives(await phonePhoto());
    const meta = await sharp(large?.data).metadata();
    expect(meta.width).toBe(300);
    expect(meta.height).toBe(600);
    expect(large?.width).toBe(300);
    expect(large?.height).toBe(600);
  });

  it("never enlarges a small photo", async () => {
    const [large, small] = await makeImageDerivatives(await phonePhoto(300, 200));
    expect(large?.width).toBeLessThanOrEqual(200);
    expect(small?.width).toBeLessThanOrEqual(200);
  });

  it("caps the small variant at 400 px wide", async () => {
    const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#888" } }).jpeg().toBuffer();
    const [large, small] = await makeImageDerivatives(big);
    expect(large?.width).toBe(1600);
    expect(small?.width).toBe(400);
  });
});
