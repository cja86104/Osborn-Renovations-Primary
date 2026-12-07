import { timingSafeEqual } from "node:crypto";

/** An outbound operation is marked failed after this many attempts (Phase 1 ruling). */
export const MAX_ATTEMPTS = 8;

/** Minutes to wait after the given attempt failed: 2, 4, 8, 16, 32, then 60. */
export function retryDelayMinutes(attempt: number): number {
  return Math.min(2 ** attempt, 60);
}

/** Constant-time check of an `Authorization: Bearer <secret>` header (Vercel Cron sends this form). */
export function isCronAuthorized(header: string | null, secret: string): boolean {
  if (header === null) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
