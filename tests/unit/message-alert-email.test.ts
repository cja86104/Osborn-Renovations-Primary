// The email about a message nobody has read (Phase 6A Task 3): who and which job, never the words.
import { describe, expect, it } from "vitest";
import { deliverDue, renderQueuedEmail, type OutboundEmail } from "~/lib/outbound/queue.server";
import { fakeSupabase } from "./support/supabase-http";

const ORIGIN = "https://app.example.com";
const conversation = "3b1f6c0e-2c54-4d0b-9a51-0f4f0c1f7a11";
const payload = {
  companyName: "Osborn Renovations",
  recipientName: "Karen Bell",
  author: "Marcus Tate" as string | null,
  jobName: "Kitchen remodel" as string | null,
  count: 1,
  since: "2027-03-03T21:52:00Z",
  timezone: "America/New_York",
  linkPath: `/office/messages/${conversation}`,
};
const render = (over: Partial<typeof payload> = {}) => renderQueuedEmail("message_alert", { ...payload, ...over }, ORIGIN);

describe("the message alert email", () => {
  it("says who, which job and since when, and links to the conversation on this installation", () => {
    const email = render();
    expect(email.subject).toBe("Osborn Renovations: Marcus Tate sent you a message");
    for (const part of [email.text, email.html]) {
      expect(part).toContain("Hi Karen Bell,");
      expect(part).toContain("Marcus Tate sent you a message about Kitchen remodel. It has been waiting since 4:52 PM.");
      expect(part).toContain(`${ORIGIN}/office/messages/${conversation}`);
    }
  });

  it("counts more than one, and names nobody when several wrote", () => {
    expect(render({ count: 3 }).subject).toBe("Osborn Renovations: Marcus Tate sent you 3 messages");
    expect(render({ count: 3, author: null }).text).toContain("You have 3 new messages about Kitchen remodel. They have been waiting since 4:52 PM.");
    expect(render({ jobName: null }).text).toContain("Marcus Tate sent you a message. It has been waiting");
  });

  it("a private channel's names nobody and nothing", () => {
    const email = render({ author: null, jobName: null, linkPath: "/field/messages" });
    expect(email.subject).toBe("Osborn Renovations: you have a new message");
    expect(email.text).toContain("You have a new message. It has been waiting since 4:52 PM.");
    expect(email.text).toContain(`${ORIGIN}/field/messages`);
    expect(`${email.subject}${email.text}${email.html}`).not.toMatch(/marcus|kitchen|private|channel/i);
  });

  it("escapes names, and never leaves the site", () => {
    expect(render({ author: "<b>Marcus</b>" }).html).not.toContain("<b>Marcus");
    expect(render({ linkPath: "//evil.example" }).text).not.toContain("evil.example");
  });

  it("refuses a payload that holds the message's words", () => {
    expect(() => renderQueuedEmail("message_alert", { ...payload, body: "Can I take Friday off?" }, ORIGIN)).toThrow();
  });
});

describe("sending it", () => {
  const setup = (due: boolean) => {
    const op = { id: "op-1", operation_key: "message:a", template: "message_alert", recipient: "karen@example.test", payload, attempts: 1, status: "sending" };
    const sent: OutboundEmail[] = [];
    const asked: unknown[] = [];
    const state = {
      tables: { outbound_operations: [op] },
      rpc: {
        claim_outbound: () => [op],
        message_alert_still_due: (args: unknown) => {
          asked.push(args);
          return due;
        },
      },
      storage: {},
    };
    const run = () =>
      deliverDue(fakeSupabase(state), { limit: 10, leaseSeconds: 60, publicOrigin: ORIGIN }, {
        send: (message) => {
          sent.push(message);
          return Promise.resolve({ providerId: "prov-1" });
        },
      });
    return { run, sent, asked, op };
  };

  it("asks once more just before it goes", async () => {
    const s = setup(true);
    expect(await s.run()).toMatchObject({ sent: 1, withdrawn: 0 });
    expect(s.asked).toEqual([{ p_key: "message:a" }]);
    expect(s.sent).toHaveLength(1);
  });

  it("read meanwhile: withdrawn, never sent", async () => {
    const s = setup(false);
    expect(await s.run()).toMatchObject({ sent: 0, withdrawn: 1 });
    expect(s.sent).toEqual([]);
    expect(s.op).toMatchObject({ status: "failed", payload: null });
  });
});
