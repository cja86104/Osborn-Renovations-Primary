/** The theme's own neutrals, used before a company has set its brand colors (same as app.css). */
const DEFAULT_PRIMARY = "#16191D";
const DEFAULT_SECONDARY = "#5D636B";

/** The installation's brand colors as set on the page by the root layout (company settings). Browser only. */
export function pageBrand(): { primary: string; secondary: string } {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => {
    const value = style.getPropertyValue(name).trim();
    return value === "" ? fallback : value;
  };
  return { primary: read("--brand-primary", DEFAULT_PRIMARY), secondary: read("--brand-secondary", DEFAULT_SECONDARY) };
}

/** The installation's accent (brand secondary) as set on the page. Browser only. */
export function accentColor(): string {
  return pageBrand().secondary;
}
