import sharp from "sharp";
import type { IconSize } from "~/lib/pwa/manifest";

/**
 * A square PNG of the App icon at one size. The picture fills the square (cover), and see-through areas are laid on
 * the brand primary, because iPhones show transparency on a home-screen icon as black. Sharp writes no metadata.
 */
export async function renderIcon(source: Buffer, size: IconSize, background: string): Promise<Buffer> {
  return sharp(source, { failOn: "error" })
    .autoOrient()
    .resize({ width: size, height: size, fit: "cover" })
    .flatten({ background })
    .png()
    .toBuffer();
}
