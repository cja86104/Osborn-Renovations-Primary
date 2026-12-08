import { createHash, randomBytes } from "node:crypto";

/** 32 random bytes, base64url. Migration 0012 checks the same shape before hashing a token. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Invitations expire after this many days (Phase 1 ruling; reported to Chris). */
export const INVITATION_TTL_DAYS = 7;

/** 32 random bytes as base64url (sent in the link) and its SHA-256 hex (the only form stored). */
export function createInvitationToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: sha256Hex(token) };
}

/** Hash of a token taken from a URL, or null when it cannot be one of ours. */
export function hashInvitationToken(token: string): string | null {
  return TOKEN_PATTERN.test(token) ? sha256Hex(token) : null;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
