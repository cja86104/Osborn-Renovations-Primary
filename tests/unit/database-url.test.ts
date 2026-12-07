import { describe, expect, it } from "vitest";
import { assertDatabaseUrl } from "../../scripts/lib/database-url";

describe("assertDatabaseUrl", () => {
  it("accepts a Postgres connection string", () => {
    expect(() => {
      assertDatabaseUrl("postgresql://postgres.abc:pw@aws-0-us-east-1.pooler.supabase.com:5432/postgres", "X");
    }).not.toThrow();
  });
  it("accepts the postgres:// scheme", () => {
    expect(() => {
      assertDatabaseUrl("postgres://postgres:pw@db.abc.supabase.co:5432/postgres", "X");
    }).not.toThrow();
  });
  it("rejects the REST API URL with a hint about where to find the right one", () => {
    expect(() => {
      assertDatabaseUrl("https://xyxmvyqemvuffzfceodn.supabase.co/rest/v1/", "TEST_DATABASE_URL");
    }).toThrow(/TEST_DATABASE_URL.*postgresql:\/\/.*Connect/s);
  });
  it("rejects a connection string without a password", () => {
    expect(() => {
      assertDatabaseUrl("postgresql://postgres@db.abc.supabase.co:5432/postgres", "TEST_DATABASE_URL");
    }).toThrow(/password/);
  });
});
