// The office side of billing (Phase 5A Tasks 3 and 7; spec 2026-12-27 §5, locked mockups PaymentsCard, Forms and Settings):
// Stage reached, sending held and automatic invoices, void and bill again, the copied portal address, Settings ·
// Payments, recording and taking back a check, refunds and overpaid invoices. The live test site's cron can bill a fixture's signing payment at any time, so these use the stage payment.
import { expect, type Page, test } from "@playwright/test";
import sharp from "sharp";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { countersignFixture, createContractTemplateFixture, disposeContractTemplate, homeownerSignsFixture, sendContractFixture, sendInvoiceFixture, wonJobFixture } from "../integration/support/contracts";
import { createAuthOnlyUser, createIdentity, createJob, disposeIdentities, signInAs, type TestIdentity } from "../integration/support/identities";
import { createKitchenTemplateFixture, disposeLeads, disposeTemplates } from "../integration/support/leads";
import { signIn } from "./support/auth";

const RUN = crypto.randomUUID().slice(0, 8);
const STAGE_PRICE = "$4,466.67";
let office: TestIdentity;
let owner: TestIdentity;
let templateId = "";
let settingsWere: { send_automatically: boolean; card_limit_cents: number | null } | null = null;
let messagesWere: boolean | null = null;

async function setSettings(values: { send_automatically: boolean; card_limit_cents: number | null }): Promise<void> {
  const { data, error } = await adminClient().from("company_payment_settings").update(values).eq("id", true).select("id");
  if (error !== null || data.length !== 1) throw new Error(`payment settings not changed: ${error?.message ?? "no row"}`);
}
async function setMessages(on: boolean): Promise<void> {
  const { data, error } = await adminClient().from("company_lead_settings").update({ homeowner_messages_enabled: on }).eq("id", true).select("id");
  if (error !== null || data.length !== 1) throw new Error(`lead settings not changed: ${error?.message ?? "no row"}`);
}

test.beforeAll(async () => {
  await ensureCompanySettings();
  const admin = adminClient();
  const [payment, lead] = [
    await admin.from("company_payment_settings").select("send_automatically, card_limit_cents").single(),
    await admin.from("company_lead_settings").select("homeowner_messages_enabled").single(),
  ];
  if (payment.error !== null) throw new Error(payment.error.message);
  if (lead.error !== null) throw new Error(lead.error.message);
  settingsWere = payment.data;
  messagesWere = lead.data.homeowner_messages_enabled;
  await setSettings({ send_automatically: false, card_limit_cents: null });
  await setMessages(false);
  office = await createIdentity({ role: "office", displayName: `Billing Office ${RUN}` });
  owner = await createIdentity({ role: "owner", displayName: `Billing Owner ${RUN}` });
  templateId = await createKitchenTemplateFixture(`Billing kitchen ${RUN}`);
  await createContractTemplateFixture(owner, RUN);
});

test.afterAll(async () => {
  const failures: unknown[] = [];
  const steps = [
    async () => {
      if (settingsWere !== null) await setSettings(settingsWere);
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
  if (failures.length > 0) throw new AggregateError(failures, "payments office cleanup");
});

const card = (page: Page) => page.getByRole("region", { name: "Payments", exact: true });
const payment = (page: Page, name: string) => card(page).getByRole("listitem").filter({ hasText: name });

/** A job whose contract everyone has signed: Deposit, Cabinets installed (at a stage), Completion (on a date). */
async function executedJob(label: string): Promise<{ jobId: string; contractId: string; homeowner: TestIdentity }> {
  const homeowner = await createAuthOnlyUser();
  const sent = await sendContractFixture(office, await wonJobFixture(office, templateId, `${label} ${RUN}`), [{ name: "Dana Miller", email: homeowner.email }]);
  await homeownerSignsFixture(homeowner, "Dana Miller", sent.requests[0]?.key ?? "");
  await countersignFixture(owner, sent);
  return { jobId: sent.jobId, contractId: sent.contractId, homeowner };
}

async function stageInvoices(contractId: string) {
  const { data, error } = await adminClient().from("invoices").select("id, number, status, pdf_file_id, void_reason").eq("contract_id", contractId).eq("sort", 1).order("number");
  if (error !== null) throw new Error(error.message);
  return data;
}

async function stageReached(page: Page): Promise<void> {
  await payment(page, "Cabinets installed").getByRole("button", { name: "Stage reached" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Cabinets set and level?" })).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText(STAGE_PRICE);
  await page.getByRole("dialog").getByRole("button", { name: "Yes, bill it" }).click();
}

test("stage reached makes an invoice to review, then Send opens it", async ({ page }) => {
  const { jobId, contractId } = await executedJob("Review");
  await signIn(page, office);
  await page.goto(`/office/jobs/${jobId}`);
  await expect(card(page)).toContainText("$13,400.00");
  const cabinets = payment(page, "Cabinets installed");
  await expect(cabinets).toContainText("Not billed");
  await stageReached(page);
  await expect(cabinets).toContainText("To review");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const [made] = await stageInvoices(contractId);
  expect(made?.status).toBe("review");
  const number = String(made?.number);
  await expect(cabinets).toContainText(`Invoice ${number}`);
  // The preview is drawn, not stored.
  const preview = await page.request.get((await cabinets.getByRole("link", { name: "Preview PDF" }).getAttribute("href")) ?? "");
  expect(preview.status()).toBe(200);
  expect((await preview.body()).subarray(0, 5).toString()).toBe("%PDF-");
  expect((await stageInvoices(contractId))[0]?.pdf_file_id).toBeNull();

  await cabinets.getByRole("button", { name: "Send to Dana Miller" }).click();
  await expect(cabinets).toContainText("sent today", { timeout: 30_000 });
  await expect(card(page)).toContainText("Invoice sent.");
  await expect(cabinets).toContainText("Homeowner emails are off");
  const pdf = await page.request.get((await cabinets.getByRole("link", { name: "View PDF" }).getAttribute("href")) ?? "");
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  expect((await stageInvoices(contractId)).map((i) => i.status)).toEqual(["open"]);
});

test("automatic sending sends it at once", async ({ page }) => {
  const { jobId, contractId } = await executedJob("Automatic");
  await setSettings({ send_automatically: true, card_limit_cents: null });
  try {
    await signIn(page, office);
    await page.goto(`/office/jobs/${jobId}`);
    await stageReached(page);
    await expect(payment(page, "Cabinets installed")).toContainText("sent today", { timeout: 30_000 });
    expect((await stageInvoices(contractId)).map((i) => i.status)).toEqual(["open"]);
  } finally {
    await setSettings({ send_automatically: false, card_limit_cents: null });
  }
});

test("void needs a reason and can be billed again", async ({ page }) => {
  const { jobId, contractId } = await executedJob("Void");
  await signIn(page, office);
  await page.goto(`/office/jobs/${jobId}`);
  await stageReached(page);
  const cabinets = payment(page, "Cabinets installed");
  await cabinets.getByRole("button", { name: "Void" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Void invoice" }).click();
  // Nothing typed: the browser keeps the form open and nothing is voided.
  await expect(dialog).toBeVisible();
  expect((await stageInvoices(contractId))[0]?.status).toBe("review");
  // Spaces get past the browser; the server says what is missing, in the pop-up.
  await dialog.getByLabel("Reason").fill("   ");
  await dialog.getByRole("button", { name: "Void invoice" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Say why");
  await dialog.getByLabel("Reason").fill("Billed a week early");
  await dialog.getByRole("button", { name: "Void invoice" }).click();
  await expect(cabinets).toContainText("Billed a week early");
  await cabinets.getByRole("button", { name: "Bill again" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Yes, bill it" }).click();
  await expect(cabinets).toContainText("To review");
  const all = await stageInvoices(contractId);
  expect(all.map((i) => [i.status, i.void_reason])).toEqual([["void", "Billed a week early"], ["review", null]]);
  expect(all[1]?.number).toBeGreaterThan(all[0]?.number ?? Infinity);
});

test("Copy link gives the portal address", async ({ page }) => {
  const { jobId, contractId } = await executedJob("Link");
  // The address is read where the browser refuses the clipboard, as an installed phone app can.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("refused")) } });
  });
  await signIn(page, office);
  await page.goto(`/office/jobs/${jobId}`);
  await stageReached(page);
  const cabinets = payment(page, "Cabinets installed");
  await cabinets.getByRole("button", { name: "Send to Dana Miller" }).click();
  await expect(cabinets).toContainText("sent today", { timeout: 30_000 });
  const [invoice] = await stageInvoices(contractId);
  await cabinets.getByRole("button", { name: /^Copy invoice/ }).click();
  await expect(cabinets.getByRole("textbox")).toHaveValue(new RegExp(`/portal/invoices/${invoice?.id ?? "none"}$`));
});

test("owner sets the card limit, office reads it", async ({ page, browser }) => {
  await signIn(page, owner);
  await page.goto("/office/settings/payments");
  await expect(page.getByRole("radio", { name: "Hold it for review" })).toBeChecked();
  await page.getByLabel("Largest payment by card").fill("0");
  await page.getByRole("button", { name: "Save payment settings" }).click();
  await expect(page.getByRole("alert")).toContainText("Enter a card limit");
  await page.getByLabel("Largest payment by card").fill("$10,000");
  await page.getByRole("button", { name: "Save payment settings" }).click();
  await expect(page.getByText("Payment settings saved.")).toBeVisible();
  const saved = await adminClient().from("company_payment_settings").select("send_automatically, card_limit_cents").single();
  expect(saved.data).toEqual({ send_automatically: false, card_limit_cents: 1000000 });
  await page.reload();
  await expect(page.getByLabel("Largest payment by card")).toHaveValue("$10,000.00");

  const context = await browser.newContext();
  try {
    const theirs = await context.newPage();
    await signIn(theirs, office);
    await theirs.goto("/office/settings/payments");
    await expect(theirs.getByText("$10,000.00")).toBeVisible();
    await expect(theirs.getByRole("button", { name: "Save payment settings" })).toHaveCount(0);
  } finally {
    await context.close();
    await setSettings({ send_automatically: false, card_limit_cents: null });
  }
});

/** An executed job with its stage payment ($4,466.67) invoiced and sent. */
async function invoicedJob(label: string) {
  const job = await executedJob(label);
  return { ...job, invoiceId: await sendInvoiceFixture(office, job.contractId) };
}
async function startOnline(homeowner: TestIdentity, invoiceId: string): Promise<string> {
  const { data, error } = await (await signInAs(homeowner)).rpc("start_payment", { p_invoice: invoiceId, p_method: "bank" });
  if (error !== null) throw new Error(error.message);
  const { payment } = data as { payment?: string };
  if (payment === undefined) throw new Error(`payment not started: ${JSON.stringify(data)}`);
  return payment;
}
async function stripeSays(payment: string, status: "processing" | "succeeded" | "failed"): Promise<void> {
  const { error } = await adminClient().rpc("record_payment_state", {
    p_payment: payment, p_status: status, p_bank_check: false, ...(status === "succeeded" ? { p_intent: `pi_e2e_${payment}`, p_charge: `ch_e2e_${payment}`, p_fee_cents: 500 } : {}),
  });
  if (error !== null) throw new Error(error.message);
}
async function recordByHand(invoiceId: string, cents: number, reference: string): Promise<void> {
  const { error } = await (await signInAs(office)).rpc("record_offline_payment", { p_invoice: invoiceId, p_method: "check", p_amount_cents: cents, p_received_on: new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }), p_reference: reference });
  if (error !== null) throw new Error(error.message);
}
const details = (page: Page) => payment(page, "Cabinets installed").getByText(/^Details/).click();

test("record a check with a photo", async ({ page }) => {
  const { jobId, invoiceId } = await invoicedJob("Check");
  await signIn(page, office);
  await page.goto(`/office/jobs/${jobId}`);
  const cabinets = payment(page, "Cabinets installed");
  await cabinets.getByRole("button", { name: /^Record a payment/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(STAGE_PRICE);
  await dialog.getByLabel("Amount").fill("$5,000.00");
  await dialog.getByLabel("Check number").fill("2214");
  await dialog.getByRole("button", { name: "Record payment" }).click();
  // Refused in the pop-up, with what was typed still there.
  await expect(dialog.getByRole("alert")).toContainText("more than this invoice's balance");
  await expect(dialog.getByLabel("Check number")).toHaveValue("2214");
  await dialog.getByLabel("Amount").fill("$1,000.00");
  const photo = await sharp({ create: { width: 600, height: 300, channels: 3, background: "#d9d1c0" } }).jpeg().toBuffer();
  await dialog.getByLabel("Photo of the payment").setInputFiles({ name: "check 2214.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(dialog.getByRole("button", { name: "check 2214.jpg" })).toBeVisible();
  await dialog.getByRole("button", { name: "Record payment" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
  await expect(cabinets).toContainText("Part paid");
  await expect(cabinets).toContainText("$3,466.67 still to pay");
  await expect(card(page)).toContainText("Payment recorded.");
  await details(page);
  await expect(cabinets).toContainText("Check 2214, received");
  const opened = await page.request.get((await cabinets.getByRole("link", { name: "View the photo" }).getAttribute("href")) ?? "");
  expect(opened.status()).toBe(200);
  expect(opened.headers()["content-type"]).toContain("image/jpeg");
  const kept = await adminClient().from("payments").select("amount_cents, reference, file_id").eq("invoice_id", invoiceId);
  expect(kept.data).toMatchObject([{ amount_cents: 100000, reference: "2214" }]);
  expect(kept.data?.[0]?.file_id).not.toBeNull();
});

test("a check waits while a transfer is processing", async ({ page }) => {
  const { jobId, homeowner, invoiceId } = await invoicedJob("Transfer");
  await stripeSays(await startOnline(homeowner, invoiceId), "processing");
  await signIn(page, office);
  await page.goto(`/office/jobs/${jobId}`);
  const cabinets = payment(page, "Cabinets installed");
  await expect(cabinets).toContainText("Processing");
  await expect(cabinets.getByRole("button", { name: /^Void/ })).toHaveCount(0);
  await cabinets.getByRole("button", { name: /^Record a payment/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Wait for the bank transfer" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Record payment" })).toHaveCount(0);
});

test("take back a check", async ({ page }) => {
  const { jobId, invoiceId } = await invoicedJob("Back");
  await recordByHand(invoiceId, 446667, "3301");
  await signIn(page, office);
  await page.goto(`/office/jobs/${jobId}`);
  const cabinets = payment(page, "Cabinets installed");
  await expect(cabinets).toContainText(/Paid \w+ \d+ · check/);
  await details(page);
  await cabinets.getByRole("button", { name: "Take back the check 3301" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Reason").fill("Belongs to the Harmon bath job");
  await dialog.getByRole("button", { name: "Take it back" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
  await expect(cabinets).toContainText("Belongs to the Harmon bath job");
  await expect(cabinets.getByRole("button", { name: /^Record a payment/ })).toBeVisible();
  await expect(cabinets.getByRole("button", { name: /^Take back/ })).toHaveCount(0);
});

test("an owner refunds part of a check; office has no Refund button", async ({ page, browser }) => {
  const { jobId, invoiceId } = await invoicedJob("Refund");
  await recordByHand(invoiceId, 446667, "4402");
  await signIn(page, office);
  await page.goto(`/office/jobs/${jobId}`);
  await details(page);
  const cabinets = payment(page, "Cabinets installed");
  await expect(cabinets.getByRole("button", { name: /^Take back/ })).toBeVisible();
  await expect(cabinets.getByRole("button", { name: /^Refund/ })).toHaveCount(0);

  const context = await browser.newContext();
  try {
    const theirs = await context.newPage();
    await signIn(theirs, owner);
    await theirs.goto(`/office/jobs/${jobId}`);
    await details(theirs);
    const mine = payment(theirs, "Cabinets installed");
    await mine.getByRole("button", { name: "Refund the check 4402" }).click();
    const dialog = theirs.getByRole("dialog");
    await dialog.getByLabel("Amount to refund").fill("$500.00");
    await dialog.getByLabel("How it was given back").fill("Check 88");
    await dialog.getByLabel("Reason").fill("Keeping their own range hood");
    await dialog.getByRole("button", { name: "Record the refund" }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    await expect(mine).toContainText("$500.00 refunded");
    // Still paid: a refund never makes an amount due again.
    await expect(mine.getByText("Paid", { exact: true })).toBeVisible();
    await expect(mine.getByRole("button", { name: /^Record a payment/ })).toHaveCount(0);
    await expect(mine.getByRole("button", { name: /^Take back/ })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("overpaid asks an owner to refund", async ({ page, browser }) => {
  const { jobId, homeowner, invoiceId } = await invoicedJob("Twice");
  const online = await startOnline(homeowner, invoiceId);
  const { error } = await adminClient().rpc("record_payment_state", { p_payment: online, p_status: "expired", p_bank_check: false });
  if (error !== null) throw new Error(error.message);
  await recordByHand(invoiceId, 446667, "5503");
  await stripeSays(online, "succeeded");
  await signIn(page, office);
  await page.goto(`/office/jobs/${jobId}`);
  const cabinets = payment(page, "Cabinets installed");
  await expect(cabinets).toContainText("Overpaid");
  await expect(cabinets).toContainText("An owner needs to refund this.");
  await expect(cabinets.getByRole("button", { name: /^Refund/ })).toHaveCount(0);

  const context = await browser.newContext();
  try {
    const theirs = await context.newPage();
    await signIn(theirs, owner);
    await theirs.goto(`/office/jobs/${jobId}`);
    // Both payments are open to refund, one of them through Stripe (never pressed here: it isn't a real payment there).
    await expect(payment(theirs, "Cabinets installed").getByRole("button", { name: /^Refund/ })).toHaveCount(2);
  } finally {
    await context.close();
  }
});

test("a hand-made job has no Payments card", async ({ page }) => {
  const jobId = await createJob(`Hand billed ${RUN}`);
  await signIn(page, office);
  await page.goto(`/office/jobs/${jobId}`);
  await expect(page.getByRole("heading", { name: `Hand billed ${RUN}` })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});
