import { describe, expect, it } from "vitest";
import { InvoiceError, recordPaymentSchema, refundSchema, refundWith } from "~/lib/invoices.server";

const REFUND = "7f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";
const ID = "2f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";

function world(o: { online?: boolean; connected?: boolean; send?: () => Promise<"sent" | "refused"> } = {}) {
  const calls: string[] = [];
  const online = o.online ?? true;
  return {
    calls,
    ports: {
      online: () => Promise.resolve(online),
      connected: () => o.connected ?? true,
      start: () => { calls.push("start"); return Promise.resolve({ refund: REFUND, online, amount_cents: 5000, intent: online ? "pi_1" : null }); },
      send: (r: { id: string; amountCents: number }, intent: string) => { calls.push(`send ${r.id} ${String(r.amountCents)} ${intent}`); return o.send?.() ?? Promise.resolve("sent" as const); },
      report: () => { calls.push("report"); },
    },
  };
}

describe("refunding a payment", () => {
  it("one paid online is written down, then sent to Stripe", async () => {
    const { calls, ports } = world();
    expect(await refundWith(ports)).toBe("sent");
    expect(calls).toEqual(["start", `send ${REFUND} 5000 pi_1`]);
  });

  it("a check or cash is only recorded, connected or not", async () => {
    const { calls, ports } = world({ online: false, connected: false });
    expect(await refundWith(ports)).toBe("recorded");
    expect(calls).toEqual(["start"]);
  });

  it("nothing is written when Stripe isn't connected", async () => {
    const { calls, ports } = world({ connected: false });
    await expect(refundWith(ports)).rejects.toThrow(InvoiceError);
    expect(calls).toEqual([]);
  });

  it("says when Stripe refused, and when it didn't answer it waits rather than fails", async () => {
    expect(await refundWith(world({ send: () => Promise.resolve("refused") }).ports)).toBe("refused");
    const { calls, ports } = world({ send: () => Promise.reject(new Error("timeout")) });
    expect(await refundWith(ports)).toBe("waiting");
    expect(calls.at(-1)).toBe("report");
  });
});

describe("the forms", () => {
  const record = { invoiceId: ID, method: "check", amount: "$1,250.00", receivedOn: "2027-03-05", reference: "2214", fileId: "" };
  it("reads the amount as typed, and an empty photo as none", () => {
    expect(recordPaymentSchema.parse(record)).toEqual({ invoiceId: ID, method: "check", amount: 125000, receivedOn: "2027-03-05", reference: "2214", fileId: undefined });
    expect(recordPaymentSchema.parse({ ...record, method: "cash", reference: "  " }).reference).toBeNull();
    expect(refundSchema.parse({ paymentId: ID, amount: "500", reason: "x" })).toEqual({ paymentId: ID, amount: 50000, reason: "x", reference: null });
  });
  it("says what is wrong", () => {
    const why = (over: Record<string, string>) => recordPaymentSchema.safeParse({ ...record, ...over }).error?.issues[0]?.message;
    for (const amount of ["", "0", "-5", "12.345", "lots"]) expect(why({ amount }), amount).toContain("Enter the amount received");
    expect(why({ receivedOn: "03/05/2027" })).toContain("Enter the day");
    expect(why({ method: "card" })).toContain("check, cash or other");
    expect(why({ fileId: "nope" })).toBeDefined();
  });
});
