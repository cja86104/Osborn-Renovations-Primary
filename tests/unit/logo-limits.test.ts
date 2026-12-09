import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { ServerCtx } from "~/lib/auth/session.server";
import { saveBrandAsset } from "~/lib/company.server";
import type { Database } from "~/lib/database.types";
import { LOGO_MAX_BYTES, LOGO_MAX_LABEL, VERCEL_REQUEST_BODY_LIMIT } from "~/lib/files/limits";
import { UploadError } from "~/lib/files/upload.server";

/** A context whose client fails the test if it ever reaches the network. */
function offlineCtx(): ServerCtx {
  const supabase = createClient<Database>("http://offline.invalid", "offline", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: () => {
        throw new Error("the size check must run before any network call");
      },
    },
  });
  return { supabase, user: { id: crypto.randomUUID(), email: "owner@example.com", role: "owner", displayName: "Owner", subCompanyId: null } };
}

describe("logo size limit", () => {
  it("fits a full multipart request under Vercel's default 4.5 MB request body limit", () => {
    expect(LOGO_MAX_BYTES + 64 * 1024).toBeLessThan(VERCEL_REQUEST_BODY_LIMIT);
  });
  it("labels the limit the form shows", () => {
    expect(LOGO_MAX_LABEL).toBe("4 MB");
    expect(LOGO_MAX_BYTES).toBe(4 * 1024 * 1024);
  });
  it("refuses a larger logo before storing anything", async () => {
    const tooLarge = Buffer.alloc(LOGO_MAX_BYTES + 1, 1);
    const error = await saveBrandAsset(offlineCtx(), "logo", tooLarge, "big.png").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UploadError);
    expect(error).toMatchObject({ code: "too_large", message: "Logos can be up to 4 MB." });
  });
});

describe("brand art size limit", () => {
  it.each(["logo_dark", "icon", "sign_in_image"] as const)("refuses a %s larger than 4 MB before storing anything", async (slot) => {
    const tooLarge = Buffer.alloc(LOGO_MAX_BYTES + 1, 1);
    const error = await saveBrandAsset(offlineCtx(), slot, tooLarge, "big.png").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UploadError);
    expect(error).toMatchObject({ code: "too_large" });
  });
});
