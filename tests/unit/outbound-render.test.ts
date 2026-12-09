import { describe, expect, it } from "vitest";
import { createInvitationToken } from "~/lib/auth/tokens.server";
import { invitationLink, renderQueuedEmail } from "~/lib/outbound/queue.server";

const { token } = createInvitationToken();
const payload = {
  token,
  role: "homeowner",
  companyName: "Osborn Renovations",
  inviterName: "Olivia",
  recipientName: "Hank",
  expiresAt: "2026-12-15T17:00:00.000Z",
  timezone: "America/New_York",
};

describe("queued invitation emails", () => {
  it("link to this installation's invitation page for the stored token", () => {
    const email = renderQueuedEmail("invitation", payload, "https://www.example.com");
    expect(email.text).toContain(`https://www.example.com/invite/${token}`);
    expect(email.html).toContain(`https://www.example.com/invite/${token}`);
  });
  it("ignore any link stored with the payload", () => {
    const email = renderQueuedEmail("invitation", { ...payload, acceptUrl: "https://evil.example.test/x" }, "https://www.example.com");
    expect(email.text).not.toContain("evil.example.test");
    expect(email.html).not.toContain("evil.example.test");
  });
  it("use the role's label", () => {
    expect(renderQueuedEmail("invitation", payload, "https://www.example.com").text.toLowerCase()).toContain("homeowner");
  });
  it("refuse a payload whose token isn't one of ours", () => {
    expect(() => renderQueuedEmail("invitation", { ...payload, token: "../../evil" }, "https://www.example.com")).toThrow();
    expect(() => renderQueuedEmail("invitation", { ...payload, token: undefined }, "https://www.example.com")).toThrow();
  });
  it("refuse an unknown role", () => {
    expect(() => renderQueuedEmail("invitation", { ...payload, role: "admin" }, "https://www.example.com")).toThrow();
  });
});

describe("invitationLink", () => {
  it("keeps only the origin of the configured address", () => {
    expect(invitationLink("https://www.example.com/some/path?x=1", token)).toBe(`https://www.example.com/invite/${token}`);
    expect(invitationLink("http://localhost:5173", token)).toBe(`http://localhost:5173/invite/${token}`);
  });
});

describe("queued notification emails", () => {
  const notification = {
    title: "You were added to Kitchen <remodel>",
    body: null,
    linkPath: "/office",
    companyName: "Osborn Renovations",
    recipientName: "Cara",
  };
  it("link to the notification's page on this installation", () => {
    const email = renderQueuedEmail("notification", { ...notification, linkPath: "/office/notifications" }, "https://www.example.com");
    expect(email.text).toContain("https://www.example.com/office/notifications");
    expect(email.html).toContain('href="https://www.example.com/office/notifications"');
  });
  it("send an unsafe or missing path home instead of off the site", () => {
    for (const linkPath of ["//evil.example", "/\\evil.example", "https://evil.example", null]) {
      const email = renderQueuedEmail("notification", { ...notification, linkPath }, "https://www.example.com");
      // Home is the bare address, which sends each person to their own area once signed in.
      expect(email.text).toContain("https://www.example.com/\n");
      expect(email.text).not.toContain("/office");
      expect(email.html).not.toContain("evil.example");
    }
  });
  it("escape the title in the HTML and name the company in the subject", () => {
    const email = renderQueuedEmail("notification", notification, "https://www.example.com");
    expect(email.subject).toBe("Osborn Renovations: You were added to Kitchen <remodel>");
    expect(email.html).toContain("Kitchen &lt;remodel&gt;");
    expect(email.html).not.toContain("<remodel>");
  });
  it("include the body when there is one", () => {
    expect(renderQueuedEmail("notification", { ...notification, body: "Starts Monday." }, "https://www.example.com").text).toContain("Starts Monday.");
  });
  it("refuse a payload missing what the email needs", () => {
    expect(() => renderQueuedEmail("notification", { ...notification, title: "" }, "https://www.example.com")).toThrow();
    expect(() => renderQueuedEmail("notification", { ...notification, companyName: undefined }, "https://www.example.com")).toThrow();
  });
});
