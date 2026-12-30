import { describe, expect, it } from "vitest";
import { longDay, payFace, quickFace, shapeQuickPay, shapeQuickTake } from "~/lib/quick-jobs";
import { rawQuickPay, rawTake, rawTotal } from "./support/quick-job-fixture";

describe("what Postgres answers", () => {
  it("is read as it is", () => {
    expect(shapeQuickPay(rawQuickPay())).toMatchObject({ state: "open", name: "Leaking kitchen sink", amountCents: 18500, balanceCents: 18500, number: 1012, livePayment: null, declined: false });
    expect(shapeQuickTake(rawTake())).toMatchObject({ customerName: "Rosa Alvarez", calledOff: false, address: { line1: "122 S Pitt St", postalCode: "17013" }, total: { amountCents: 18500, state: "open" } });
    expect(shapeQuickTake(rawTake({ total: null })).total).toBeNull();
    // Today's list leaves the link out.
    const noKey = rawTotal();
    delete noKey.key;
    expect(shapeQuickTake(rawTake({ total: noKey })).total?.key).toBeNull();
  });

  it("anything more than was agreed is refused, so a fee or a name can't slip onto a screen", () => {
    for (const extra of ["fee_cents", "customer_name", "email", "stripe_session_url"]) expect(() => shapeQuickPay(rawQuickPay({ [extra]: "x" })), extra).toThrow();
    expect(() => shapeQuickTake(rawTake({ email: "rosa@example.test" }))).toThrow();
    expect(() => shapeQuickTake(rawTake({ total: rawTotal({ fee_cents: 567 }) }))).toThrow();
    expect(() => shapeQuickPay(rawQuickPay({ state: "something_new" }))).toThrow();
  });
});

describe("the customer's page", () => {
  const face = (over: Record<string, unknown>, o: { back?: boolean; online?: boolean } = {}) => {
    const { livePayment, ...view } = shapeQuickPay(rawQuickPay(over));
    return payFace({ ...view, opened: livePayment !== null }, { back: o.back ?? false, online: o.online ?? true });
  };
  const live = { live_payment: rawTotal().invoice };

  it("says Paid only when the ledger does, whatever the address says", () => {
    expect(face({}, { back: true })).toBe("pay");
    expect(face(live, { back: true })).toBe("confirming");
    expect(face({ state: "processing" })).toBe("confirming");
    expect(face({ state: "paid" })).toBe("paid");
  });
  it("a card declined can be tried again, also on the way back", () => {
    expect(face({ ...live, declined: true })).toBe("declined");
    expect(face({ ...live, declined: true }, { back: true })).toBe("declined");
  });
  it("without Stripe there is nothing to press, and a replaced total can't be paid", () => {
    expect(face({}, { online: false })).toBe("offline");
    expect(face({ state: "replaced" })).toBe("replaced");
  });
  it("writes the day out", () => {
    expect(longDay("2027-03-04")).toBe("Thursday, March 4, 2027");
  });
});

describe("the screen of whoever is going", () => {
  const face = (over: Record<string, unknown> | null, o: { online?: boolean; calledOff?: boolean } = {}) =>
    quickFace(shapeQuickTake(rawTake({ called_off: o.calledOff ?? false, total: over === null ? null : rawTotal(over) })), { online: o.online ?? true });
  it.each([
    [null, "total"],
    [{}, "code"],
    [{ live_payment: rawTotal().invoice }, "paying"],
    [{ live_payment: rawTotal().invoice, declined: true }, "declined"],
    [{ state: "processing", live_payment: rawTotal().invoice }, "paying"],
    [{ state: "paid", balance_cents: 0 }, "paid"],
  ] as const)("%j is %s", (over, expected) => {
    expect(face(over)).toBe(expected);
  });
  it("without Stripe it says so once there is a total; called off comes before everything", () => {
    expect(face({}, { online: false })).toBe("cards_off");
    expect(face(null, { online: false })).toBe("total");
    expect(face({ state: "paid" }, { online: false })).toBe("paid");
    expect(face(null, { calledOff: true })).toBe("called_off");
  });
});
