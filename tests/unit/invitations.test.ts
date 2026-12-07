import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createInvitationToken, hashInvitationToken } from "~/lib/auth/tokens.server";

describe("createInvitationToken", () => {
  it("returns a 43-character base64url token", () => {
    const { token } = createInvitationToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("returns the SHA-256 hex of the token as its hash", () => {
    const { token, tokenHash } = createInvitationToken();
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash).toBe(createHash("sha256").update(token).digest("hex"));
  });

  it("never returns the same token twice", () => {
    const tokens = new Set(Array.from({ length: 200 }, () => createInvitationToken().token));
    expect(tokens.size).toBe(200);
  });
});

describe("hashInvitationToken", () => {
  it("matches the hash produced at creation", () => {
    const { token, tokenHash } = createInvitationToken();
    expect(hashInvitationToken(token)).toBe(tokenHash);
  });

  it("rejects values that are not a well-formed token", () => {
    expect(hashInvitationToken("short")).toBeNull();
    expect(hashInvitationToken("a".repeat(43) + "/")).toBeNull();
  });
});
