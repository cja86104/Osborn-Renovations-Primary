/** The installation's accent (brand secondary) as set on the page; the approved tan when none is set. */
export function accentColor(): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--brand-secondary").trim();
  return value === "" ? "#C8A878" : value;
}
