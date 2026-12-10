type State = "idle" | "loading" | "submitting";

/** True while a tap is waiting on the server: opening another page, saving a form, or a save that stays on the page. */
export function isBusy(navigation: State, fetchers: readonly State[]): boolean {
  return navigation !== "idle" || fetchers.some((state) => state !== "idle");
}
