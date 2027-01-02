/** What a read that was given up twice says. The library puts its error's name in front of it. */
export const READ_TIMEOUT_MESSAGE = "Supabase didn't answer in time";

/**
 * True for the error a read ends in when no answer came (read-limit.server.ts). supabase-js gives a plain object, which
 * the app throws and React Router passes to the error screen as it is, in production too. Safe in the browser.
 */
export function isReadTimeout(error: unknown): boolean {
  return typeof error === "object" && error !== null && "message" in error && typeof error.message === "string" && error.message.includes(READ_TIMEOUT_MESSAGE);
}
