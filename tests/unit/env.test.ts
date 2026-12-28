import { describe, expect, it } from "vitest";
import { ConfigError, parseServerEnv, parseStripeEnv } from "~/lib/env.server";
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

describe("parseStripeEnv", () => {
  const test = { STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_abc" };
  const live = { STRIPE_SECRET_KEY: "sk_live_abc", STRIPE_WEBHOOK_SECRET: "whsec_abc", STRIPE_MODE: "live", VERCEL_ENV: "production" };

  it("is off when neither key is set, blank included", () => {
    expect(parseStripeEnv({})).toBeNull();
    expect(parseStripeEnv({ STRIPE_SECRET_KEY: " ", STRIPE_WEBHOOK_SECRET: "", STRIPE_MODE: "test" })).toBeNull();
  });

  it("is in test mode unless live is asked for", () => {
    expect(parseStripeEnv(test)).toEqual({ secretKey: "sk_test_abc", webhookSecret: "whsec_abc", mode: "test" });
    expect(parseStripeEnv({ ...test, STRIPE_SECRET_KEY: "rk_test_abc" })?.mode).toBe("test");
    expect(parseStripeEnv(live)?.mode).toBe("live");
  });

  it("refuses one key without the other, naming the missing one", () => {
    expect(() => parseStripeEnv({ STRIPE_SECRET_KEY: "sk_test_abc" })).toThrow(/missing: STRIPE_WEBHOOK_SECRET/);
    expect(() => parseStripeEnv({ STRIPE_WEBHOOK_SECRET: "whsec_abc" })).toThrow(/missing: STRIPE_SECRET_KEY/);
  });

  it("refuses a key whose mode isn't the one asked for, a public key, and an unknown mode, never printing a key", () => {
    const bad = [
      { ...test, STRIPE_SECRET_KEY: "sk_live_secret" },
      { ...live, STRIPE_SECRET_KEY: "sk_test_secret" },
      { ...test, STRIPE_SECRET_KEY: "pk_test_secret" },
      { ...test, STRIPE_WEBHOOK_SECRET: "secret" },
      { ...test, STRIPE_MODE: "production" },
      // Live money only on the production deployment.
      { ...live, VERCEL_ENV: "preview" },
      { ...live, VERCEL_ENV: undefined },
    ];
    for (const env of bad) {
      let caught: unknown;
      try {
        parseStripeEnv(env);
      } catch (error) {
        caught = error;
      }
      expect(caught, JSON.stringify(env)).toBeInstanceOf(ConfigError);
      expect(String(caught)).not.toContain("secret");
    }
  });
});
