/** Returns `next` only when it is a same-site absolute path; anything else becomes `fallback`. */
export function safeRedirectPath(next: string | null | undefined, fallback: string): string {
  if (next === null || next === undefined) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  try {
    const url = new URL(next, "https://same-site.invalid");
    if (url.origin !== "https://same-site.invalid") return fallback;
    return `${url.pathname}${url.search}`;
  } catch {
    return fallback;
  }
}
