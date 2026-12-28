import { createHash, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deliverDue, type EmailTransport, type OutboundEmail } from "~/lib/outbound/queue.server";
import { createResendTransport } from "~/lib/outbound/resend.server";
import { MAX_ATTEMPTS } from "~/lib/outbound/rules";
import { fakeSupabase, type FakeSupabase } from "./support/supabase-http";

const ORIGIN = "https://www.example.com";
const PDF = new TextEncoder().encode("%PDF-1.7 the executed contract");
const SHA = createHash("sha256").update(PDF).digest("hex");
const ids = { delivery: randomUUID(), revision: randomUUID(), contract: randomUUID(), file: randomUUID(), op: randomUUID() };

function setup(opts: { attempts?: number; due?: boolean } = {}) {
  const delivery: Record<string, unknown> = {
    id: ids.delivery, document_kind: "contract", document_id: ids.revision, file_id: ids.file, file_sha256: SHA,
    recipient_email: "dana@example.test", channel: "email", status: "queued", attempts: 0, last_error: null, updated_at: "2026-12-20T00:00:00Z",
  };
  const op: Record<string, unknown> = {
    id: ids.op, operation_key: `contract_executed:${ids.delivery}:1766000000000`, channel: "email", recipient: "dana@example.test",
    template: "contract_executed", status: "sending", attempts: opts.attempts ?? 1, last_error: null,
    payload: { delivery: ids.delivery, companyName: "Osborn Renovations", title: "Kitchen remodel", path: "/portal/contracts" },
  };
  const state: FakeSupabase = {
    tables: {
      document_deliveries: [delivery],
      contract_revisions: [{ id: ids.revision, contract_id: ids.contract }],
      signing_requests: [
        { id: randomUUID(), document_kind: "contract", document_id: ids.revision, signer_role: "homeowner", signer_email: "sam@example.test", signer_name: "Sam Miller" },
        { id: randomUUID(), document_kind: "contract", document_id: ids.revision, signer_role: "homeowner", signer_email: "dana@example.test", signer_name: "Dana Miller" },
      ],
      files: [{ id: ids.file, bucket: "private", path: "contracts/executed.pdf", status: "ready" }],
      outbound_operations: [op],
    },
    rpc: { claim_outbound: () => [{ ...op }], homeowner_message_still_due: () => opts.due ?? true },
    storage: { "private/contracts/executed.pdf": PDF },
  };
  return { state, delivery, op };
}

function recorder(failWith?: string): EmailTransport & { sent: OutboundEmail[] } {
  const sent: OutboundEmail[] = [];
  return {
    sent,
    send(message) {
      if (failWith !== undefined) return Promise.reject(new Error(failWith));
      sent.push(message);
      return Promise.resolve({ providerId: "prov-1" });
    },
  };
}

const deliver = (state: FakeSupabase, transport: EmailTransport) =>
  deliverDue(fakeSupabase(state), { limit: 10, leaseSeconds: 60, publicOrigin: ORIGIN }, transport);

let logged: string[];
beforeEach(() => {
  logged = [];
  vi.spyOn(console, "error").mockImplementation((message: unknown) => {
    logged.push(String(message));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("emailing the executed contract (Phase 4 Task 7)", () => {
  it("attaches the stored PDF, greets the signer by name and links to their contract", async () => {
    const { state } = setup();
    const transport = recorder();
    expect(await deliver(state, transport)).toEqual({ sent: 1, failed: 0, deferred: 0, withdrawn: 0, missing: 0 });
    const email = transport.sent[0];
    expect(email?.to).toBe("dana@example.test");
    expect(email?.text).toContain("Hi Dana Miller,");
    expect(email?.text).toContain(`${ORIGIN}/portal/contracts/${ids.contract}`);
    expect(email?.attachments?.map((a) => a.filename)).toEqual(["Signed contract - Kitchen remodel.pdf"]);
    expect(Buffer.from(email?.attachments?.[0]?.content ?? []).equals(Buffer.from(PDF))).toBe(true);
    expect(logged).toEqual([]);
  });

  it("moves the delivery from queued to sent and counts the try", async () => {
    const { state, delivery, op } = setup();
    await deliver(state, recorder());
    expect(delivery).toMatchObject({ status: "sent", attempts: 1, last_error: null });
    // The Contract card shows this as the day it was emailed.
    expect(delivery.updated_at).not.toBe("2026-12-20T00:00:00Z");
    expect(op).toMatchObject({ status: "sent", provider_id: "prov-1", payload: null });
  });

  it("keeps the delivery queued while the email will be retried, with the try and its error", async () => {
    const { state, delivery, op } = setup();
    expect((await deliver(state, recorder("provider unavailable"))).deferred).toBe(1);
    expect(delivery).toMatchObject({ status: "queued", attempts: 1, last_error: "provider unavailable" });
    expect(op).toMatchObject({ status: "pending" });
    expect(op.payload).not.toBeNull();
  });

  it("moves the delivery from queued to failed on the last try", async () => {
    const { state, delivery } = setup({ attempts: MAX_ATTEMPTS });
    delivery.attempts = MAX_ATTEMPTS - 1;
    expect((await deliver(state, recorder("provider unavailable"))).failed).toBe(1);
    expect(delivery).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS, last_error: "provider unavailable" });
  });

  it("resend keeps the executed hash: a file that no longer matches is never sent and is failed at once", async () => {
    const { state, delivery, op } = setup();
    state.storage["private/contracts/executed.pdf"] = new TextEncoder().encode("%PDF-1.7 another file");
    const transport = recorder();
    expect((await deliver(state, transport)).failed).toBe(1);
    expect(transport.sent).toHaveLength(0);
    expect(delivery).toMatchObject({ status: "failed", attempts: 1, file_sha256: SHA });
    expect(delivery.last_error).toContain("doesn't match its fingerprint");
    expect(op).toMatchObject({ status: "failed", payload: null });
  });

  it("fails at once when the contract's file record is gone", async () => {
    const { state, delivery } = setup();
    delivery.file_id = null;
    const transport = recorder();
    expect((await deliver(state, transport)).failed).toBe(1);
    expect(transport.sent).toHaveLength(0);
    expect(delivery.status).toBe("failed");
  });

  it("retries when storage can't give the file right now", async () => {
    const { state, delivery } = setup();
    state.storage = {};
    const transport = recorder();
    expect((await deliver(state, transport)).deferred).toBe(1);
    expect(transport.sent).toHaveLength(0);
    expect(delivery).toMatchObject({ status: "queued", attempts: 1 });
  });

  it("a delivery already sent never goes back when a later step fails", async () => {
    const { state, delivery } = setup();
    delivery.status = "sent";
    await deliver(state, recorder("provider unavailable"));
    expect(delivery).toMatchObject({ status: "sent", attempts: 0, last_error: null });
  });

  it("a delivery that disappears while its email is out is reported, not counted as sent", async () => {
    const { state } = setup();
    const transport: EmailTransport = {
      send() {
        state.tables.document_deliveries = [];
        return Promise.resolve({ providerId: "prov-1" });
      },
    };
    expect(await deliver(state, transport)).toMatchObject({ sent: 0, missing: 1 });
    expect(logged.join()).toContain(ids.delivery);
  });

  it("is withdrawn when it is no longer due, leaving the delivery as it was", async () => {
    const { state, delivery } = setup({ due: false });
    const transport = recorder();
    expect((await deliver(state, transport)).withdrawn).toBe(1);
    expect(transport.sent).toHaveLength(0);
    expect(delivery).toMatchObject({ status: "queued", attempts: 0 });
  });
});

describe("the Resend transport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  async function posted(attachments?: OutboundEmail["attachments"]): Promise<Record<string, unknown>> {
    const bodies: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(await new Request(input, init).text());
      return new Response(JSON.stringify({ id: "re_1" }), { headers: { "Content-Type": "application/json" } });
    });
    await createResendTransport("re_test", "John Osborn <john@example.test>").send({
      to: "dana@osborn-mail.net", subject: "S", html: "<p>H</p>", text: "T", idempotencyKey: "k", ...(attachments === undefined ? {} : { attachments }),
    });
    return JSON.parse(bodies[0] ?? "{}") as Record<string, unknown>;
  }
  it("sends an attachment as base64", async () => {
    expect((await posted([{ filename: "Signed contract.pdf", content: PDF }])).attachments).toEqual([
      expect.objectContaining({ filename: "Signed contract.pdf", content: Buffer.from(PDF).toString("base64") }),
    ]);
  });
  it("sends no attachments when there are none", async () => {
    expect((await posted()).attachments).toBeUndefined();
  });
});
