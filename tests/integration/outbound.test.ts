import { afterAll, describe, expect, it } from "vitest";
import { createInvitationToken } from "~/lib/auth/tokens.server";
import { deliverDue, enqueueEmail, type EmailTransport, type InvitationPayload, type OutboundEmail } from "~/lib/outbound/queue.server";
import { MAX_ATTEMPTS } from "~/lib/outbound/rules";
import { adminClient } from "./support/clients";
import { getTestEnv } from "./support/env";

const prefix = `test-${crypto.randomUUID()}:`;
const ORIGIN = "https://www.example.test";
const { token } = createInvitationToken();
const data: InvitationPayload = {
  token,
  role: "crew",
  companyName: "Test Company",
  inviterName: "Office",
  recipientName: "Recipient",
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  timezone: "America/New_York",
};

function recordingTransport(fail = false): EmailTransport & { sent: OutboundEmail[] } {
  const sent: OutboundEmail[] = [];
  return {
    sent,
    send(message) {
      if (fail) return Promise.reject(new Error("provider unavailable"));
      sent.push(message);
      return Promise.resolve({ providerId: `prov-${String(sent.length)}` });
    },
  };
}

async function row(key: string) {
  const { data: r, error } = await adminClient().from("outbound_operations").select("*").eq("operation_key", key).single();
  if (error !== null) throw new Error(error.message);
  return r;
}

afterAll(async () => {
  getTestEnv();
  await adminClient().from("outbound_operations").delete().like("operation_key", `${prefix}%`);
});

describe("outbound queue", () => {
  it("enqueueing twice with one key creates one row", async () => {
    getTestEnv();
    const key = `${prefix}dupe`;
    const first = await enqueueEmail(adminClient(), { operationKey: key, to: "r@example.test", template: "invitation", data });
    const second = await enqueueEmail(adminClient(), { operationKey: key, to: "r@example.test", template: "invitation", data });
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.id).toBe(first.id);
  });

  it("sends, records the provider id and erases the payload", async () => {
    const key = `${prefix}ok`;
    await enqueueEmail(adminClient(), { operationKey: key, to: "r@example.test", template: "invitation", data });
    const transport = recordingTransport();
    const result = await deliverDue(adminClient(), { limit: 10, leaseSeconds: 60, keyPrefix: key, publicOrigin: ORIGIN }, transport);
    expect(result.sent).toBe(1);
    expect(transport.sent[0]?.idempotencyKey).toBe(key);
    expect(transport.sent[0]?.subject).toBe("Test Company invited you");
    const r = await row(key);
    expect(r.status).toBe("sent");
    expect(r.provider_id).toBe("prov-1");
    expect(r.payload).toBeNull();
  });

  it("builds the link from this installation's origin and ignores any link stored in the payload", async () => {
    const key = `${prefix}link`;
    const inserted = await adminClient().from("outbound_operations").insert({
      operation_key: key,
      channel: "email",
      recipient: "r@example.test",
      template: "invitation",
      payload: { ...data, acceptUrl: "https://evil.example.test/steal" },
    });
    if (inserted.error !== null) throw new Error(inserted.error.message);
    const transport = recordingTransport();
    await deliverDue(adminClient(), { limit: 10, leaseSeconds: 60, keyPrefix: key, publicOrigin: ORIGIN }, transport);
    const sent = transport.sent[0];
    expect(sent?.text).toContain(`${ORIGIN}/invite/${token}`);
    expect(sent?.text).not.toContain("evil.example.test");
    expect(sent?.html).not.toContain("evil.example.test");
  });

  it("a failed send schedules a retry with backoff and never stores the message body", async () => {
    const key = `${prefix}retry`;
    await enqueueEmail(adminClient(), { operationKey: key, to: "r@example.test", template: "invitation", data });
    const result = await deliverDue(adminClient(), { limit: 10, leaseSeconds: 60, keyPrefix: key, publicOrigin: ORIGIN }, recordingTransport(true));
    expect(result.deferred).toBe(1);
    const r = await row(key);
    expect(r.status).toBe("pending");
    expect(r.attempts).toBe(1);
    const waitMinutes = (new Date(r.next_attempt_at).getTime() - Date.now()) / 60_000;
    expect(waitMinutes).toBeGreaterThan(1.5);
    expect(waitMinutes).toBeLessThan(2.5);
    expect(r.last_error).toContain("provider unavailable");
    expect(r.last_error).not.toContain(token);
  });

  it(`ends in failed after ${String(MAX_ATTEMPTS)} attempts and erases the payload`, async () => {
    const key = `${prefix}dead`;
    await enqueueEmail(adminClient(), { operationKey: key, to: "r@example.test", template: "invitation", data });
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await adminClient().from("outbound_operations").update({ next_attempt_at: new Date(Date.now() - 1000).toISOString() }).eq("operation_key", key);
      await deliverDue(adminClient(), { limit: 10, leaseSeconds: 60, keyPrefix: key, publicOrigin: ORIGIN }, recordingTransport(true));
    }
    const r = await row(key);
    expect(r.status).toBe("failed");
    expect(r.attempts).toBe(MAX_ATTEMPTS);
    expect(r.payload).toBeNull();
  });

  it("a homeowner message that is no longer due is withdrawn, never sent (Phase 2 final review #2)", async () => {
    // A visit reminder for a visit that doesn't exist: homeowner_message_still_due says no, whatever the switch.
    const key = `visit_reminder:${crypto.randomUUID()}:1`;
    const inserted = await adminClient()
      .from("outbound_operations")
      .insert({
        operation_key: key,
        channel: "email",
        recipient: "withdrawn@example.test",
        template: "visit_reminder",
        payload: { companyName: "Test Company", companyPhone: null, customerName: "Ray", timezone: "America/New_York", startsAt: new Date().toISOString(), addressLine: "1 A St" },
      })
      .select("id");
    expect(inserted.error).toBeNull();
    try {
      const transport = recordingTransport();
      const result = await deliverDue(adminClient(), { limit: 10, leaseSeconds: 60, keyPrefix: key, publicOrigin: ORIGIN }, transport);
      expect(result.withdrawn).toBe(1);
      expect(transport.sent).toHaveLength(0);
      const r = await row(key);
      expect(r.status).toBe("failed");
      expect(r.last_error).toBe("Withdrawn: no longer due");
      expect(r.payload).toBeNull();
    } finally {
      await adminClient().from("outbound_operations").delete().eq("operation_key", key);
    }
  });

  it("an email about a message that is no longer unread is withdrawn, never sent (Phase 6A Task 3)", async () => {
    // No such alert: message_alert_still_due says no.
    const key = `message:${crypto.randomUUID()}`;
    const payload = { companyName: "Test Company", recipientName: "Ray", author: null, jobName: null, count: 1, since: new Date().toISOString(), timezone: "America/New_York", linkPath: "/field/messages" };
    const inserted = await adminClient().from("outbound_operations").insert({ operation_key: key, channel: "email", recipient: "withdrawn@example.test", template: "message_alert", payload }).select("id");
    expect(inserted.error).toBeNull();
    try {
      const transport = recordingTransport();
      const result = await deliverDue(adminClient(), { limit: 10, leaseSeconds: 60, keyPrefix: key, publicOrigin: ORIGIN }, transport);
      expect(result.withdrawn).toBe(1);
      expect(transport.sent).toHaveLength(0);
    } finally {
      await adminClient().from("outbound_operations").delete().eq("operation_key", key);
    }
  });

  it("a row that disappears while its email is out is reported, not counted as sent (deep review)", async () => {
    const key = `${prefix}vanished`;
    await enqueueEmail(adminClient(), { operationKey: key, to: "r@example.test", template: "invitation", data });
    const transport: EmailTransport = {
      async send() {
        const removed = await adminClient().from("outbound_operations").delete().eq("operation_key", key).select("id");
        expect(removed.data).toHaveLength(1);
        return { providerId: "prov-vanished" };
      },
    };
    const result = await deliverDue(adminClient(), { limit: 10, leaseSeconds: 60, keyPrefix: key, publicOrigin: ORIGIN }, transport);
    expect(result.sent).toBe(0);
    expect(result.missing).toBe(1);
  });

  it("two concurrent deliveries never send the same row twice", async () => {
    const key = `${prefix}race`;
    await enqueueEmail(adminClient(), { operationKey: key, to: "r@example.test", template: "invitation", data });
    const transport = recordingTransport();
    await Promise.all([
      deliverDue(adminClient(), { limit: 10, leaseSeconds: 60, keyPrefix: key, publicOrigin: ORIGIN }, transport),
      deliverDue(adminClient(), { limit: 10, leaseSeconds: 60, keyPrefix: key, publicOrigin: ORIGIN }, transport),
    ]);
    expect(transport.sent).toHaveLength(1);
  });
});
