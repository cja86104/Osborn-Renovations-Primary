const HEX_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const LIGHT_INK = "#FFFFFF";
const DARK_INK = "#111111";

/** Returns the color as uppercase #RRGGBB, or null when it is not a #RGB / #RRGGBB hex value. */
export function parseHexColor(value: string): string | null {
  const trimmed = value.trim();
  if (!HEX_PATTERN.test(trimmed)) return null;
  const digits = trimmed.slice(1);
  const full =
    digits.length === 3
      ? digits
          .split("")
          .map((d) => d + d)
          .join("")
      : digits;
  return `#${full.toUpperCase()}`;
}

function requireHex(value: string): string {
  const parsed = parseHexColor(value);
  if (parsed === null) throw new Error(`Invalid hex color: ${JSON.stringify(value)}`);
  return parsed;
}

function channelLuminance(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const full = requireHex(hex);
  const r = Number.parseInt(full.slice(1, 3), 16);
  const g = Number.parseInt(full.slice(3, 5), 16);
  const b = Number.parseInt(full.slice(5, 7), 16);
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

/** WCAG 2.x contrast ratio between two hex colors (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

function readableInk(background: string): string {
  return contrastRatio(background, LIGHT_INK) >= contrastRatio(background, DARK_INK) ? LIGHT_INK : DARK_INK;
}

/** A :root{...} block declaring the installation's brand colors and a readable ink for each. */
export function brandCssVariables(brand: { primary: string; secondary: string }): string {
  const primary = requireHex(brand.primary);
  const secondary = requireHex(brand.secondary);
  return (
    ":root{" +
    `--brand-primary:${primary};` +
    `--brand-primary-ink:${readableInk(primary)};` +
    `--brand-secondary:${secondary};` +
    `--brand-secondary-ink:${readableInk(secondary)};` +
    "}"
  );
}
