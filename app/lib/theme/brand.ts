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

/** A color in OKLCH: perceptual lightness 0–1, chroma, hue in degrees. */
export type Oklch = { l: number; c: number; h: number };

function toLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function fromLinear(value: number): number {
  const v = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
  return v * 255;
}

/** Converts a hex color to OKLCH (Björn Ottosson's OKLab, https://bottosson.github.io/posts/oklab/). */
export function toOklch(hex: string): Oklch {
  const full = requireHex(hex);
  const r = toLinear(Number.parseInt(full.slice(1, 3), 16));
  const g = toLinear(Number.parseInt(full.slice(3, 5), 16));
  const b = toLinear(Number.parseInt(full.slice(5, 7), 16));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const h = (Math.atan2(B, A) * 180) / Math.PI;
  return { l: L, c: Math.hypot(A, B), h: h < 0 ? h + 360 : h };
}

/** The linear sRGB channels of an OKLCH color (may fall outside 0–1 when out of gamut). */
function oklchToLinear({ l: L, c, h }: Oklch): [number, number, number] {
  const A = c * Math.cos((h * Math.PI) / 180);
  const B = c * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** Converts OKLCH to hex, lowering chroma until the color fits in sRGB so the lightness stays as asked. */
export function fromOklch(color: Oklch): string {
  let c = color.c;
  let rgb = oklchToLinear({ ...color, c });
  while (c > 0 && rgb.some((v) => v < -0.0005 || v > 1.0005)) {
    c = Math.max(0, c - 0.002);
    rgb = oklchToLinear({ ...color, c });
  }
  const hex = rgb
    .map((v) => Math.round(Math.min(255, Math.max(0, fromLinear(Math.min(1, Math.max(0, v)))))))
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("");
  return `#${hex.toUpperCase()}`;
}

/**
 * The shades derived from the primary brand color: its hue at the fixed lightness the locked mockups use, with
 * chroma capped so any brand stays readable (cream text on the dark family, the ink on daylight paper).
 * Osborn's navy (#0F2340) gives midnight #060F1E, deep #081221, surface #09172B and raised #0F213B, the locked mockups' navy.
 */
const SHADE_SPEC = {
  midnight: { l: 0.168, c: 0.035 },
  deep: { l: 0.181, c: 0.035 },
  surface: { l: 0.205, c: 0.045 },
  glow: { l: 0.223, c: 0.05 },
  raised: { l: 0.249, c: 0.055 },
  ink: { l: 0.203, c: 0.05 },
  inkMuted: { l: 0.406, c: 0.045 },
} as const;

export type BrandShades = Record<keyof typeof SHADE_SPEC, string>;

export function brandShades(primary: string): BrandShades {
  const base = toOklch(primary);
  const shade = (spec: { l: number; c: number }) => fromOklch({ l: spec.l, c: Math.min(base.c, spec.c), h: base.h });
  return {
    midnight: shade(SHADE_SPEC.midnight),
    deep: shade(SHADE_SPEC.deep),
    surface: shade(SHADE_SPEC.surface),
    glow: shade(SHADE_SPEC.glow),
    raised: shade(SHADE_SPEC.raised),
    ink: shade(SHADE_SPEC.ink),
    inkMuted: shade(SHADE_SPEC.inkMuted),
  };
}

/**
 * The accent moved just enough in lightness (hue and chroma kept) to reach `min` contrast against every ground.
 * Already readable → unchanged. Tries lighter and darker, takes the smaller change; neither reaches → the best one.
 */
function readableAgainst(color: string, grounds: readonly string[], min: number): string {
  const worst = (hex: string) => Math.min(...grounds.map((ground) => contrastRatio(hex, ground)));
  const start = requireHex(color);
  if (worst(start) >= min) return start;
  const base = toOklch(start);
  let best = start;
  for (let step = 1; step <= 100; step += 1) {
    for (const l of [base.l + step / 100, base.l - step / 100]) {
      if (l < 0 || l > 1) continue;
      const candidate = fromOklch({ ...base, l });
      if (worst(candidate) >= min) return candidate;
      if (worst(candidate) > worst(best)) best = candidate;
    }
  }
  return best;
}

/** The accent for lines, frames and highlights on the dark family: at least 3:1 against every dark ground. */
export function accentOnDark(secondary: string, primary: string): string {
  const s = brandShades(primary);
  return readableAgainst(secondary, [s.midnight, s.deep, s.surface, s.glow, s.raised], 3);
}

/** The accent for borders and underlines on daylight paper (#F7F2EA) and cards (#FCF9F4): at least 3:1. */
export function accentOnLight(secondary: string): string {
  return readableAgainst(secondary, ["#F7F2EA", "#FCF9F4"], 3);
}

/** The accent as text and icons on the primary color itself (the crew title bar and rail): at least 4.5:1. */
export function accentOnPrimary(secondary: string, primary: string): string {
  return readableAgainst(secondary, [requireHex(primary)], 4.5);
}

/**
 * A :root{...} block declaring the installation's brand colors, a readable ink for each, and the shades derived
 * from the primary (brandShades). The theme tokens in app.css read these, so every surface follows settings.
 */
export function brandCssVariables(brand: { primary: string; secondary: string }): string {
  const primary = requireHex(brand.primary);
  const secondary = requireHex(brand.secondary);
  const shades = brandShades(primary);
  const onDark = accentOnDark(secondary, primary);
  const onLight = accentOnLight(secondary);
  return (
    ":root{" +
    `--brand-primary:${primary};` +
    `--brand-primary-ink:${readableInk(primary)};` +
    `--brand-secondary:${secondary};` +
    `--brand-secondary-ink:${readableInk(secondary)};` +
    `--brand-midnight:${shades.midnight};` +
    `--brand-deep:${shades.deep};` +
    `--brand-surface:${shades.surface};` +
    `--brand-glow:${shades.glow};` +
    `--brand-raised:${shades.raised};` +
    `--brand-ink:${shades.ink};` +
    `--brand-ink-muted:${shades.inkMuted};` +
    `--brand-accent-on-dark:${onDark};` +
    `--brand-accent-on-dark-ink:${readableInk(onDark)};` +
    `--brand-accent-on-light:${onLight};` +
    `--brand-accent-on-light-ink:${readableInk(onLight)};` +
    `--brand-accent-on-primary:${accentOnPrimary(secondary, primary)};` +
    "}"
  );
}
