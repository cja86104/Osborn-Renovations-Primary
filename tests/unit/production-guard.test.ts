import { describe, expect, it } from "vitest";
import { assertNotProduction, PRODUCTION_PROJECT_REF } from "../../scripts/lib/production-guard";

describe("assertNotProduction", () => {
  it("throws when a connection string points at production", () => {
    expect(() => { assertNotProduction(`postgresql://postgres.${PRODUCTION_PROJECT_REF}:pw@aws-0-us-east-1.pooler.supabase.com:5432/postgres`, "TEST_DATABASE_URL"); },
    ).toThrow(/TEST_DATABASE_URL/);
  });
  it("throws regardless of letter case", () => {
    expect(() => { assertNotProduction(PRODUCTION_PROJECT_REF.toUpperCase(), "X"); }).toThrow(/production/i);
  });
  it("throws on an empty value", () => {
    expect(() => { assertNotProduction("  ", "TEST_DATABASE_URL"); }).toThrow(/TEST_DATABASE_URL/);
  });
  it("accepts the testing project", () => {
    expect(() => { assertNotProduction("https://xyxmvyqemvuffzfceodn.supabase.co", "TEST_SUPABASE_URL"); }).not.toThrow();
  });
});
