import { describe, expect, it } from "vitest";
import { renderProposalNudgeEmail, renderVisitConfirmationEmail, renderVisitReminderEmail } from "~/lib/email/templates";
import { renderQueuedEmail } from "~/lib/outbound/queue.server";

const visit = {
  companyName: "Osborn Renovations",
  companyPhone: "717-555-0100",
  customerName: "Ray Keller",
  startsAt: "2026-12-12T13:00:00Z",
  timezone: "America/New_York",
  addressLine: "14 Pine St, Carlisle",
};

describe("homeowner emails (Phase 2 spec §6)", () => {
  it("the visit confirmation names the company and the time in the company's timezone, with no link", () => {
    const email = renderVisitConfirmationEmail(visit);
    expect(email.subject).toBe("Osborn Renovations: your site visit is booked");
    expect(email.text).toContain("Saturday, December 12 at 8:00 AM");
    expect(email.text).toContain("14 Pine St, Carlisle");
    expect(email.text).toContain("717-555-0100");
    expect(email.html).not.toMatch(/https?:/);
    expect(email.text).not.toMatch(/https?:/);
  });

  it("the reminder says tomorrow", () => {
    const email = renderVisitReminderEmail(visit);
    expect(email.subject).toBe("Osborn Renovations: see you tomorrow");
    expect(email.text).toContain("8:00 AM");
  });

  it("the nudge names the job and leaves the phone out when the company has none", () => {
    const email = renderProposalNudgeEmail({ companyName: "Osborn Renovations", companyPhone: null, customerName: "Dana Miller", jobLine: "Kitchen remodel" });
    expect(email.text).toContain("Kitchen remodel");
    expect(email.text).not.toContain("null");
    expect(email.html).not.toMatch(/https?:/);
  });

  it("escapes markup", () => {
    const email = renderVisitConfirmationEmail({ ...visit, customerName: "<b>Ray</b>" });
    expect(email.html).not.toContain("<b>Ray</b>");
    expect(email.html).toContain("&lt;b&gt;Ray&lt;/b&gt;");
  });

  it("queued payloads render, and a malformed time is refused", () => {
    expect(renderQueuedEmail("visit_reminder", visit, "https://www.example.com").subject).toContain("tomorrow");
    expect(renderQueuedEmail("proposal_nudge", { ...visit, jobLine: "Bathroom" }, "https://www.example.com").text).toContain("Bathroom");
    expect(() => renderQueuedEmail("visit_confirmation", { ...visit, startsAt: "soon" }, "https://www.example.com")).toThrow();
  });
});
