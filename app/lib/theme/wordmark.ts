/** The installation's brand as every shell and the sign-in page show it (role screens spec §6). URLs are public. */
export type Brand = {
  name: string;
  timeZone: string;
  phone: string | null;
  email: string | null;
  logoLight: string | null;
  logoDark: string | null;
  icon: string | null;
  signInImage: string | null;
};

export type WordmarkSource = { kind: "image"; src: string } | { kind: "text"; name: string };

/**
 * The logo drawn for the surface it sits on, or the company name set in the wordmark style. A logo is never
 * shown on the other surface: a navy logo on navy would vanish.
 */
export function wordmarkSource(brand: Brand, surface: "dark" | "light"): WordmarkSource {
  const src = surface === "dark" ? brand.logoDark : brand.logoLight;
  return src === null ? { kind: "text", name: brand.name } : { kind: "image", src };
}
