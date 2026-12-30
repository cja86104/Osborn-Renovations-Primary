/**
 * The color the page behind a shell takes (what iOS shows on overscroll): the dark family for the Command Center
 * and the portals, a quick job's pay page included, paper everywhere else. Set on <html> from the address, so the server's first render already has
 * the right color and it follows every navigation without depending on `:has()`.
 */
export function pageSurfaceFor(pathname: string): "dark" | "light" {
  return /^\/(office|portal|sub|pay)(\/|$)/.test(pathname) ? "dark" : "light";
}
