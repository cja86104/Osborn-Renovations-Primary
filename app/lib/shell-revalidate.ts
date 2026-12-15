/**
 * Area layouts load the unread count that drives the bar's and menu's "New" tag. Opening the notifications page
 * marks its items read, and leaving it should clear the tag, but React Router doesn't reload a layout that stays
 * on screen; so the layouts reload on the way to and from a notifications page.
 *
 * Actions that only read (they change nothing, so nothing in the shell can be new) don't reload it: the estimate
 * builder's Add from library (`add-lines`, copies today's library prices into the page) is one a phone repeats often.
 */
const READ_ONLY_INTENTS: ReadonlySet<string> = new Set(["add-lines"]);

export function revalidateAroundNotifications(args: {
  currentUrl: URL;
  nextUrl: URL;
  defaultShouldRevalidate: boolean;
  formData?: FormData;
}): boolean {
  const intent = args.formData?.get("intent");
  if (typeof intent === "string" && READ_ONLY_INTENTS.has(intent)) return false;
  const onNotifications = (url: URL) => url.pathname.endsWith("/notifications");
  return args.defaultShouldRevalidate || onNotifications(args.currentUrl) || onNotifications(args.nextUrl);
}
