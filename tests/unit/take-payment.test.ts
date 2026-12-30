import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { QuickJobToday } from "~/components/field/QuickJobToday";
import { TakePaymentView, type TakeViewProps } from "~/components/payments/TakePayment";
import { quickFace, readTotal, shapeQuickTake, takeAnswer, takePanel, takeScreen, todayWhen, type TakeScreen } from "~/lib/quick-jobs";
import { takeScreenWith } from "~/lib/quick-jobs.server";
import { FRESH_MS, POLL_MS, signalOf, WAIT_MS } from "~/lib/use-take-watch";
import { INVOICE, KEY, rawTake, rawTotal } from "./support/quick-job-fixture";
import { PAYMENT } from "./support/stripe-fixture";

const ZONE = "America/New_York";
const NOW = new Date("2027-03-04T19:50:00Z");
const CODE = { link: `https://app.example.test/pay/${KEY}`, size: 49, path: "M4 4h7v1h-7z" };
const OTHER = "7a1e2d3c-4b5a-4968-8778-695a4b3c2d1e";
const live = { live_payment: PAYMENT };
const paid = { state: "paid", balance_cents: 0, method: "card", paid_at: "2027-03-04T19:48:00+00:00", paid_on: "2027-03-04" };

function screen(total: Record<string, unknown> | null = {}, o: { online?: boolean; take?: Record<string, unknown> } = {}): TakeScreen {
  const take = shapeQuickTake(rawTake({ total: total === null ? null : rawTotal(total), ...o.take }));
  return takeScreen(take, { online: o.online ?? true, timeZone: ZONE, now: NOW, code: () => CODE });
}
const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replace(/\s+/g, " ").trim();
function render(element: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(createElement(RouterProvider, { router: createMemoryRouter([{ path: "/", element }]) }));
}
const none = () => undefined;
function view(s: TakeScreen, o: Partial<TakeViewProps> = {}): string {
  return render(
    createElement(TakePaymentView, {
      screen: s, signal: "current", step: { at: "main" }, shown: null, typed: "", phone: "(717) 555-0142", crew: true, back: "/field", running: true, saving: false, error: null,
      onTyped: none, onStep: none, onShow: none, onSet: none, onCheck: none, ...o,
    }),
  );
}

describe("every state has one screen", () => {
  it.each([
    [null, "total"], [{}, "code"], [live, "paying"], [{ ...live, declined: true }, "declined"], [{ state: "processing", ...live }, "paying"], [paid, "paid"],
  ] as const)("%j is %s", (total, face) => {
    expect(quickFace(shapeQuickTake(rawTake({ total: total === null ? null : rawTotal(total) })), { online: true })).toBe(face);
    expect(screen(total).face).toBe(face);
  });
  it("called off comes first, and without Stripe there is no code to show", () => {
    expect(screen({}, { take: { called_off: true } }).face).toBe("called_off");
    expect(screen({}, { online: false })).toMatchObject({ face: "cards_off", code: null });
  });
});

describe("what the phone is sent", () => {
  it("the payment's id stays on the server, and a paid job has no code", () => {
    expect(JSON.stringify(screen(live))).not.toContain(PAYMENT);
    expect(screen({}).code).toEqual(CODE);
    expect(screen(paid).code).toBeNull();
  });
  it("says when and how it was paid, with the day once that isn't today", () => {
    expect(screen(paid).paid).toBe("2:48 PM · card");
    expect(screen({ ...paid, paid_at: "2027-03-03T19:48:00+00:00" }).paid).toBe("Wed, Mar 3, 2:48 PM · card");
    expect(screen({ ...paid, method: "check", paid_at: null }).paid).toBe("Mar 4 · check");
  });
});

describe("reading it on the server", () => {
  const read = (answers: unknown[]) => () => Promise.resolve(answers.shift());
  const options = { online: true, timeZone: () => Promise.resolve(ZONE), code: () => CODE };
  it("asks Stripe only while a page is open, then reads again", async () => {
    const check = vi.fn(() => Promise.resolve(true));
    expect(await takeScreenWith({ read: read([rawTake()]), check }, options)).toMatchObject({ face: "code" });
    expect(check).not.toHaveBeenCalled();
    expect(await takeScreenWith({ read: read([rawTake({ total: rawTotal(live) }), rawTake({ total: rawTotal(paid) })]), check }, options)).toMatchObject({ face: "paid" });
    expect(check).toHaveBeenCalledWith(PAYMENT);
  });
  it("off the job, also between the two reads, is nothing at all", async () => {
    expect(await takeScreenWith({ read: read([null]), check: null }, options)).toBeNull();
    expect(await takeScreenWith({ read: read([rawTake({ total: rawTotal(live) }), null]), check: () => Promise.resolve(true) }, options)).toBeNull();
  });
});

describe("an old answer is never shown as current", () => {
  it("an answer older than 10 seconds is never shown as current", () => {
    expect(signalOf({ answeredAt: 0, failed: false }, FRESH_MS - 1)).toBe("current");
    expect(signalOf({ answeredAt: 0, failed: false }, FRESH_MS)).toBe("unknown");
    expect(signalOf({ answeredAt: 0, failed: true }, 1)).toBe("unknown");
  });
  it("the wait for the next answer never outlasts that", () => {
    expect(POLL_MS + WAIT_MS).toBeLessThanOrEqual(FRESH_MS);
  });
  it("an answer it can't read counts as none", () => {
    for (const body of [null, "<html>", {}, { kind: "screen" }, { kind: "screen", screen: {}, refused: null }]) expect(takeAnswer(body)).toBeNull();
    expect(takeAnswer({ kind: "gone" })).toEqual({ kind: "gone" });
    expect(takeAnswer(JSON.parse(JSON.stringify({ kind: "screen", screen: screen(), refused: null })))).toEqual({ kind: "screen", screen: screen(), refused: null });
  });
});

describe("which panel", () => {
  const main = { at: "main" } as const;
  it("a total asks to be checked before any code, also after someone else changed it", () => {
    expect(takePanel(screen(), "current", main, null)).toBe("confirm");
    expect(takePanel(screen(), "current", main, INVOICE)).toBe("code");
    expect(takePanel(screen({ invoice: OTHER }), "current", main, INVOICE)).toBe("confirm");
  });
  it("paid and called off win over whatever was open", () => {
    const change = { at: "change", invoice: INVOICE, cents: 18500 } as const;
    expect(takePanel(screen(paid), "current", change, INVOICE)).toBe("paid");
    expect(takePanel(screen({}, { take: { called_off: true } }), "current", change, INVOICE)).toBe("called_off");
    expect(takePanel(screen(paid), "unknown", main, INVOICE)).toBe("paid");
  });
  it("without an answer it can't tell, but a form being filled in stays", () => {
    for (const total of [{}, live, { ...live, declined: true }]) expect(takePanel(screen(total), "unknown", main, INVOICE)).toBe("unknown");
    expect(takePanel(screen(), "unknown", { at: "change", invoice: INVOICE, cents: 18500 }, INVOICE)).toBe("change");
  });
  it("the code can be shown again while they pay or after a decline", () => {
    expect(takePanel(screen(live), "current", main, INVOICE)).toBe("paying");
    expect(takePanel(screen(live), "current", { at: "code", face: "paying" }, INVOICE)).toBe("code");
    // A decline is news: it takes the code's place.
    expect(takePanel(screen({ ...live, declined: true }), "current", { at: "code", face: "paying" }, INVOICE)).toBe("declined");
  });
});

describe("the words", () => {
  it("type the total", () => {
    const page = view(screen(null), { typed: "$185" });
    expect(text(page)).toContain("Leaking kitchen sink Total for this job Everything included. The customer pays exactly this. Next");
    expect(page).toContain('value="$185"');
  });
  it("check it: who sees what, and no code yet", () => {
    const typed = view(screen(null), { step: { at: "check", cents: 18500 } });
    expect(text(typed)).toContain("Charge $185.00? Rosa Alvarez will see Leaking kitchen sink and $185.00 . You can change it until it’s paid. Yes, show the code Go back");
    expect(view(screen())).not.toContain("<path d=\"M4 4h7");
    expect(text(view(screen()))).toContain("Yes, show the code Change total");
  });
  it("the code, with the link and both ways out", () => {
    const page = view(screen(), { shown: INVOICE });
    expect(page).toContain('aria-label="Code the customer scans to pay $185.00"');
    expect(text(page)).toContain("$185.00 Have them point their phone’s camera here Waiting for them to scan Copy link to text it Change total Not by card?");
  });
  it("paying, declined, paid", () => {
    expect(text(view(screen(live)))).toContain("Rosa is paying now Wait for this screen to say Paid before you leave. Show the code again");
    expect(text(view(screen({ ...live, declined: true })))).toContain("Rosa’s card was declined They can try another card on their own phone. Nothing was charged. Show the code again Not by card?");
    expect(text(view(screen(paid)))).toContain("Paid $185.00 2:48 PM · card Job complete. The receipt is on Rosa’s phone. Back to Today");
    // A check leaves nothing on the customer's phone.
    expect(text(view(screen({ ...paid, method: "check", paid_at: null })))).not.toContain("receipt");
  });
  it("only a paid job says Paid as its answer", () => {
    for (const s of [screen(null), screen(), screen(live), screen({ ...live, declined: true })]) expect(view(s, { shown: INVOICE })).not.toMatch(/>Paid[ <]/);
  });
  it("no signal: can't tell, ask to see their phone, call the office", () => {
    const page = view(screen(live), { signal: "unknown" });
    expect(text(page)).toContain("Can’t check right now We can’t tell if this is paid. Check your signal, or ask to see Rosa’s phone: the page there says Paid if it went through. Try again Call the office");
    expect(page).toContain('href="tel:+17175550142"');
    expect(text(page)).not.toContain("is paying now");
  });
  it("coming back to the screen, the last answer isn't repeated until it is checked", () => {
    const page = text(view(screen(live), { signal: "checking" }));
    expect(page).toContain("Checking…");
    expect(page).not.toContain("is paying now");
  });
  it("not by card: crew call the office, the office records it on the job", () => {
    const crew = view(screen(), { step: { at: "not-card" }, shown: INVOICE });
    expect(text(crew)).toContain("Check or cash Call the office before you take it. They record it, and this job shows as paid. Call (717) 555-0142 Back to the code");
    const office = view(screen(), { step: { at: "not-card" }, shown: INVOICE, crew: false, back: "/office/jobs/x" });
    expect(text(office)).toContain("Record it on the job");
    expect(office).not.toContain("tel:");
  });
  it("change the total names the one that stops working", () => {
    const step = { at: "change", invoice: INVOICE, cents: 18500 } as const;
    expect(text(view(screen(), { step, typed: "220" }))).toContain("New total The code for $185.00 stops working. Rosa scans a new one. Change to $220.00 Keep $185.00");
    expect(text(view(screen(), { step, typed: "lots" }))).toContain("Change total Keep $185.00");
  });
  it("one line that is always there says where it stands, so a screen reader hears it change", () => {
    const said = (page: string) => [...page.matchAll(/role="status"[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(said(view(screen(), { shown: INVOICE }))).toEqual(["Waiting for them to scan"]);
    expect(said(view(screen(live)))).toEqual(["Rosa is paying now"]);
    expect(said(view(screen(live), { signal: "checking" }))).toEqual(["Checking…"]);
    expect(said(view(screen(live), { signal: "unknown" }))).toEqual(["Can’t check right now"]);
    expect(said(view(screen(paid)))).toEqual(["Paid $185.00"]);
    expect(said(view(screen()))).toEqual([""]);
  });
  it("called off and without Stripe", () => {
    expect(text(view(screen({}, { take: { called_off: true } })))).toContain("This job was called off Don’t take a payment for it. Back to Today");
    const off = view(screen({}, { online: false }));
    expect(text(off)).toContain("Cards can’t be taken right now");
    expect(off).toContain("tel:");
  });
  it("with no office phone set, nothing offers to call", () => {
    for (const page of [view(screen(live), { signal: "unknown", phone: null }), view(screen(), { step: { at: "not-card" }, phone: null }), view(screen({}, { online: false }), { phone: null })]) {
      expect(page).not.toContain("tel:");
      expect(text(page)).not.toMatch(/Call \(|Call the office$/);
    }
  });
  it("part paid by check asks for the rest, and the total can't change under it", () => {
    const page = view(screen({ balance_cents: 8500 }), { shown: INVOICE });
    expect(text(page)).toContain("$85.00");
    expect(text(page)).not.toContain("Change total");
  });
  it("a customer with no name is still spoken of properly", () => {
    const nobody = screen(live, { take: { customer_name: null } });
    expect(text(view(nobody))).toContain("The customer is paying now");
    expect(text(view(nobody, { signal: "unknown" }))).toContain("ask to see the customer’s phone");
  });
});

describe("typed totals", () => {
  it.each([["185", 18500], ["$1,185.5", 118550], ["0.50", 50], ["0.49", null], ["", null], ["1,000,000", null]])("%j", (typed, cents) => {
    expect(readTotal(typed)).toBe(cents);
  });
});

describe("the Today card", () => {
  const card = (over: Record<string, unknown> = {}) =>
    render(createElement(QuickJobToday, { job: { take: shapeQuickTake(rawTake(over)), when: "1:30 PM", workDetails: "Drips under the basin.", crewNotes: null }, opened: false }));
  it("when, what's wrong, where to go, who to call, and Take payment", () => {
    const page = card();
    expect(text(page)).toBe("Quick job 1:30 PM Leaking kitchen sink Drips under the basin. 122 S Pitt St Carlisle, PA 17013 · directions Rosa Alvarez (717) 555-0148 · call Take payment");
    expect(page).toContain("https://www.google.com/maps/dir/?api=1&amp;destination=122%20S%20Pitt%20St%2C%20Carlisle%2C%20PA%2017013");
    expect(page).toContain('href="tel:+17175550148"');
    expect(page).toContain('href="/field/jobs/3f1e2d3c-4b5a-4968-8778-695a4b3c2d1e/pay"');
  });
  it("a customer with no phone has no call link; called off has nothing to press", () => {
    expect(card({ customer_phone: null })).not.toContain("tel:");
    const off = text(card({ called_off: true }));
    expect(off).toContain("Called off");
    expect(off).toContain("Don’t go.");
    expect(off).not.toContain("Take payment");
  });
  it("a finished one says so, and shows no way to charge again", () => {
    const page = text(card({ total: rawTotal(paid) }));
    expect(page).toContain("Paid");
    expect(page).not.toContain("Take payment");
  });
  it("shows the day unless it is today", () => {
    expect(todayWhen("2027-03-04T18:30:00Z", ZONE, NOW)).toBe("1:30 PM");
    expect(todayWhen("2027-03-05T18:30:00Z", ZONE, NOW)).toBe("Fri, Mar 5, 1:30 PM");
  });
});
