import { expect, type Locator } from "@playwright/test";

/**
 * The computed color a CSS custom property resolves to inside `scope`, in the same form the browser reports
 * for border and text colors, so a test can compare a border with a theme token without knowing its value.
 */
export async function tokenColor(scope: Locator, token: string): Promise<string> {
  return scope.evaluate((el, name) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    el.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, token);
}

/** The computed border color a Tailwind class gives inside `scope` (the class must be used somewhere in app code). */
export async function classBorderColor(scope: Locator, className: string): Promise<string> {
  return scope.evaluate((el, cls) => {
    const probe = document.createElement("span");
    probe.className = `border ${cls}`;
    el.appendChild(probe);
    const color = getComputedStyle(probe).borderTopColor;
    probe.remove();
    return color;
  }, className);
}

/**
 * Waits until an image has finished loading with real pixels. A preview is visible a moment before its picture
 * arrives; if it never does, the failure names the address and what the server answered.
 */
export async function expectImageLoaded(image: Locator): Promise<void> {
  try {
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => (img.complete ? img.naturalWidth : 0)), { timeout: 10_000 })
      .toBeGreaterThan(0);
  } catch (error) {
    const src = (await image.getAttribute("src")) ?? "(no src)";
    const status = src.startsWith("http") ? (await image.page().request.get(src)).status() : "not fetched";
    throw new Error(`image never loaded: ${src} answered ${String(status)}`, { cause: error });
  }
}
