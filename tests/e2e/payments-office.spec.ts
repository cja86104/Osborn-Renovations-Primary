// The office side of billing (Phase 5A Task 3; spec 2026-12-27 §5, locked mockups PaymentsCard, Forms and Settings):
// Stage reached, sending held and automatic invoices, void and bill again, the copied portal address, and Settings ·
// Payments. The live test site's cron can bill a fixture's signing payment at any time, so these use the stage payment.
import { expect, type Page, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { countersignFixture, createContractTemplateFixture, disposeContractTemplate, homeownerSignsFixture, sendContractFixture, wonJobFixture } from "../integration/support/contracts";
import { createAuthOnlyUser, createIdentity, createJob, disposeIdentities, type TestIdentity } from "../integration/support/identities";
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
async function executedJob(label: string): Promise<{ jobId: string; contractId: string }> {
  const homeowner = await createAuthOnlyUser();
  const sent = await sendContractFixture(office, await wonJobFixture(office, templateId, `${label} ${RUN}`), [{ name: "Dana Miller", email: homeowner.email }]);
  await homeownerSignsFixture(homeowner, "Dana Miller", sent.requests[0]?.key ?? "");
  await countersignFixture(owner, sent);
  return { jobId: sent.jobId, contractId: sent.contractId };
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

test("a hand-made job has no Payments card", async ({ page }) => {
  const jobId = await createJob(`Hand billed ${RUN}`);
  await signIn(page, office);
  await page.goto(`/office/jobs/${jobId}`);
  await expect(page.getByRole("heading", { name: `Hand billed ${RUN}` })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});
