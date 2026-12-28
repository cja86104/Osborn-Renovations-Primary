// The homeowner's payments (Phase 5A Task 6; spec 2026-12-27 §6, locked mockups Main, Portal, PortalDesktop and
// PayStates): the schedule on the portal home, the invoice, and every state on the way back from Stripe. Stripe's own
// page is never opened: a payment is started as the homeowner and moved on with the secret key, as its messages do.
// The Pay buttons show only while Stripe is connected, so this needs the test keys in .env.local; the wording without
// them is in tests/unit/invoice-page.test.ts. The live test site's cron can bill a fixture's signing payment at any time, so these use the stage payment.
import { expect, type Page, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import {
  countersignFixture,
  createContractTemplateFixture,
  disposeContractTemplate,
  homeownerSignsFixture,
  sendContractFixture,
  sendInvoiceFixture,
  wonJobFixture,
} from "../integration/support/contracts";
import { addMemberAsFixture, createAuthOnlyUser, createIdentity, disposeIdentities, signInAs, type TestIdentity } from "../integration/support/identities";
import { createKitchenTemplateFixture, disposeLeads, disposeTemplates } from "../integration/support/leads";
import { signIn } from "./support/auth";

const RUN = crypto.randomUUID().slice(0, 8);
const PRICE = "$4,466.67";
let office: TestIdentity;
let owner: TestIdentity;
let templateId = "";
let limitWas: number | null = null;
let messagesWere: boolean | null = null;
let read = false;

async function setLimit(cents: number | null): Promise<void> {
  const { data, error } = await adminClient().from("company_payment_settings").update({ card_limit_cents: cents }).eq("id", true).select("id");
  if (error !== null || data.length !== 1) throw new Error(`card limit not changed: ${error?.message ?? "no row"}`);
}
async function setMessages(on: boolean): Promise<void> {
  const { data, error } = await adminClient().from("company_lead_settings").update({ homeowner_messages_enabled: on }).eq("id", true).select("id");
  if (error !== null || data.length !== 1) throw new Error(`lead settings not changed: ${error?.message ?? "no row"}`);
}

test.beforeAll(async () => {
  await ensureCompanySettings();
  const admin = adminClient();
  const payment = await admin.from("company_payment_settings").select("card_limit_cents").single();
  if (payment.error !== null) throw new Error(payment.error.message);
  const lead = await admin.from("company_lead_settings").select("homeowner_messages_enabled").single();
  if (lead.error !== null) throw new Error(lead.error.message);
  limitWas = payment.data.card_limit_cents;
  messagesWere = lead.data.homeowner_messages_enabled;
  read = true;
  await setLimit(1_000_000);
  await setMessages(false);
  office = await createIdentity({ role: "office", displayName: `Paying Office ${RUN}` });
  owner = await createIdentity({ role: "owner", displayName: `Paying Owner ${RUN}` });
  templateId = await createKitchenTemplateFixture(`Paying kitchen ${RUN}`);
  await createContractTemplateFixture(owner, RUN);
});

test.afterAll(async () => {
  const failures: unknown[] = [];
  const steps = [
    async () => {
      if (read) await setLimit(limitWas);
    },
    async () => {
      if (messagesWere !== null) await setMessages(messagesWere);
    },
    () => disposeLeads(owner),
    () => disposeContractTemplate(),
    () => disposeTemplates(),
    () => disposeIdentities(),
  ];
  for (const step of steps) {
    try {
      await step();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, "payments homeowner cleanup");
});

/** An executed contract with its stage payment invoiced, signed by the homeowners named. */
async function invoiced(label: string, names: string[] = ["Dana Miller"]) {
  const homeowners = await Promise.all(names.map(async (name) => ({ name, login: await createAuthOnlyUser() })));
  const job = await wonJobFixture(office, templateId, `${label} ${RUN}`);
  const sent = await sendContractFixture(office, job, homeowners.map((h) => ({ name: h.name, email: h.login.email })));
  for (const [i, h] of homeowners.entries()) await homeownerSignsFixture(h.login, h.name, sent.requests[i]?.key ?? "");
  await countersignFixture(owner, sent);
  const [first] = homeowners;
  if (first === undefined) throw new Error("fixture");
  return { jobId: sent.jobId, homeowner: first.login, homeowners: homeowners.map((h) => h.login), invoiceId: await sendInvoiceFixture(office, sent.contractId) };
}

/** Starts a payment as the homeowner, the way Pay does before it opens Stripe's page. Its id. */
async function startPayment(homeowner: TestIdentity, invoiceId: string, method: "bank" | "card" = "bank"): Promise<string> {
  const { data, error } = await (await signInAs(homeowner)).rpc("start_payment", { p_invoice: invoiceId, p_method: method });
  if (error !== null) throw new Error(error.message);
  const answer = data as { ok: boolean; payment?: string };
  if (!answer.ok || answer.payment === undefined) throw new Error(`payment not started: ${JSON.stringify(answer)}`);
  return answer.payment;
}
async function move(payment: string, status: "processing" | "succeeded" | "failed", bankCheck = false): Promise<void> {
  const { data, error } = await adminClient().rpc("record_payment_state", { p_payment: payment, p_status: status, p_bank_check: bankCheck });
  if (error !== null) throw new Error(error.message);
  if (!data) throw new Error(`the payment didn't move to ${status}`);
}

const payCard = (page: Page) => page.getByRole("region", { name: /^(To pay|Waiting for you|On its way|Invoice amount)$/ });
const bank = (page: Page) => page.getByRole("button", { name: "Pay by bank transfer" });
const card = (page: Page) => page.getByRole("button", { name: "Pay by card" });

test("the portal home shows paid to date, next due and the schedule", async ({ page }) => {
  const { homeowner, invoiceId } = await invoiced("Schedule");
  await signIn(page, homeowner);
  const panel = page.getByRole("region", { name: /^Payments/ });
  await expect(panel).toContainText("Paid to date");
  await expect(panel).toContainText("$0.00");
  await expect(panel).toContainText("Contract price $13,400.00");
  await expect(panel.getByRole("listitem")).toHaveCount(3);
  await expect(panel.getByRole("listitem").filter({ hasText: "Completion" })).toContainText("Coming up");
  await panel.getByRole("link", { name: /Cabinets installed$/ }).click();
  await expect(page).toHaveURL(new RegExp(`/portal/invoices/${invoiceId}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Cabinets installed" })).toBeVisible();
  await expect(payCard(page)).toContainText(PRICE);
  // Bank transfer first, then card.
  await expect(payCard(page).getByRole("button")).toHaveText(["Pay by bank transfer", "Pay by card"]);
  await expect(page.locator("main")).toContainText("Due at this stage: Cabinets set and level.");
  const pdf = await page.request.get((await page.getByRole("link", { name: "Download invoice (PDF)" }).getAttribute("href")) ?? "");
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  await page.getByRole("link", { name: "← Your payments" }).click();
  await expect(panel).toBeVisible();
});

test("confirming becomes processing, then paid, without a reload by hand", async ({ page }) => {
  const { homeowner, invoiceId } = await invoiced("Confirming");
  const payment = await startPayment(homeowner, invoiceId);
  await signIn(page, homeowner);
  // Before the way back it is only a page someone opened: still to pay.
  await page.goto(`/portal/invoices/${invoiceId}`);
  await expect(bank(page)).toBeVisible();
  await page.goto(`/portal/invoices/${invoiceId}?back=1`);
  await expect(payCard(page)).toContainText("Confirming your payment with Stripe");
  await expect(bank(page)).toHaveCount(0);
  await move(payment, "processing");
  await expect(payCard(page)).toContainText("It can take up to 4 business days to clear", { timeout: 15_000 });
  await move(payment, "succeeded");
  await expect(payCard(page).getByText("Paid", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(payCard(page)).toContainText("Bank transfer");
  await expect(bank(page)).toHaveCount(0);
  await page.goto("/portal");
  await expect(page.getByRole("region", { name: /^Payments/ }).getByRole("listitem").filter({ hasText: "Cabinets installed" })).toContainText("by bank transfer");
});

test("bank details typed by hand say to check email", async ({ page }) => {
  const { homeowner, invoiceId } = await invoiced("Typed");
  await move(await startPayment(homeowner, invoiceId), "processing", true);
  await signIn(page, homeowner);
  await page.goto(`/portal/invoices/${invoiceId}`);
  await expect(payCard(page)).toContainText("Stripe has emailed you a link to confirm this bank account");
  await expect(bank(page)).toHaveCount(0);
});

test("a failed transfer offers Pay again", async ({ page }) => {
  const { homeowner, invoiceId } = await invoiced("Failed");
  await move(await startPayment(homeowner, invoiceId), "failed");
  await signIn(page, homeowner);
  await page.goto(`/portal/invoices/${invoiceId}`);
  await expect(payCard(page)).toContainText("Your bank didn’t complete the transfer, so nothing was taken.");
  await expect(bank(page)).toBeVisible();
  await expect(card(page)).toBeVisible();
});

test("over the limit there is no card button", async ({ page }) => {
  const { homeowner, invoiceId } = await invoiced("Limit");
  await setLimit(100_000);
  try {
    await signIn(page, homeowner);
    await page.goto(`/portal/invoices/${invoiceId}`);
    await expect(bank(page)).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    await expect(payCard(page)).toContainText("Cards aren’t taken for payments over $1,000.00.");
    // Asking for it anyway is refused in words, and no payment is started.
    const asked = await page.request.post(`/portal/invoices/${invoiceId}`, { form: { method: "card" }, headers: { Origin: new URL(page.url()).origin } });
    expect(asked.status()).toBe(409);
    expect(await asked.text()).toContain("Cards aren&#x27;t taken for this amount.");
    const made = await adminClient().from("payments").select("id").eq("invoice_id", invoiceId);
    expect(made.data).toEqual([]);
  } finally {
    await setLimit(1_000_000);
  }
});

test("the other signer sees the same invoice; a member who didn't sign gets not found", async ({ page, browser }) => {
  const { jobId, homeowners, invoiceId } = await invoiced("Signers", ["Dana Miller", "Sam Miller"]);
  const [dana, sam] = homeowners;
  if (dana === undefined || sam === undefined) throw new Error("fixture");
  const member = await createIdentity({ role: "homeowner", displayName: `Paying member ${RUN}` });
  await addMemberAsFixture(jobId, member.id);
  await move(await startPayment(dana, invoiceId), "processing");
  await signIn(page, sam);
  await page.goto(`/portal/invoices/${invoiceId}`);
  await expect(payCard(page)).toContainText("Your bank transfer started");
  await expect(bank(page)).toHaveCount(0);

  const context = await browser.newContext();
  try {
    const theirs = await context.newPage();
    await signIn(theirs, member);
    await expect(theirs.getByRole("heading", { level: 1, name: `Signers ${RUN}` })).toBeVisible();
    await expect(theirs.getByRole("region", { name: /^Payments/ })).toHaveCount(0);
    expect((await theirs.goto(`/portal/invoices/${invoiceId}`))?.status()).toBe(404);
    expect((await theirs.request.get(`/portal/invoices/${invoiceId}/pdf`)).status()).toBe(404);
  } finally {
    await context.close();
  }
});

test("a voided invoice can't be paid", async ({ page }) => {
  const { homeowner, invoiceId } = await invoiced("Voided");
  const { error } = await (await signInAs(office)).rpc("void_invoice", { p_invoice: invoiceId, p_reason: "Billed early" });
  if (error !== null) throw new Error(error.message);
  await signIn(page, homeowner);
  await page.goto(`/portal/invoices/${invoiceId}`);
  await expect(payCard(page)).toContainText("This invoice was voided");
  await expect(page.locator("main")).not.toContainText("Billed early");
  await expect(bank(page)).toHaveCount(0);
});

test("an invoice's address opened signed out goes through sign-in and back to the invoice", async ({ page }) => {
  const { homeowner, invoiceId } = await invoiced("Signed out");
  await page.goto(`/portal/invoices/${invoiceId}`);
  await expect(page).toHaveURL(new RegExp(`/auth/sign-in\\?.*next=${encodeURIComponent(`/portal/invoices/${invoiceId}`)}`));
  const link = await adminClient().auth.admin.generateLink({ type: "magiclink", email: homeowner.email });
  if (link.error !== null) throw new Error(link.error.message);
  const params = new URLSearchParams({ token_hash: link.data.properties.hashed_token, type: "magiclink", next: `/portal/invoices/${invoiceId}` });
  await page.goto(`/auth/callback?${params.toString()}`);
  await expect(page).toHaveURL(new RegExp(`/portal/invoices/${invoiceId}$`), { timeout: 15_000 });
  await expect(payCard(page)).toContainText(PRICE);
});
