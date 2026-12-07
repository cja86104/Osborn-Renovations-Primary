import { describe, expect, it } from "vitest";
import { readTestEnv } from "./support/env";

const complete = {
  TEST_SUPABASE_URL: "https://xyxmvyqemvuffzfceodn.supabase.co",
  TEST_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  TEST_SUPABASE_SECRET_KEY: "sb_secret_test",
};

describe("readTestEnv", () => {
  it("refuses the production project", () => {
    expect(() => readTestEnv({ ...complete, TEST_SUPABASE_URL: "https://cggyplbjclillyggwuts.supabase.co" })).toThrow(
      /cggyplbjclillyggwuts/,
    );
  });

  it("refuses the production project in any letter case", () => {
    expect(() => readTestEnv({ ...complete, TEST_SUPABASE_URL: "https://CGGYPLBJCLILLYGGWUTS.supabase.co" })).toThrow(
      /production/i,
    );
  });

  it("refuses when a test variable is missing and names it", () => {
    expect(() => readTestEnv({ ...complete, TEST_SUPABASE_SECRET_KEY: "" })).toThrow(/TEST_SUPABASE_SECRET_KEY/);
  });

  it("returns the test project settings", () => {
    expect(readTestEnv(complete)).toEqual({
      url: "https://xyxmvyqemvuffzfceodn.supabase.co",
      publishableKey: "sb_publishable_test",
      secretKey: "sb_secret_test",
    });
  });
});
