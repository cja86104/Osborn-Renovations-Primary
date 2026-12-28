import { describe, expect, it } from "vitest";
import { devEnvFrom } from "../../scripts/lib/dev-env";

const raw = {
  SUPABASE_URL: "https://cggyplbjclillyggwuts.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_prod",
  SUPABASE_SECRET_KEY: "sb_secret_prod",
  TEST_SUPABASE_URL: "https://xyxmvyqemvuffzfceodn.supabase.co",
  TEST_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  TEST_SUPABASE_SECRET_KEY: "sb_secret_test",
  RESEND_API_KEY: "re_test",
  EMAIL_FROM: "Test Co <office@example.com>",
  CRON_SECRET: "a-long-random-cron-secret-value",
  PUBLIC_ORIGIN: "https://www.example.com",
};

describe("devEnvFrom", () => {
  it("points the local app at Osborn Testing, never the production keys", () => {
    const env = devEnvFrom(raw, 5173);
    expect(env.SUPABASE_URL).toBe("https://xyxmvyqemvuffzfceodn.supabase.co");
    expect(env.SUPABASE_PUBLISHABLE_KEY).toBe("sb_publishable_test");
    expect(env.SUPABASE_SECRET_KEY).toBe("sb_secret_test");
  });
  it("uses the local origin", () => {
    expect(devEnvFrom(raw, 5173).PUBLIC_ORIGIN).toBe("http://localhost:5173");
  });
  it("carries the email and cron settings through", () => {
    const env = devEnvFrom(raw, 5173);
    expect(env.EMAIL_FROM).toBe("Test Co <office@example.com>");
    expect(env.CRON_SECRET).toBe("a-long-random-cron-secret-value");
  });
  it("refuses when the test URL is the production project", () => {
    expect(() => devEnvFrom({ ...raw, TEST_SUPABASE_URL: raw.SUPABASE_URL }, 5173)).toThrow(/production/);
  });
  it("names any missing setting", () => {
    expect(() => devEnvFrom({ ...raw, EMAIL_FROM: "" }, 5173)).toThrow(/EMAIL_FROM/);
  });
  it("refuses live Stripe keys, whatever the mode says", () => {
    expect(() => devEnvFrom({ ...raw, STRIPE_MODE: "live" }, 5173)).toThrow(/live/);
    expect(() => devEnvFrom({ ...raw, STRIPE_SECRET_KEY: "sk_live_x" }, 5173)).toThrow(/live/);
    expect(() => devEnvFrom({ ...raw, STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x" }, 5173)).not.toThrow();
  });
});
