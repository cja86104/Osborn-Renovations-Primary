import { describe, expect, it } from "vitest";
import { UploadError } from "~/lib/files/upload.server";

describe("UploadError", () => {
  it("keeps the underlying database or storage error as its cause", () => {
    const underlying = { code: "42501", message: "new row violates row-level security policy" };
    const err = new UploadError("not_allowed", "You can't add files here.", underlying);
    expect(err.message).toBe("You can't add files here.");
    expect(err.cause).toBe(underlying);
  });
});
