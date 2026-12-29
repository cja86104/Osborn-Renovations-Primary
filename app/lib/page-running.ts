import { useSyncExternalStore } from "react";

const never = () => () => undefined;

/**
 * False in the page as the server sends it, true once React runs it in the browser. Until then a tap on anything that
 * only acts through the page's code is lost (28 Dec 2026: New job), so such a control stays off while this is false.
 * Moving to a page from inside the app, it is true from the first render.
 */
export function usePageRunning(): boolean {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
}
