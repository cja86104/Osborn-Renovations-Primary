import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { renderIcon } from "~/lib/pwa/icon.server";

describe("renderIcon", () => {
  it("makes a square PNG of the size asked, with see-through areas filled by the brand color", async () => {
    const clear = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .png()
      .toBuffer();
    const out = await renderIcon(clear, 192, "#0F2340");
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("png");
    expect([meta.width, meta.height]).toEqual([192, 192]);
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    expect(info.channels).toBe(3);
    expect([data[0], data[1], data[2]]).toEqual([0x0f, 0x23, 0x40]);
  });

  it("fills the square from a picture that is not square", async () => {
    const wide = await sharp({ create: { width: 100, height: 50, channels: 3, background: "#C8A878" } }).webp().toBuffer();
    const meta = await sharp(await renderIcon(wide, 180, "#0F2340")).metadata();
    expect([meta.width, meta.height]).toEqual([180, 180]);
  });

  it("refuses something that is not a picture", async () => {
    await expect(renderIcon(Buffer.from("not an image"), 512, "#0F2340")).rejects.toThrow();
  });
});
