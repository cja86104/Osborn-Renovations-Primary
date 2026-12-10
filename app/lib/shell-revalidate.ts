/**
 * Area layouts load the unread count that drives the bar's and menu's "New" tag. Opening the notifications page
 * marks its items read, and leaving it should clear the tag, but React Router doesn't reload a layout that stays
 * on screen; so the layouts reload on the way to and from a notifications page.
 */
export function revalidateAroundNotifications(args: { currentUrl: URL; nextUrl: URL; defaultShouldRevalidate: boolean }): boolean {
  const onNotifications = (url: URL) => url.pathname.endsWith("/notifications");
  return args.defaultShouldRevalidate || onNotifications(args.currentUrl) || onNotifications(args.nextUrl);
}
