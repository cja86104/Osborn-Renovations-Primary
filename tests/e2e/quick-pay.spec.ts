// The customer's page behind a quick job's code (Phase 5B; spec 2026-12-29 §7, locked mockups Pay and PayStates). No
// login. Stripe's own page is never opened: a payment is started and moved on with the secret key. Pay by card shows
// only while Stripe is connected, so this needs the test keys in .env.local.
import { expect, type Page, test } from "@playwright/test";
import { ensureCompanySettings } from "../integration/support/company";
import { createIdentity, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import { liveTotal, makeQuickJob, moveQuickPayment, startQuickPayment } from "./support/quick-jobs";
import { adminClient } from "../integration/support/clients";

const RUN = crypto.randomUUID().slice(0, 8);
let office: TestIdentity;

test.beforeAll(async () => {
  await ensureCompanySettings();
  office = await createIdentity({ role: "office", displayName: `Pay Office ${RUN}` });
});
test.afterAll(async () => {
  await disposeIdentities();
});

async function charged(label: string) {
  const job = await makeQuickJob(office, { name: `${label} ${RUN}`, customer: `Rosa Alvarez ${RUN}`, going: [], totalCents: 18500 });
  const total = await liveTotal(job.id);
  if (total?.link_key == null) throw new Error("fixture");
  return { ...job, invoiceId: total.id, key: total.link_key };
}
const main = (page: Page) => page.locator("main");

test("opening the link shows what for and how much, starts nothing, and names nobody", async ({ page }) => {
  const job = await charged("Leaking sink");
  const answer = await page.goto(`/pay/${job.key}`);
  expect(answer?.status()).toBe(200);
  expect(answer?.headers()).toMatchObject({ "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "same-origin" });
  await expect(page.getByRole("heading", { level: 1, name: job.name })).toBeVisible();
  await expect(main(page)).toContainText("$185.00");
  await expect(page.getByRole("button", { name: "Pay by card" })).toBeVisible();
  const sent = await page.content();
  for (const secret of ["Rosa", "Alvarez", "12 Test Lane", "7175550148", "(717) 555-0148"]) expect(sent).not.toContain(secret);
  await page.reload();
  const started = await adminClient().from("payments").select("id").eq("invoice_id", job.invoiceId);
  expect(started.data).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("the link after payment is the receipt", async ({ page }) => {
  const job = await charged("Receipt");
  await moveQuickPayment(await startQuickPayment(job.key), "succeeded");
  await page.goto(`/pay/${job.key}`);
  await expect(main(page)).toContainText("Paid");
  await expect(main(page)).toContainText("$185.00");
  await expect(main(page)).toContainText("Receipt");
  await expect(page.getByRole("button", { name: "Print or save" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay by card" })).toHaveCount(0);
});

test("a wrong link says nothing to pay here, and so does one for a job called off", async ({ page }) => {
  const job = await charged("Called off");
  await job.callOff("Rosa fixed it herself");
  for (const key of ["0".repeat(64), "not-a-key", job.key]) {
    expect((await page.goto(`/pay/${key}`))?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1, name: "Nothing to pay here" })).toBeVisible();
  }
});
