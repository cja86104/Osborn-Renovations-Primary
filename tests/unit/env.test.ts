import { describe, expect, it } from "vitest";
import { ConfigError, parseServerEnv } from "~/lib/env.server";
import { toPublicEnv } from "~/lib/env.public";

const valid = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_example",
  SUPABASE_SECRET_KEY: "sb_secret_example",
  PUBLIC_ORIGIN: "https://www.example.com",
  RESEND_API_KEY: "re_example",
  EMAIL_FROM: "Example Co <office@example.com>",
  CRON_SECRET: "a-long-random-cron-secret-value",
};

const ALL_NAMES = [
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "PUBLIC_ORIGIN",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "CRON_SECRET",
];

describe("parseServerEnv", () => {
  it("rejects missing names and lists all of them", () => {
    let caught: unknown;
    try {
      parseServerEnv({});
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ConfigError);
    expect((caught as ConfigError).missing.sort()).toEqual([...ALL_NAMES].sort());
  });

  it("accepts a complete, valid environment", () => {
    expect(parseServerEnv(valid).PUBLIC_ORIGIN).toBe("https://www.example.com");
  });

  it("rejects a PUBLIC_ORIGIN that is not https", () => {
    expect(() => parseServerEnv({ ...valid, PUBLIC_ORIGIN: "http://www.example.com" })).toThrow(ConfigError);
  });

  it("allows http only for localhost", () => {
    expect(parseServerEnv({ ...valid, PUBLIC_ORIGIN: "http://localhost:5173" }).PUBLIC_ORIGIN).toBe(
      "http://localhost:5173",
    );
  });

  it("rejects EMAIL_FROM without an @", () => {
    expect(() => parseServerEnv({ ...valid, EMAIL_FROM: "office" })).toThrow(ConfigError);
  });
});

describe("toPublicEnv", () => {
  it("exposes only the three public fields", () => {
    expect(Object.keys(toPublicEnv(parseServerEnv(valid)))).toEqual([
      "supabaseUrl",
      "supabasePublishableKey",
      "publicOrigin",
    ]);
  });
});
