/** The installed app's icon sizes: 180 for iPhone home screens, 192 and 512 for the web app manifest. */
export const ICON_SIZES = [180, 192, 512] as const;
export type IconSize = (typeof ICON_SIZES)[number];

const MANIFEST_ICON_SIZES: readonly IconSize[] = [192, 512];
const SHORT_NAME_MAX = 12;

/** The home-screen label: the whole name when it fits 12 characters, otherwise its first word. */
export function shortNameFor(name: string): string {
  const trimmed = name.trim();
  if (Array.from(trimmed).length <= SHORT_NAME_MAX) return trimmed;
  return trimmed.split(/\s+/)[0] ?? trimmed;
}

/** A short tag for the icon's address that changes when a new App icon is uploaded (FNV-1a of its storage path). */
export function iconVersion(iconPath: string): string {
  let hash = 0x811c9dc5;
  for (const char of iconPath) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

export function iconHref(size: IconSize, version: string): string {
  return `/icons/${String(size)}.png?v=${version}`;
}

/** The size named by an icon file such as "192.png", or null for anything the app doesn't serve. */
export function parseIconFile(file: string): IconSize | null {
  const match = /^(\d+)\.png$/.exec(file);
  if (match === null) return null;
  const size = Number(match[1]);
  return ICON_SIZES.find((s) => s === size) ?? null;
}

export type WebManifestIcon = { src: string; sizes: string; type: "image/png"; purpose: "any" };

export type WebManifest = {
  name: string;
  short_name: string;
  start_url: "/";
  scope: "/";
  display: "standalone";
  background_color: string;
  theme_color: string;
  icons?: WebManifestIcon[];
};

/**
 * The web app manifest. It opens at "/", which sends each person to their own area. With no App icon uploaded it
 * lists no icons (missing company data is hidden), and the phone uses its own default picture.
 */
export function buildManifest(input: { name: string; primary: string; iconVersion: string | null }): WebManifest {
  const manifest: WebManifest = {
    name: input.name,
    short_name: shortNameFor(input.name),
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: input.primary,
    theme_color: input.primary,
  };
  const version = input.iconVersion;
  if (version === null) return manifest;
  return {
    ...manifest,
    icons: MANIFEST_ICON_SIZES.map((size) => ({
      src: iconHref(size, version),
      sizes: `${String(size)}x${String(size)}`,
      type: "image/png",
      purpose: "any",
    })),
  };
}
