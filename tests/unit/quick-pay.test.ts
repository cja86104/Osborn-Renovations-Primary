import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuickPay, type QuickPayProps } from "~/components/payments/QuickPay";
import { shapeQuickPay } from "~/lib/quick-jobs";
import { changeTotalWith, checkQuickPaymentWith, closeThenCallOffWith, PAY_HEADERS, quickPayPageWith, type SetTotalAnswer } from "~/lib/quick-jobs.server";
import type { Brand } from "~/lib/theme/wordmark";
import { KEY, rawQuickPay } from "./support/quick-job-fixture";
import { PAYMENT, session, stripeWorld } from "./support/stripe-fixture";

const NOW = new Date("2027-03-04T15:00:10.000Z");
afterEach(() => {
  vi.restoreAllMocks();
});

describe("reading the page", () => {
  it("starts nothing, and asks Stripe nothing while no page is open", async () => {
    const calls: string[] = [];
    const page = await quickPayPageWith({ view: (k) => { calls.push(`view ${k === KEY ? "key" : "?"}`); return Promise.resolve(rawQuickPay()); }, check: () => { calls.push("check"); return Promise.resolve(true); } }, KEY);
    expect(page).toMatchObject({ state: "open", opened: false });
    expect(calls).toEqual(["view key"]);
  });

  it("while a page is open it asks Stripe, then reads again; the payment's id stays on the server", async () => {
    const answers = [rawQuickPay({ live_payment: PAYMENT }), rawQuickPay({ state: "paid", balance_cents: 0, method: "card" })];
    const page = await quickPayPageWith({ view: () => Promise.resolve(answers.shift()), check: (id) => Promise.resolve(id === PAYMENT) }, KEY);
    expect(page).toMatchObject({ state: "paid", opened: false });
    expect(JSON.stringify(page)).not.toContain(PAYMENT);
  });

  it("a malformed key never reaches the database, and an unknown one is the same as nothing", async () => {
    const view = vi.fn(() => Promise.resolve(null));
    for (const key of ["", "abc", `${KEY}0`, KEY.toUpperCase(), "../office"]) expect(await quickPayPageWith({ view, check: null }, key)).toBeNull();
    expect(view).not.toHaveBeenCalled();
    expect(await quickPayPageWith({ view, check: null }, KEY)).toBeNull();
  });

  it("is listed by nobody, kept by nobody, and tells other sites nothing", () => {
    expect(PAY_HEADERS).toMatchObject({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "same-origin" });
  });
});

describe("asking Stripe while someone waits", () => {
  const turn = (claim: boolean) => {
    const noted: boolean[] = [];
    return { noted, ledger: { claim: () => Promise.resolve(claim), note: (_id: string, declined: boolean) => { noted.push(declined); return Promise.resolve(); } } };
  };
  const quick = { ...stripeWorld().world.row, id: PAYMENT } as never;

  it("records a paid page at once, without waiting for Stripe's message", async () => {
    const { world, ports } = stripeWorld({ row: quick, now: session("complete", true, { status: "succeeded" }) });
    const { ledger } = turn(true);
    expect(await checkQuickPaymentWith(ledger, ports, PAYMENT, NOW)).toBe(true);
    expect(world.recorded.map((r) => r.status)).toEqual(["succeeded"]);
  });

  it("notes a declined card only while the page is open, and forgets it when there is none", async () => {
    const { noted, ledger } = turn(true);
    const declined = stripeWorld({ row: quick, now: session("open", false, { status: "requires_payment_method", error: "card_declined" }) });
    await checkQuickPaymentWith(ledger, declined.ports, PAYMENT, NOW);
    await checkQuickPaymentWith(ledger, stripeWorld({ row: quick, now: session("open", false) }).ports, PAYMENT, NOW);
    expect(noted).toEqual([true, false]);
    // The page is still open, so the payment isn't over.
    expect(declined.world.recorded).toEqual([]);
  });

  it("out of turn it asks nothing", async () => {
    const { world, ports } = stripeWorld({ row: quick });
    expect(await checkQuickPaymentWith(turn(false).ledger, ports, PAYMENT, NOW)).toBe(false);
    expect(world.calls).toEqual([]);
  });

  it("when Stripe doesn't answer, the ledger's answer stands, and the log holds no words of Stripe's", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { ports } = stripeWorld({ row: quick });
    ports.retrieve = () => Promise.reject(new Error(`secret words ${KEY}`));
    expect(await checkQuickPaymentWith(turn(true).ledger, ports, PAYMENT, NOW)).toBe(false);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/secret words|a1a1/);
  });
});

describe("changing the total or calling the job off", () => {
  const ledger = (answers: SetTotalAnswer[], live: string | null = PAYMENT) => {
    const calls: string[] = [];
    return {
      calls,
      set: () => { calls.push("set"); return Promise.resolve(answers.shift() ?? { ok: true as const }); },
      live: () => { calls.push("live"); return Promise.resolve(live); },
    };
  };

  it("closes the page first, then changes the total", async () => {
    const { world, ports } = stripeWorld();
    const l = ledger([{ ok: false, reason: "paying" }, { ok: true }]);
    expect(await changeTotalWith(l, ports)).toEqual({ ok: true });
    expect(l.calls).toEqual(["set", "live", "set"]);
    expect(world.calls).toEqual(["expire cs_1"]);
  });

  it("a page just paid refuses it", async () => {
    const { world, ports } = stripeWorld({ expireFails: true, now: session("complete", true, { status: "succeeded" }) });
    const l = ledger([{ ok: false, reason: "paying" }]);
    expect(await changeTotalWith(l, ports)).toEqual({ ok: false, reason: "paid" });
    expect(l.calls).toEqual(["set", "live"]);
    expect(world.recorded.map((r) => r.status)).toEqual(["succeeded"]);
  });

  it("a page Stripe can't close leaves the total alone", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const l = ledger([{ ok: false, reason: "paying" }]);
    expect(await changeTotalWith(l, stripeWorld({ expireFails: true }).ports)).toEqual({ ok: false, reason: "paying" });
    expect(await changeTotalWith(ledger([{ ok: false, reason: "paying" }]), null)).toEqual({ ok: false, reason: "paying" });
    expect(l.calls).toEqual(["set", "live"]);
  });

  it("nothing open: no call to Stripe, and every other answer is passed on", async () => {
    const { world, ports } = stripeWorld();
    for (const reason of ["changed", "paid", "called_off"] as const) expect(await changeTotalWith(ledger([{ ok: false, reason }]), ports)).toEqual({ ok: false, reason });
    expect(world.calls).toEqual([]);
  });

  it("calling off closes the page first, and is refused when it was just paid", async () => {
    const open = stripeWorld();
    const callOff = vi.fn(() => Promise.resolve());
    expect(await closeThenCallOffWith({ live: () => Promise.resolve(PAYMENT), callOff }, open.ports)).toBe("done");
    expect(callOff).toHaveBeenCalledOnce();
    const paid = stripeWorld({ expireFails: true, now: session("complete", true, { status: "succeeded" }) });
    expect(await closeThenCallOffWith({ live: () => Promise.resolve(PAYMENT), callOff }, paid.ports)).toBe("paid");
    expect(callOff).toHaveBeenCalledOnce();
    expect(await closeThenCallOffWith({ live: () => Promise.resolve(null), callOff }, null)).toBe("done");
  });
});

describe("what the customer sees", () => {
  const brand: Brand = { name: "Osborn Renovations", timeZone: "America/New_York", phone: "(717) 555-0142", email: null, logoLight: null, logoDark: null, icon: null, signInImage: null };
  function page(over: Record<string, unknown> | null, o: Partial<QuickPayProps> = {}): string {
    let view: QuickPayProps["view"] = null;
    if (over !== null) {
      const { livePayment, ...rest } = shapeQuickPay(rawQuickPay(over));
      view = { ...rest, opened: livePayment !== null };
    }
    const element = createElement(QuickPay, { view, brand, legalName: "Osborn Renovations LLC", paidText: "Mar 4, 2027, 2:48 PM", back: false, online: true, error: null, ...o });
    return renderToStaticMarkup(createElement(RouterProvider, { router: createMemoryRouter([{ path: "/", element }]) }));
  }
  const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

  it("what for, how much, one button that works before the page's code runs, and who to call", () => {
    const markup = page({});
    expect(text(markup)).toContain("Leaking kitchen sink Thursday, March 4, 2027 Total $185.00 Pay by card");
    expect(text(markup)).toContain("with a card, Apple Pay or Google Pay. No account needed.");
    expect(markup).toContain('href="tel:7175550142"');
    expect(markup).toMatch(/<form[^>]*method="post"/);
    expect(markup).not.toContain('disabled=""');
  });

  it("a part already paid by check asks for the rest", () => {
    expect(text(page({ balance_cents: 8500 }))).toContain("Still to pay $85.00");
  });

  it("no way to pay while confirming, once paid, replaced, unknown or without Stripe", () => {
    const confirming = page({ live_payment: PAYMENT }, { back: true });
    expect(text(confirming)).toContain("Confirming your payment. This page updates by itself.");
    const paid = page({ state: "paid", balance_cents: 0, method: "card" });
    expect(text(paid)).toContain("Paid Mar 4, 2027, 2:48 PM By Card Receipt 1012 To Osborn Renovations LLC");
    expect(text(paid)).toContain("Print or save");
    const replaced = page({ state: "replaced" });
    expect(text(replaced)).toContain("Scan the new code on the phone in front of you, or ask for the new link.");
    expect(text(replaced)).not.toContain("$");
    const unknown = page(null);
    expect(text(unknown)).toContain("Nothing to pay here");
    const offline = page({}, { online: false });
    expect(text(offline)).toContain("Cards can’t be taken here right now.");
    for (const markup of [confirming, paid, replaced, unknown, offline]) expect(markup).not.toContain("<form");
  });

  it("declined says nothing was charged and offers another try", () => {
    const markup = page({ live_payment: PAYMENT, declined: true });
    expect(text(markup)).toContain("Your card was declined, and nothing was charged. Try again, or use another card.");
    expect(markup).toContain("<form");
  });

  it("the receipt shows money given back, and a check as a check", () => {
    expect(text(page({ state: "paid", balance_cents: 0, method: "check", refunded_cents: 5000 }))).toContain("By Check Refunded $50.00");
  });

  it("with no phone set, nothing is left hanging", () => {
    expect(text(page(null, { brand: { ...brand, phone: null } }))).toContain("Check the link.");
    expect(page({}, { brand: { ...brand, phone: null } })).not.toContain("tel:");
  });
});
