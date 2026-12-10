import { describe, expect, it } from "vitest";
import { inviteFormSchema } from "~/lib/people.server";

const JOB = "6e302d60-dce7-4d52-af47-1339722cce46";
const COMPANY = "0b1f7a2c-5d3e-4f6a-8b9c-1d2e3f4a5b6c";

function fieldErrors(input: Record<string, string>) {
  const result = inviteFormSchema.safeParse(input);
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map((i) => [String(i.path[0]), i.message]));
}

describe("inviteFormSchema", () => {
  it("accepts a crew invite without a job, lowercasing the email", () => {
    expect(inviteFormSchema.parse({ email: " Dale@Example.com ", displayName: " Dale Morgan ", role: "crew", jobId: "", subCompanyId: "" })).toEqual({
      email: "dale@example.com",
      displayName: "Dale Morgan",
      role: "crew",
      jobId: null,
      subCompanyId: null,
    });
  });
  it("requires a job for a homeowner", () => {
    expect(fieldErrors({ email: "h@example.com", displayName: "Erin", role: "homeowner", jobId: "", subCompanyId: "" })).toEqual({
      jobId: "Choose the job this homeowner is invited to.",
    });
  });
  it("requires a job and a company for a trade partner", () => {
    expect(fieldErrors({ email: "s@example.com", displayName: "Ray", role: "sub", jobId: "", subCompanyId: "" })).toEqual({
      jobId: "Choose the job this trade partner is invited to.",
      subCompanyId: "Choose the trade partner company.",
    });
  });
  it("keeps the job and company only where the role uses them", () => {
    expect(inviteFormSchema.parse({ email: "o@example.com", displayName: "Dana", role: "office", jobId: JOB, subCompanyId: COMPANY })).toMatchObject({
      jobId: null,
      subCompanyId: null,
    });
    expect(inviteFormSchema.parse({ email: "s@example.com", displayName: "Ray", role: "sub", jobId: JOB, subCompanyId: COMPANY })).toMatchObject({
      jobId: JOB,
      subCompanyId: COMPANY,
    });
    expect(inviteFormSchema.parse({ email: "h@example.com", displayName: "Erin", role: "homeowner", jobId: JOB, subCompanyId: COMPANY })).toMatchObject({
      jobId: JOB,
      subCompanyId: null,
    });
  });
  it("names each bad field", () => {
    expect(fieldErrors({ email: "not-an-email", displayName: "  ", role: "boss", jobId: "x", subCompanyId: "" })).toMatchObject({
      email: "Enter an email address.",
      displayName: "Enter the person's name.",
      role: "Choose a role.",
    });
  });
});
