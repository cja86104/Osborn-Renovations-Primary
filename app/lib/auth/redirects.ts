const BASE = "https://same-site.invalid";

/** True when `path` is a same-site absolute path as the browser would follow it. */
function isSameSitePath(path: string): boolean {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return false;
  try {
    return new URL(path, BASE).origin === BASE;
  } catch {
    return false;
  }
}

/**
 * Returns `next` only when it is a same-site absolute path; anything else becomes `fallback`.
 * The check runs on the input and again on the normalized result, because normalizing dot segments
 * (for example "/.//evil.example") can produce a protocol-relative "//evil.example" that leaves the site.
 */
export function safeRedirectPath(next: string | null | undefined, fallback: string): string {
  if (next === null || next === undefined || !isSameSitePath(next)) return fallback;
  const url = new URL(next, BASE);
  const normalized = `${url.pathname}${url.search}`;
  return isSameSitePath(normalized) ? normalized : fallback;
}
