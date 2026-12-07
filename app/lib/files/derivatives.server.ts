import sharp from "sharp";

export type DerivativeVariant = "w1600" | "w400";

export type ImageDerivative = {
  variant: DerivativeVariant;
  data: Buffer;
  mimeType: "image/webp";
  width: number;
  height: number;
};

const VARIANTS: readonly { variant: DerivativeVariant; width: number }[] = [
  { variant: "w1600", width: 1600 },
  { variant: "w400", width: 400 },
];

/**
 * Shareable copies of a photo: turned upright from its EXIF orientation, every metadata block removed
 * (sharp writes none unless asked), resized down only, encoded as WebP.
 */
export async function makeImageDerivatives(input: Buffer): Promise<ImageDerivative[]> {
  const results: ImageDerivative[] = [];
  for (const { variant, width } of VARIANTS) {
    const { data, info } = await sharp(input, { failOn: "error" })
      .autoOrient()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    results.push({ variant, data, mimeType: "image/webp", width: info.width, height: info.height });
  }
  return results;
}
