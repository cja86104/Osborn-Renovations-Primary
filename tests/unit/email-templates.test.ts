import { describe, expect, it } from "vitest";
import { renderInvitationEmail } from "~/lib/email/templates";

const base = {
  companyName: "Osborn Renovations",
  inviterName: "Jane Office",
  recipientName: "Pat Homeowner",
  roleLabel: "Homeowner",
  acceptUrl: "https://www.example.com/invite/abcDEF123",
  expiresAt: new Date("2026-12-14T17:00:00Z"),
  timezone: "America/New_York",
};

describe("renderInvitationEmail", () => {
  it("names the company in the subject", () => {
    expect(renderInvitationEmail(base).subject).toBe("Osborn Renovations invited you");
  });

  it("text version has the company, role, link and expiry in the company's timezone", () => {
    const { text } = renderInvitationEmail(base);
    expect(text).toContain("Osborn Renovations");
    expect(text).toContain("homeowner");
    expect(text).toContain("https://www.example.com/invite/abcDEF123");
    expect(text).toContain("December 14, 2026 at 12:00 PM");
  });

  it("html version links the accept button to the invitation", () => {
    expect(renderInvitationEmail(base).html).toContain('href="https://www.example.com/invite/abcDEF123"');
  });

  it("escapes markup in names", () => {
    const { html } = renderInvitationEmail({ ...base, companyName: "<script>alert(1)</script>", recipientName: 'A "B" & C' });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("A &quot;B&quot; &amp; C");
  });
});
