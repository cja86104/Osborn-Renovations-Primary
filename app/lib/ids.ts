/**
 * Row ids, browser-safe and without Zod: the one definition the server modules share (estimates, cost library), so a
 * malformed id never reaches Postgres (a 22P02 error page) and an id in capitals matches what Postgres reads back.
 */
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A row id as Postgres writes it (trimmed, lower case), or null when it isn't an id. */
export function normalizeId(value: string): string | null {
  const id = value.trim().toLowerCase();
  return ID_PATTERN.test(id) ? id : null;
}
