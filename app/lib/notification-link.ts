/**
 * Whether a notification's link would show the page and project the person is already looking at (Chris, 10 Dec
 * 2026). Such a row opens the Notifications page instead, so tapping it always does something visible. Browser-safe.
 */
export function linkShowsCurrentPage(link: string, page: { pathname: string; jobId: string | null }): boolean {
  const url = new URL(link, "https://app.invalid");
  const trim = (path: string) => (path.length > 1 ? path.replace(/\/+$/, "") : path);
  if (trim(url.pathname) !== trim(page.pathname)) return false;
  const job = url.searchParams.get("job");
  return job === null || job === page.jobId;
}
