import { describe, expect, it } from "vitest";
import { isCronAuthorized, MAX_ATTEMPTS, retryDelayMinutes } from "~/lib/outbound/rules";

describe("retryDelayMinutes", () => {
  it("backs off exponentially by attempt", () => {
    expect(retryDelayMinutes(1)).toBe(2);
    expect(retryDelayMinutes(2)).toBe(4);
    expect(retryDelayMinutes(5)).toBe(32);
  });
  it("never waits more than an hour", () => {
    expect(retryDelayMinutes(6)).toBe(60);
    expect(retryDelayMinutes(20)).toBe(60);
  });
  it("gives up after eight attempts", () => {
    expect(MAX_ATTEMPTS).toBe(8);
  });
});

describe("isCronAuthorized", () => {
  const secret = "a-long-random-cron-secret-value";
  it("accepts the exact bearer secret", () => {
    expect(isCronAuthorized(`Bearer ${secret}`, secret)).toBe(true);
  });
  it("rejects a missing header", () => {
    expect(isCronAuthorized(null, secret)).toBe(false);
  });
  it("rejects a wrong secret of the same length", () => {
    expect(isCronAuthorized(`Bearer ${"x".repeat(secret.length)}`, secret)).toBe(false);
  });
  it("rejects the secret without the Bearer scheme", () => {
    expect(isCronAuthorized(secret, secret)).toBe(false);
  });
});
