/**
 * Online payments against Osborn Testing (0050, app/lib/stripe/payments.server.ts), with Stripe itself stood in for:
 * the module's own reads and calls start a homeowner's payment, keep its page, close it and record what Stripe says.
 */
import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PdfBrand } from "~/lib/proposal-pdf.server";
import { sendInvoiceFrom } from "~/lib/invoices.server";
import { closeCheckout, paymentOfIntent, sendRefund, startOnlinePaymentWith, stripePorts, syncPayment, type StartAnswer, type StripePorts } from "~/lib/stripe/payments.server";
import { adminClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { countersignFixture, createContractTemplateFixture, disposeContractTemplate, homeownerSignsFixture, sendContractFixture, wonJobFixture } from "./support/contracts";
import { createAuthOnlyUser, createIdentity, disposeIdentities, signInAs, type TestIdentity } from "./support/identities";
import { createKitchenTemplateFixture, disposeLeads, disposeTemplates } from "./support/leads";

const RUN = randomUUID().slice(0, 8);
const brand: PdfBrand = { companyName: "Payment Test Co", logo: null, primary: "#0F2340", secondary: "#C8A878", phone: null, email: null, addressLines: [], timezone: "America/New_York" };
let owner: TestIdentity;
let office: TestIdentity;
let homeowner: TestIdentity;
let invoice = "";

/** Stripe's pages in memory: opened, closed, or paid. */
const pages = new Map<string, { params: Stripe.Checkout.SessionCreateParams; status: string; paid: boolean }>();
const answer = (id: string): Stripe.Checkout.Session => {
  const page = pages.get(id);
  if (page === undefined) throw new Error("no such page");
  return {
    id, status: page.status, payment_status: page.paid ? "paid" : "unpaid", url: `https://checkout.example.test/${id}`, expires_at: page.params.expires_at,
    amount_total: page.params.line_items?.[0]?.price_data?.unit_amount, currency: page.params.line_items?.[0]?.price_data?.currency,
    payment_intent: page.paid ? { id: `pi_${id}`, status: "succeeded", next_action: null, latest_charge: { id: `ch_${id}`, balance_transaction: { fee: 500 } } } : null,
  } as unknown as Stripe.Checkout.Session;
};
const refunds: { id: string; status: string; currency: string; amount: number; payment_intent: string; metadata: Record<string, string> }[] = [];
const disputes: { id: string; status: string; currency: string; amount: number; balance_transactions: [] }[] = [];
const client = {
  refunds: {
    list: (o: { payment_intent: string }) => Promise.resolve({ data: refunds.filter((r) => r.payment_intent === o.payment_intent) }),
    create: (params: Stripe.RefundCreateParams, o: { idempotencyKey: string }) => {
      const id = `re_${o.idempotencyKey}`;
      let made = refunds.find((r) => r.id === id);
      if (made === undefined) {
        made = { id, status: "pending", currency: "usd", amount: params.amount ?? 0, payment_intent: params.payment_intent ?? "", metadata: params.metadata as Record<string, string> };
        refunds.push(made);
      }
      return Promise.resolve(made);
    },
  },
  disputes: { list: () => Promise.resolve({ data: disputes }) },
  checkout: {
    sessions: {
      create: (params: Stripe.Checkout.SessionCreateParams, o: { idempotencyKey: string }) => {
        const id = `cs_test_${o.idempotencyKey}`;
        if (!pages.has(id)) pages.set(id, { params, status: "open", paid: false });
        return Promise.resolve(answer(id));
      },
      retrieve: (id: string) => Promise.resolve(answer(id)),
      expire: (id: string) => {
        const page = pages.get(id);
        if (page?.status !== "open") return Promise.reject(new Error("not open"));
        page.status = "expired";
        return Promise.resolve(answer(id));
      },
    },
  },
} as unknown as Stripe;
let ports: StripePorts;

beforeAll(async () => {
  await ensureCompanySettings();
  ports = stripePorts(adminClient(), client);
  owner = await createIdentity({ role: "owner" });
  office = await createIdentity({ role: "office" });
  homeowner = await createAuthOnlyUser();
  const templateId = await createKitchenTemplateFixture(`Payment kitchen ${RUN}`);
  await createContractTemplateFixture(owner, RUN);
  const sent = await sendContractFixture(office, await wonJobFixture(office, templateId, `Payment ${RUN}`), [{ name: "Dana Miller", email: homeowner.email }]);
  await homeownerSignsFixture(homeowner, "Dana Miller", sent.requests[0]?.key ?? "");
  await countersignFixture(owner, sent);
  const db = await signInAs(office);
  const billed = await db.rpc("bill_payment", { p_contract: sent.contractId, p_sort: 1 });
  if (billed.error !== null) throw new Error(billed.error.message);
  invoice = billed.data;
  await sendInvoiceFrom(db, adminClient(), { brand: () => Promise.resolve(brand), portalAddress: "app.example.test", online: true }, invoice);
}, 120_000);

afterAll(async () => {
  const failures: string[] = [];
  for (const step of [() => disposeLeads(owner), disposeContractTemplate, disposeTemplates, disposeIdentities]) {
    try {
      await step();
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (failures.length > 0) throw new Error(failures.join("\n"));
}, 120_000);

async function start(): Promise<StartAnswer> {
  const { data, error } = await (await signInAs(homeowner)).rpc("start_payment", { p_invoice: invoice, p_method: "bank" });
  if (error !== null) throw new Error(error.message);
  const a = data as { ok: boolean; payment?: string; session_url?: string | null; close?: string };
  if (a.ok) return { ok: true, payment: a.payment ?? "", sessionUrl: a.session_url ?? null };
  if (a.close !== undefined) return { ok: false, close: a.close };
  throw new Error(JSON.stringify(a));
}
async function payments() {
  const { data, error } = await adminClient().from("payments").select("id, status, stripe_session_id, stripe_payment_intent_id, fee_cents").eq("invoice_id", invoice).order("created_at");
  if (error !== null) throw new Error(error.message);
  return data;
}

describe("paying online", () => {
  it("opens one page for the balance, keeps it, closes it, then records a payment and its fee once", async () => {
    const go = () => startOnlinePaymentWith(ports, start, "https://app.example.test", new Date());
    const first = await go();
    expect(await go()).toEqual(first);
    const [opened] = await payments();
    const page = pages.get(opened?.stripe_session_id ?? "");
    expect(page?.params).toMatchObject({ customer_email: homeowner.email, metadata: { payment_id: opened?.id } });
    expect(page?.params.line_items?.[0]?.price_data?.unit_amount).toBe(446667);

    expect(await closeCheckout(ports, opened?.id ?? "")).toBe("closed");
    await go();
    const second = (await payments())[1];
    const paying = pages.get(second?.stripe_session_id ?? "");
    if (paying === undefined) throw new Error("no second page");
    paying.status = "complete";
    paying.paid = true;
    await syncPayment(ports, second?.id ?? "", new Date());
    await syncPayment(ports, second?.id ?? "", new Date());
    expect((await payments()).map((p) => [p.status, p.fee_cents])).toEqual([["expired", null], ["succeeded", 500]]);
    const totals = await adminClient().rpc("invoice_totals", { p_invoice: invoice });
    expect(totals.data?.[0]).toMatchObject({ balance_cents: 0, overpaid_cents: 0 });
  }, 60_000);

  it("refunds part of it once, then a return by the bank makes the invoice due again", async () => {
    const paid = (await payments()).find((x) => x.status === "succeeded");
    const intent = paid?.stripe_payment_intent_id ?? "";
    expect(await paymentOfIntent(adminClient(), client, intent)).toBe(paid?.id);
    const started = await (await signInAs(owner)).rpc("start_refund", { p_payment: paid?.id ?? "", p_amount_cents: 50000, p_reason: "Range hood" });
    if (started.error !== null) throw new Error(started.error.message);
    const { refund } = started.data as { refund: string };
    expect(await ports.unsentRefunds(paid?.id ?? "")).toEqual([{ id: refund, amountCents: 50000 }]);
    expect(await sendRefund(ports, paid?.id ?? "", intent, { id: refund, amountCents: 50000 })).toBe("sent");
    for (const r of refunds) r.status = "succeeded";
    await syncPayment(ports, paid?.id ?? "", new Date());
    await syncPayment(ports, paid?.id ?? "", new Date());
    const kept = await adminClient().from("refunds").select("status, stripe_refund_id").eq("payment_id", paid?.id ?? "");
    expect(kept.data).toEqual([{ status: "succeeded", stripe_refund_id: `re_${refund}` }]);
    disputes.push({ id: `du_${RUN}`, status: "lost", currency: "usd", amount: 446667, balance_transactions: [] });
    await syncPayment(ports, paid?.id ?? "", new Date());
    await syncPayment(ports, paid?.id ?? "", new Date());
    const totals = await adminClient().rpc("invoice_totals", { p_invoice: invoice });
    expect(totals.data?.[0]).toMatchObject({ balance_cents: 446667, reversed_cents: 446667, refunded_cents: 50000 });
  }, 60_000);

  it("a payment that isn't here is nobody's", async () => {
    expect(await ports.payment(randomUUID())).toBeNull();
  });
});
