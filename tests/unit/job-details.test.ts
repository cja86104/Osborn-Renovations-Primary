import { describe, expect, it } from "vitest";
import { charCount, CREW_NOTES_MAX, WORK_DETAILS_MAX } from "~/lib/jobs";
import { jobDetailsSchema } from "~/lib/jobs.server";

describe("job work details and crew notes input", () => {
  it("limits match the database (0033)", () => {
    expect(WORK_DETAILS_MAX).toBe(4000);
    expect(CREW_NOTES_MAX).toBe(2000);
  });

  it("counts characters, not UTF-16 units", () => {
    expect(charCount("😀".repeat(3))).toBe(3);
    expect("😀".repeat(3).length).toBe(6);
  });

  it("blank or whitespace-only text is empty", () => {
    expect(jobDetailsSchema.parse({ workDetails: "  \n ", crewNotes: "\t " })).toEqual({ workDetails: null, crewNotes: null });
  });

  it("missing fields are empty", () => {
    expect(jobDetailsSchema.parse({})).toEqual({ workDetails: null, crewNotes: null });
  });

  it("trims the ends and keeps inner line breaks", () => {
    expect(jobDetailsSchema.parse({ workDetails: "\n Gut the bath\n\nNew tub \n", crewNotes: " Lockbox 4417 " })).toEqual({
      workDetails: "Gut the bath\n\nNew tub",
      crewNotes: "Lockbox 4417",
    });
  });

  it("accepts the limit counted in characters", () => {
    const parsed = jobDetailsSchema.parse({ workDetails: "😀".repeat(4000), crewNotes: "é".repeat(2000) });
    expect(parsed.workDetails?.length).toBe(8000);
    expect(parsed.crewNotes?.length).toBe(2000);
  });

  it("a form posted before the page loads (CRLF line breaks) counts each line break once and stores LF", () => {
    const parsed = jobDetailsSchema.parse({ crewNotes: "a\r\n".repeat(700) + "a" });
    expect(parsed.crewNotes).toBe("a\n".repeat(700) + "a");
    expect(charCount(parsed.crewNotes ?? "")).toBe(1401);
  });

  it("refuses work details over 4,000 characters", () => {
    const result = jobDetailsSchema.safeParse({ workDetails: "a".repeat(4001) });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Work details: use 4,000 characters or fewer.");
  });

  it("refuses crew notes over 2,000 characters", () => {
    const result = jobDetailsSchema.safeParse({ crewNotes: "a".repeat(2001) });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Crew notes: use 2,000 characters or fewer.");
  });
});
