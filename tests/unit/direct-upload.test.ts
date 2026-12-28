import { describe, expect, it } from "vitest";
import { photoUploadSummary, signReply } from "~/lib/files/direct-upload.client";
import { signUploadSchema } from "~/lib/files/direct-upload.server";

const LEAD = "8d7a3c1e-2f4b-4c6d-9e8f-0a1b2c3d4e5f";
const ok = { to: { leadId: LEAD }, mimeType: "image/jpeg", byteSize: 1024, sha256: "a".repeat(64), originalName: "kitchen.jpg" };

describe("signUploadSchema (Phase 2 spec §8)", () => {
  it("takes a lead photo up to 25 MB", () => {
    expect(signUploadSchema.safeParse(ok).success).toBe(true);
    expect(signUploadSchema.safeParse({ ...ok, byteSize: 25 * 1024 * 1024 }).success).toBe(true);
  });
  it("takes the photo of a check for a job, but not one for both or neither", () => {
    expect(signUploadSchema.safeParse({ ...ok, to: { jobId: LEAD } }).success).toBe(true);
    for (const to of [{ leadId: LEAD, jobId: LEAD }, {}, undefined]) expect(signUploadSchema.safeParse({ ...ok, to }).success).toBe(false);
  });
  it("refuses anything bigger, a bad hash, a PDF or a missing lead", () => {
    expect(signUploadSchema.safeParse({ ...ok, byteSize: 25 * 1024 * 1024 + 1 }).success).toBe(false);
    expect(signUploadSchema.safeParse({ ...ok, sha256: "xyz" }).success).toBe(false);
    expect(signUploadSchema.safeParse({ ...ok, mimeType: "application/pdf" }).success).toBe(false);
    expect(signUploadSchema.safeParse({ ...ok, to: { leadId: "nope" } }).success).toBe(false);
  });
});

describe("signReply (deep review: the browser checks the server's reply)", () => {
  it("takes a reply with a file id and an upload address", () => {
    expect(signReply({ fileId: LEAD, signedUrl: "https://example.test/upload" })).toEqual({ fileId: LEAD, signedUrl: "https://example.test/upload" });
  });
  it("refuses anything else", () => {
    for (const bad of [null, "text", {}, { fileId: LEAD }, { fileId: 7, signedUrl: "https://example.test/upload" }, { fileId: LEAD, signedUrl: null }]) {
      expect(signReply(bad)).toBeNull();
    }
  });
});

describe("photoUploadSummary (deep review: one failed photo doesn't stop the rest)", () => {
  it("says nothing when every photo was added", () => {
    expect(photoUploadSummary(3, [])).toBeNull();
  });
  it("names the one photo that failed and why", () => {
    expect(photoUploadSummary(1, [{ name: "porch.jpg", message: "The photo didn't upload." }])).toBe("porch.jpg: The photo didn't upload.");
  });
  it("counts the failures when several were picked", () => {
    expect(
      photoUploadSummary(5, [
        { name: "a.jpg", message: "The photo didn't upload." },
        { name: "b.jpg", message: "That photo can't be added." },
      ]),
    ).toBe("2 of 5 photos weren't added. a.jpg: The photo didn't upload. b.jpg: That photo can't be added.");
  });
});
