import type { BrandSlot } from "~/lib/company.server";

/** How each piece of brand art is named on the settings screen. */
export const BRAND_ART: readonly {
  slot: BrandSlot;
  label: string;
  hint: string;
  button: string;
  saved: string;
  tooLarge: string;
  surface: "light" | "dark";
}[] = [
  {
    slot: "logo",
    label: "Company logo",
    hint: "For light backgrounds: documents, the website, the field screens.",
    button: "Upload logo",
    saved: "Logo saved.",
    tooLarge: "Logos",
    surface: "light",
  },
  {
    slot: "logo_dark",
    label: "Logo on dark backgrounds",
    hint: "For the Command Center, the portals and the sign-in page. A light version with a clear background.",
    button: "Upload logo for dark backgrounds",
    saved: "Logo for dark backgrounds saved.",
    tooLarge: "Logos",
    surface: "dark",
  },
  {
    slot: "icon",
    label: "App icon",
    hint: "A square version of your mark, kept for the app icon.",
    button: "Upload app icon",
    saved: "App icon saved.",
    tooLarge: "Icons",
    surface: "dark",
  },
  {
    slot: "sign_in_image",
    label: "Sign-in picture",
    hint: "Shown beside the sign-in form. Tall pictures work best.",
    button: "Upload sign-in picture",
    saved: "Sign-in picture saved.",
    tooLarge: "Pictures",
    surface: "dark",
  },
];

export function isBrandSlot(value: unknown): value is BrandSlot {
  return BRAND_ART.some((art) => art.slot === value);
}
