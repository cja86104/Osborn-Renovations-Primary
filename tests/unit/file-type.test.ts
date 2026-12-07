import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { detectAllowedType, MAX_UPLOAD_BYTES } from "~/lib/files/file-type.server";

const image = (format: "jpeg" | "png" | "webp") =>
  sharp({ create: { width: 4, height: 4, channels: 3, background: "#000" } }).toFormat(format).toBuffer();

describe("detectAllowedType", () => {
  it("recognises JPEG, PNG and WebP by their bytes", async () => {
    expect(await detectAllowedType(await image("jpeg"))).toBe("image/jpeg");
    expect(await detectAllowedType(await image("png"))).toBe("image/png");
    expect(await detectAllowedType(await image("webp"))).toBe("image/webp");
  });

  it("recognises a PDF by its header", async () => {
    expect(await detectAllowedType(Buffer.from("%PDF-1.7\n%âãÏÓ\n1 0 obj\n"))).toBe("application/pdf");
  });

  it("rejects text renamed to look like an image", async () => {
    expect(await detectAllowedType(Buffer.from("<script>alert(1)</script>"))).toBeNull();
  });

  it("rejects an empty file", async () => {
    expect(await detectAllowedType(Buffer.alloc(0))).toBeNull();
  });

  it("caps uploads at 25 MB", () => {
    expect(MAX_UPLOAD_BYTES).toBe(25 * 1024 * 1024);
  });
});
