import Stripe from "stripe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { handleStripeMessage, type WebhookPorts } from "~/lib/stripe/webhook.server";
import { PAYMENT, session, stripeDispute, stripeRefund, stripeWorld } from "./support/stripe-fixture";

const SECRET = "whsec_test_only";
const stripe = new Stripe("sk_test_only");
const NOW = Math.floor(Date.now() / 1000);

function body(o: { id?: string; type?: string; payment?: unknown; live?: boolean } = {}): string {
  return JSON.stringify({
    id: o.id ?? "evt_1", object: "event", type: o.type ?? "checkout.session.completed", livemode: o.live ?? false,
    data: { object: { id: "cs_1", object: "checkout.session", metadata: "payment" in o ? { payment_id: o.payment } : { payment_id: PAYMENT }, customer_details: { email: "private@example.test" } } },
  });
}
const sign = (payload: string, o: { secret?: string; at?: number } = {}) =>
  stripe.webhooks.generateTestHeaderStringAsync({ payload, secret: o.secret ?? SECRET, timestamp: o.at ?? NOW });

function hook(world = stripeWorld({ now: session("complete", true, { status: "succeeded" }) })) {
  const finished = new Set<string>();
  const errors: (string | null)[] = [];
  const ports: WebhookPorts = {
    settings: { client: stripe, webhookSecret: SECRET, mode: "test" },
    begin: (id) => Promise.resolve(!finished.has(id)),
    finish: (id, error) => { errors.push(error); if (error === null) finished.add(id); return Promise.resolve(); },
    paymentOfIntent: (id) => Promise.resolve(id === "pi_1" ? PAYMENT : null),
    payments: world.ports,
  };
  return { ...world, ports, errors };
}
afterEach(() => { vi.restoreAllMocks(); });

describe("Stripe's messages", () => {
  it("records the payment and answers 200", async () => {
    const h = hook();
    const raw = body();
    expect(await handleStripeMessage(h.ports, raw, await sign(raw))).toBe(200);
    expect(h.world.recorded.map((r) => r.status)).toEqual(["succeeded"]);
  });

  it("an altered body, a wrong secret, a six-minute-old signature and none at all are refused", async () => {
    const h = hook();
    const raw = body();
    const good = await sign(raw);
    const tries: [string, string | null][] = [
      [raw.replace("cs_1", "cs_2"), good],
      [raw, await sign(raw, { secret: "whsec_other" })],
      [raw, await sign(raw, { at: NOW - 361 })],
      [raw, null],
      [raw, "nonsense"],
    ];
    for (const [payload, header] of tries) expect(await handleStripeMessage(h.ports, payload, header)).toBe(400);
    expect(h.world.calls).toEqual([]);
  });

  it("a repeated message does its work once", async () => {
    const h = hook();
    const raw = body();
    await handleStripeMessage(h.ports, raw, await sign(raw));
    const calls = h.world.calls.length;
    expect(await handleStripeMessage(h.ports, raw, await sign(raw))).toBe(200);
    expect(h.world.calls).toHaveLength(calls);
  });

  it("an old message after a new one changes nothing: Stripe is asked where the payment stands", async () => {
    const h = hook();
    for (const [id, type] of [["evt_2", "checkout.session.async_payment_succeeded"], ["evt_1", "checkout.session.completed"]] as const) {
      const raw = body({ id, type });
      expect(await handleStripeMessage(h.ports, raw, await sign(raw))).toBe(200);
    }
    expect(h.world.recorded.map((r) => r.status)).toEqual(["succeeded"]);
  });

  it("an unknown payment, one that isn't ours, and a kind we don't use are answered 200 and change nothing", async () => {
    const h = hook();
    for (const [i, o] of [{ payment: "3f1e2d3c-4b5a-4968-8778-695a4b3c2d1e" }, { payment: "order 7" }, { payment: undefined }, { type: "customer.created" }, { live: true }].entries()) {
      const raw = body({ id: `evt_${String(i)}`, ...o });
      expect(await handleStripeMessage(h.ports, raw, await sign(raw)), JSON.stringify(o)).toBe(200);
    }
    expect(h.world.recorded).toEqual([]);
  });

  it.each(["charge.refunded", "refund.updated", "refund.failed", "charge.dispute.created", "charge.dispute.updated", "charge.dispute.closed"])("%s finds the payment by Stripe's payment id and records what Stripe has now", async (type) => {
    const h = hook();
    h.world.refunds = [stripeRefund("re_1", "succeeded")];
    h.world.disputes = [stripeDispute("du_1", "lost")];
    const message = (intent: unknown, id: string) => JSON.stringify({ id, object: "event", type, livemode: false, data: { object: { id: "x", object: "x", amount: 1, payment_intent: intent } } });
    for (const [i, intent] of ["pi_1", { id: "pi_1" }].entries()) {
      h.world.moneyBack = [];
      const raw = message(intent, `evt_m${String(i)}`);
      expect(await handleStripeMessage(h.ports, raw, await sign(raw))).toBe(200);
      expect(h.world.moneyBack).toMatchObject([{ id: "re_1", status: "succeeded" }, { id: "du_1", outcome: "taken" }]);
    }
    h.world.moneyBack = [];
    for (const [i, intent] of ["pi_someone_else", null].entries()) {
      const raw = message(intent, `evt_n${String(i)}`);
      expect(await handleStripeMessage(h.ports, raw, await sign(raw))).toBe(200);
    }
    expect(h.world.moneyBack).toEqual([]);
  });

  it("notes that Stripe's own test message arrived, though it is about no payment", async () => {
    const h = hook();
    const raw = body({ payment: undefined });
    await handleStripeMessage(h.ports, raw, await sign(raw));
    expect(h.errors).toEqual([null]);
    const other = body({ id: "evt_9", type: "customer.created" });
    await handleStripeMessage(h.ports, other, await sign(other));
    expect(h.errors).toEqual([null]);
  });

  it("a failure answers 500 and the retry succeeds", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const h = hook();
    const retrieve = h.world;
    const real = h.ports.payments;
    h.ports.payments = { ...real, retrieve: () => Promise.reject(new Error("Stripe is down")) };
    const raw = body();
    expect(await handleStripeMessage(h.ports, raw, await sign(raw))).toBe(500);
    expect(h.errors).toHaveLength(1);
    h.ports.payments = real;
    expect(await handleStripeMessage(h.ports, raw, await sign(raw))).toBe(200);
    expect(retrieve.recorded.map((r) => r.status)).toEqual(["succeeded"]);
  });

  it("nothing from the message body is logged or kept", async () => {
    const logged: unknown[][] = [];
    for (const level of ["error", "warn", "log", "info"] as const) vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { logged.push(args); });
    const h = hook();
    h.ports.payments.retrieve = () => Promise.reject(new Error("failed for private@example.test"));
    const raw = body();
    await handleStripeMessage(h.ports, raw, await sign(raw));
    await handleStripeMessage(h.ports, raw, "bad");
    expect(logged.length).toBeGreaterThan(0);
    const text = [...logged.flat(), ...h.errors].map((x) => (x instanceof Error ? `${x.message} ${x.stack ?? ""}` : String(x))).join(" ");
    expect(text).not.toContain("private@example.test");
    expect(text).toContain("evt_1");
  });

  it("answers 503 while Stripe isn't set up", async () => {
    const h = hook();
    expect(await handleStripeMessage({ ...h.ports, settings: null }, body(), "x")).toBe(503);
  });
});
