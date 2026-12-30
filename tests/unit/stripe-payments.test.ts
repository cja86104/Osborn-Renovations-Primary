import { describe, expect, it } from "vitest";
import { checkoutParams, closeCheckout, disputeState, refundState, sendRefund, startOnlinePaymentWith, StripeAmountError, stripeState, syncPayment, type StartAnswer } from "~/lib/stripe/payments.server";
import { ATTACHED, PAYMENT, session, stripeDispute, stripeRefund, stripeWorld } from "./support/stripe-fixture";

const NOW = new Date("2027-03-04T15:00:10.000Z");
const ORIGIN = "https://app.example.test";

describe("what a Checkout page says about a payment", () => {
  it.each([
    ["open", session("open", false), "started", false],
    ["ran out", session("expired", false), "expired", false],
    ["paid by card", session("complete", true, { status: "succeeded", fee: 500 }), "succeeded", false],
    ["a transfer clearing", session("complete", false, { status: "processing" }), "processing", false],
    ["bank details typed by hand", session("complete", false, { status: "requires_action", next: "verify_with_microdeposits", charge: null }), "processing", true],
    ["a transfer that failed", session("complete", false, { status: "requires_payment_method" }), "failed", false],
    ["never confirmed in time", session("complete", false, { status: "canceled" }), "failed", false],
    ["a transfer that cleared", session("complete", true, { status: "succeeded" }), "succeeded", false],
  ])("%s", (_name, s, status, check) => {
    expect(stripeState(s)).toMatchObject({ status, bankCheckNeeded: check });
  });

  it("reads the ids and the fee when Stripe has them", () => {
    expect(stripeState(session("complete", true, { status: "succeeded", fee: 500 }))).toEqual({ status: "succeeded", bankCheckNeeded: false, intentId: "pi_1", chargeId: "ch_1", feeCents: 500 });
    expect(stripeState(session("open", false))).toEqual({ status: "started", bankCheckNeeded: false, intentId: null, chargeId: null, feeCents: null });
  });

  it("throws on a state it doesn't know rather than guess", () => {
    expect(() => stripeState(session("complete", false, { status: "something_new" }))).toThrow();
    expect(() => stripeState(session("complete", false))).toThrow();
  });
});

describe("the page Stripe is asked for", () => {
  it("takes the amount from the ledger, one way to pay, and holds the payment's id and nothing else", () => {
    const p = checkoutParams(ATTACHED, ORIGIN);
    expect(p.metadata).toEqual({ payment_id: PAYMENT });
    expect(p.payment_intent_data).toEqual({ metadata: { payment_id: PAYMENT } });
    expect(p.line_items).toEqual([{ quantity: 1, price_data: { currency: "usd", unit_amount: 682667, product_data: { name: "Invoice 1004: Cabinets installed", description: "Kitchen remodel" } } }]);
    expect(p.allowed_payment_method_types).toEqual(["us_bank_account"]);
    expect(checkoutParams({ ...ATTACHED, method: "card" }, ORIGIN).allowed_payment_method_types).toEqual(["card"]);
    expect(p.success_url).toBe(`${ORIGIN}/portal/invoices/${ATTACHED.invoiceId}?back=1`);
    expect(p.cancel_url).toBe(`${ORIGIN}/portal/invoices/${ATTACHED.invoiceId}`);
    expect(p.expires_at).toBe(Date.parse(ATTACHED.createdAt) / 1000 + 3600);
    expect(p.adaptive_pricing).toEqual({ enabled: false });
    expect(p.customer_email).toBe("dana@example.test");
  });

  it("for a quick job: back to its own page, and never the customer's email, which anyone with the link would see", () => {
    const key = "a1".repeat(32);
    const p = checkoutParams({ ...ATTACHED, method: "card", invoiceName: "Leaking kitchen sink", jobName: "Leaking kitchen sink", payKey: key }, ORIGIN);
    expect(p.success_url).toBe(`${ORIGIN}/pay/${key}?back=1`);
    expect(p.cancel_url).toBe(`${ORIGIN}/pay/${key}?left=1`);
    expect(p).not.toHaveProperty("customer_email");
    expect(p.line_items).toEqual([{ quantity: 1, price_data: { currency: "usd", unit_amount: 682667, product_data: { name: "Leaking kitchen sink" } } }]);
    expect(p.metadata).toEqual({ payment_id: PAYMENT });
  });
});

describe("Pay", () => {
  const fresh = { ...ATTACHED, sessionId: null };
  const start = (answers: StartAnswer[]) => () => {
    const next = answers.length > 1 ? answers.shift() : answers[0];
    if (next === undefined) throw new Error("no answer");
    return Promise.resolve(next);
  };
  const go = (url: string | null = null): StartAnswer => ({ ok: true, payment: PAYMENT, sessionUrl: url });

  it("the same payment always asks Stripe with the same key and the same words", async () => {
    const { world, ports } = stripeWorld({ row: fresh });
    for (let i = 0; i < 2; i += 1) {
      if (world.row !== null) world.row.sessionId = null;
      expect(await startOnlinePaymentWith(ports, start([go()]), ORIGIN, NOW)).toEqual({ url: "https://checkout.example.test/cs_1" });
    }
    expect(world.created[0]).toEqual(world.created[1]);
    expect(world.created[0]?.key).toBe(PAYMENT);
  });

  it("gives the open page back without asking Stripe", async () => {
    const { world, ports } = stripeWorld();
    expect(await startOnlinePaymentWith(ports, start([go("https://checkout.example.test/open")]), ORIGIN, NOW)).toEqual({ url: "https://checkout.example.test/open" });
    expect(world.created).toHaveLength(0);
  });

  it("closes the other page first, then opens the new one", async () => {
    const { world, ports } = stripeWorld();
    expect(await startOnlinePaymentWith(ports, start([{ ok: false, close: PAYMENT }, go("https://checkout.example.test/new")]), ORIGIN, NOW)).toEqual({ url: "https://checkout.example.test/new" });
    expect(world.calls).toContain("expire cs_1");
  });

  it("when the other page was just paid, says so instead of taking a second payment", async () => {
    const { world, ports } = stripeWorld({ expireFails: true, now: session("complete", true, { status: "succeeded" }) });
    const answer = await startOnlinePaymentWith(ports, start([{ ok: false, close: PAYMENT }]), ORIGIN, NOW);
    expect(answer).toEqual({ refused: "This invoice is already paid." });
    expect(world.created).toHaveLength(0);
  });

  it("puts every refusal in words", async () => {
    const { ports } = stripeWorld();
    for (const reason of ["not_billable", "paid", "processing", "cards_off", "card_limit", "not_online", "too_many"] as const) {
      const answer = await startOnlinePaymentWith(ports, start([{ ok: false, reason }]), ORIGIN, NOW);
      expect("refused" in answer && answer.refused.length > 10, reason).toBe(true);
    }
  });

  it("a page Stripe refuses to open leaves nothing half started", async () => {
    const { world, ports } = stripeWorld({ row: fresh });
    ports.create = () => Promise.reject(Object.assign(new Error("bad request"), { type: "StripeInvalidRequestError" }));
    await expect(startOnlinePaymentWith(ports, start([go()]), ORIGIN, NOW)).rejects.toThrow();
    expect(world.recorded.map((r) => r.status)).toEqual(["expired"]);
  });

  it("no answer from Stripe keeps the payment, since the page may exist: the next tap asks with the same key", async () => {
    const { world, ports } = stripeWorld({ row: fresh });
    ports.create = () => Promise.reject(Object.assign(new Error("timeout"), { type: "StripeConnectionError" }));
    await expect(startOnlinePaymentWith(ports, start([go()]), ORIGIN, NOW)).rejects.toThrow();
    expect(world.recorded).toEqual([]);
  });

  it("a page that can't be kept is closed again: nobody has its address", async () => {
    const { world, ports } = stripeWorld({ row: fresh });
    ports.attach = () => Promise.reject(new Error("already has its page"));
    await expect(startOnlinePaymentWith(ports, start([go()]), ORIGIN, NOW)).rejects.toThrow("already has its page");
    expect(world.calls).toContain("expire cs_1");
  });
});

describe("closing a page", () => {
  it("closes an open one", async () => {
    const { world, ports } = stripeWorld();
    expect(await closeCheckout(ports, PAYMENT)).toBe("closed");
    expect(world.row?.status).toBe("expired");
  });

  it("closing a page that was just paid records the payment instead", async () => {
    const paid = stripeWorld({ expireFails: true, now: session("complete", true, { status: "succeeded", fee: 500 }) });
    expect(await closeCheckout(paid.ports, PAYMENT)).toBe("paid");
    expect(paid.world.recorded).toMatchObject([{ status: "succeeded", feeCents: 500 }]);
    const clearing = stripeWorld({ expireFails: true, now: session("complete", false, { status: "processing" }) });
    expect(await closeCheckout(clearing.ports, PAYMENT)).toBe("processing");
  });

  it("never calls a page closed when Stripe still has it open", async () => {
    const { ports } = stripeWorld({ expireFails: true });
    await expect(closeCheckout(ports, PAYMENT)).rejects.toThrow("not open");
  });

  it("a payment that never got its page is simply over", async () => {
    const { world, ports } = stripeWorld({ row: { ...ATTACHED, sessionId: null } });
    expect(await closeCheckout(ports, PAYMENT)).toBe("closed");
    expect(world.calls).toEqual([]);
    expect(world.row?.status).toBe("expired");
  });
});

describe("asking Stripe where a payment stands", () => {
  it("records what Stripe says now, so an old message after a new one changes nothing", async () => {
    const { world, ports } = stripeWorld({ now: session("complete", true, { status: "succeeded" }) });
    await syncPayment(ports, PAYMENT, NOW);
    await syncPayment(ports, PAYMENT, NOW);
    expect(world.recorded.map((r) => r.status)).toEqual(["succeeded"]);
  });

  it("ignores a payment it doesn't have, and a check", async () => {
    const none = stripeWorld({ row: null });
    await syncPayment(none.ports, PAYMENT, NOW);
    const check = stripeWorld({ row: { ...ATTACHED, method: "check", status: "succeeded", sessionId: null } });
    await syncPayment(check.ports, PAYMENT, NOW);
    expect([...none.world.calls, ...check.world.calls]).toEqual([]);
  });

  it("a payment that never got its page is over after its hour, not before", async () => {
    const { world, ports } = stripeWorld({ row: { ...ATTACHED, sessionId: null } });
    await syncPayment(ports, PAYMENT, NOW);
    expect(world.row?.status).toBe("started");
    await syncPayment(ports, PAYMENT, new Date("2027-03-04T16:00:01.000Z"));
    expect(world.row?.status).toBe("expired");
  });

  it("records no money when Stripe's amount or currency isn't the ledger's", async () => {
    for (const wrong of [{ amount_total: ATTACHED.amountCents - 1 }, { amount_total: null }, { currency: "eur" }]) {
      for (const [paid, intent] of [[true, "succeeded"], [false, "processing"]] as const) {
        const { world, ports } = stripeWorld({ now: { ...session("complete", paid, { status: intent }), ...wrong } });
        await expect(syncPayment(ports, PAYMENT, NOW)).rejects.toThrow(StripeAmountError);
        expect(world.recorded).toEqual([]);
        // Nor is a page like that ever called closed, which would open the way to a second payment.
        await expect(closeCheckout(stripeWorld({ now: world.now, expireFails: true }).ports, PAYMENT)).rejects.toThrow(StripeAmountError);
      }
    }
  });
});

describe("money going back", () => {
  const OWN = "7f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";
  const paid = () => stripeWorld({ now: session("complete", true, { status: "succeeded", fee: 500 }) });

  it("reads every state a refund can be in, and throws on one it doesn't know", () => {
    const states = { pending: "pending", requires_action: "pending", succeeded: "succeeded", failed: "failed", canceled: "failed" };
    for (const [theirs, ours] of Object.entries(states)) expect(refundState(stripeRefund("re_1", theirs, { own: OWN }))).toEqual({ id: "re_1", amountCents: 5000, status: ours, refund: OWN });
    expect(refundState(stripeRefund("re_1", "succeeded", { own: "order 7" })).refund).toBeNull();
    expect(() => refundState(stripeRefund("re_1", "new"))).toThrow();
    expect(() => refundState(stripeRefund("re_1", "succeeded", { currency: "eur" }))).toThrow(StripeAmountError);
  });

  it("an inquiry moves no money; a dispute takes it, lost or not; a won one puts it back", () => {
    for (const status of ["warning_needs_response", "warning_under_review", "warning_closed"]) expect(disputeState(stripeDispute("du_1", status))).toBeNull();
    for (const status of ["needs_response", "under_review", "lost", "appeal_needs_response", "appeal_under_review"]) expect(disputeState(stripeDispute("du_1", status))?.outcome).toBe("taken");
    expect(disputeState(stripeDispute("du_1", "won"))?.outcome).toBe("won");
    expect(disputeState(stripeDispute("du_1", "prevented"))).toBeNull();
    expect(disputeState(stripeDispute("du_1", "prevented", { moved: [-5000] }))?.outcome).toBe("taken");
    expect(() => disputeState(stripeDispute("du_1", "new"))).toThrow();
    expect(() => disputeState(stripeDispute("du_1", "lost", { currency: "eur" }))).toThrow(StripeAmountError);
  });

  it("a refund is sent with its own id as the key, and only ids in Stripe's notes", async () => {
    const { world, ports } = paid();
    expect(await sendRefund(ports, PAYMENT, "pi_1", { id: OWN, amountCents: 5000 })).toBe("sent");
    expect(world.sentRefunds).toEqual([{ key: OWN, params: { payment_intent: "pi_1", amount: 5000, metadata: { payment_id: PAYMENT, refund_id: OWN } } }]);
    expect(world.moneyBack).toEqual([{ id: `re_${OWN}`, amountCents: 5000, status: "pending", refund: OWN }]);
  });

  it("one Stripe refuses is recorded as failed; without an answer it stays on its way", async () => {
    const { world, ports } = paid();
    const refused = Object.assign(new Error("no"), { type: "StripeInvalidRequestError" });
    expect(await sendRefund({ ...ports, createRefund: () => Promise.reject(refused) }, PAYMENT, "pi_1", { id: OWN, amountCents: 5000 })).toBe("refused");
    expect(world.moneyBack).toEqual([{ id: null, amountCents: 5000, status: "failed", refund: OWN }]);
    world.moneyBack = [];
    await expect(sendRefund({ ...ports, createRefund: () => Promise.reject(new Error("timeout")) }, PAYMENT, "pi_1", { id: OWN, amountCents: 5000 })).rejects.toThrow("timeout");
    const busy = Object.assign(new Error("in use"), { type: "StripeInvalidRequestError", statusCode: 409 });
    await expect(sendRefund({ ...ports, createRefund: () => Promise.reject(busy) }, PAYMENT, "pi_1", { id: OWN, amountCents: 5000 })).rejects.toThrow("in use");
    expect(world.moneyBack).toEqual([]);
  });

  it("asking about a payment sends a refund Stripe never got, and never one it already has", async () => {
    const { world, ports } = paid();
    world.unsent = [{ id: OWN, amountCents: 5000 }];
    await syncPayment(ports, PAYMENT, NOW);
    expect(world.sentRefunds.map((r) => r.key)).toEqual([OWN]);
    // It got there, but the answer was lost: found in Stripe's list, not made again.
    const lost = paid();
    lost.world.unsent = [{ id: OWN, amountCents: 5000 }];
    lost.world.refunds = [stripeRefund("re_1", "succeeded", { own: OWN })];
    await syncPayment(lost.ports, PAYMENT, NOW);
    expect(lost.world.sentRefunds).toEqual([]);
    expect(lost.world.moneyBack).toEqual([{ id: "re_1", amountCents: 5000, status: "succeeded", refund: OWN }]);
  });

  it("looks for refunds and disputes only once the money has arrived", async () => {
    const { world, ports } = stripeWorld({ now: session("complete", false, { status: "processing" }) });
    world.disputes = [stripeDispute("du_1", "lost")];
    await syncPayment(ports, PAYMENT, NOW);
    expect(world.moneyBack).toEqual([]);
  });
});
