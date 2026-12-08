import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import type { Json } from "~/lib/database.types";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings, setTestMapView } from "../integration/support/company";
import { removeFilesUploadedBy } from "../integration/support/files";
import { createIdentity, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import { signInThroughUi } from "./support/auth";

let owner: TestIdentity;
let office: TestIdentity;
let crew: TestIdentity;
type Saved = { brand_primary: string; dba: string | null; contract_boilerplate: string | null; warranty_terms: string | null; payment_terms: string | null; deposit_rules: string | null; logo_file_id: string | null; notification_defaults: Json };
let saved: Saved;
let savedOverhead: number | null;

const SETTINGS_PAGES = [
  "/office/settings",
  "/office/settings/identifiers",
  "/office/settings/financial",
  "/office/settings/labor-rates",
  "/office/settings/terms",
  "/office/settings/notifications",
];

test.beforeAll(async () => {
  await ensureCompanySettings();
  const admin = adminClient();
  const settings = await admin
    .from("company_settings")
    .select("brand_primary, dba, contract_boilerplate, warranty_terms, payment_terms, deposit_rules, logo_file_id, notification_defaults")
    .single();
  if (settings.error !== null) throw settings.error;
  saved = settings.data;
  const financial = await admin.from("company_financial_settings").select("overhead_bps").single();
  if (financial.error !== null) throw financial.error;
  savedOverhead = financial.data.overhead_bps;
  owner = await createIdentity({ role: "owner", displayName: "Settings Owner" });
  office = await createIdentity({ role: "office", displayName: "Settings Office" });
  crew = await createIdentity({ role: "crew", displayName: "Settings Crew" });
});

test.afterAll(async () => {
  const admin = adminClient();
  await admin
    .from("company_settings")
    .update({
      brand_primary: saved.brand_primary,
      dba: saved.dba,
      contract_boilerplate: saved.contract_boilerplate,
      warranty_terms: saved.warranty_terms,
      payment_terms: saved.payment_terms,
      deposit_rules: saved.deposit_rules,
      logo_file_id: saved.logo_file_id,
      notification_defaults: saved.notification_defaults ?? {},
    })
    .eq("id", true);
  await admin.from("company_financial_settings").update({ overhead_bps: savedOverhead }).eq("id", true);
  await admin.from("company_identifiers").delete().like("label", "E2E %");
  await admin.from("labor_rates").delete().eq("rate_cents_per_hour", 9876);
  await setTestMapView(null);
  await removeFilesUploadedBy([owner.id]);
  await disposeIdentities();
});

async function expectNoBrokenText(page: Page) {
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/\bnull\b|\bundefined\b|\bNaN\b/);
}

test("unset settings read Not set yet and no page shows null, undefined or NaN", async ({ page }) => {
  await adminClient()
    .from("company_settings")
    .update({ dba: null, contract_boilerplate: null, warranty_terms: null, payment_terms: null, deposit_rules: null })
    .eq("id", true);
  await adminClient().from("company_financial_settings").update({ overhead_bps: null }).eq("id", true);
  await setTestMapView(null);
  await signInThroughUi(page, owner);
  for (const path of SETTINGS_PAGES) {
    await page.goto(path);
    await expectNoBrokenText(page);
  }
  await page.goto("/office/settings");
  await expect(page.getByTestId("field-dba")).toContainText("Not set yet");
  await expect(page.getByTestId("field-map-location")).toContainText("Not set yet");
  await page.goto("/office/settings/financial");
  await expect(page.getByTestId("field-overhead")).toContainText("Not set yet");
  await page.goto("/office/settings/terms");
  await expect(page.getByTestId("field-warranty-terms")).toContainText("Not set yet");
});

test("the owner changes the primary color and the page uses it after reload", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/settings");
  await page.getByLabel("Primary color").fill("#123456");
  await page.getByRole("button", { name: "Save company profile" }).click();
  await expect(page.getByText("Company profile saved.")).toBeVisible();
  await page.reload();
  const primary = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--brand-primary").trim(),
  );
  expect(primary).toBe("#123456");
});

test("office sees financial settings read-only and cannot save them", async ({ page }) => {
  await signInThroughUi(page, office);
  await page.goto("/office/settings/financial");
  await expect(page.getByRole("heading", { name: /financial/i }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Save financial settings" })).toHaveCount(0);
  const response = await page.request.post("/office/settings/financial", {
    form: { markup: "10", overhead: "10", salesTax: "6" },
  });
  expect(response.status()).toBe(403);
});

test("crew get 403 on every settings page", async ({ page }) => {
  await signInThroughUi(page, crew);
  for (const path of SETTINGS_PAGES) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(403);
  }
});

test("the owner saves financial settings as percents", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/settings/financial");
  await page.getByLabel("Overhead (%)").fill("12.5");
  await page.getByRole("button", { name: "Save financial settings" }).click();
  await expect(page.getByText("Financial settings saved.")).toBeVisible();
  const { data } = await adminClient().from("company_financial_settings").select("overhead_bps").single();
  expect(data?.overhead_bps).toBe(1250);
});

test("the owner adds and removes a company identifier", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/settings/identifiers");
  await page.getByLabel("Label").fill("E2E License");
  await page.getByLabel("Number or value").fill("E2E-12345");
  await page.getByLabel("Show on documents").check();
  await page.getByRole("button", { name: "Add identifier" }).click();
  const row = page.getByRole("listitem").filter({ hasText: "E2E License" });
  await expect(row).toContainText("E2E-12345");
  await row.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "E2E License" })).toHaveCount(0);
});

test("the owner adds a labor rate and backdating needs confirmation", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/settings/labor-rates");
  await page.getByLabel("Role").selectOption("crew");
  await page.getByLabel("Hourly rate ($)").fill("98.76");
  await page.getByLabel("Starts on").fill("2020-01-01");
  await page.getByRole("button", { name: "Add rate" }).click();
  await expect(page.getByText("That date is in the past.", { exact: false })).toBeVisible();
  await page.getByLabel("Confirm backdating").check();
  await page.getByRole("button", { name: "Add rate" }).click();
  await expect(page.getByRole("row").filter({ hasText: "$98.76" })).toBeVisible();
});

test("the owner saves contract terms", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/settings/terms");
  await page.getByLabel("Payment terms").fill("Due within 15 days of each invoice.");
  await page.getByRole("button", { name: "Save terms" }).click();
  await expect(page.getByText("Terms saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Payment terms")).toHaveValue("Due within 15 days of each invoice.");
});

test("the owner saves company notification defaults", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/settings/notifications");
  await page.getByRole("switch", { name: /when i'm added to a job: email/i }).click();
  await page.getByRole("button", { name: "Save defaults" }).click();
  await expect(page.getByText("Notification defaults saved.")).toBeVisible();
});

test("the owner uploads a company logo", async ({ page }) => {
  const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#C8A878" } }).png().toBuffer();
  await signInThroughUi(page, owner);
  await page.goto("/office/settings");
  await page.getByLabel("Company logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Upload logo" }).click();
  await expect(page.getByText("Logo saved.")).toBeVisible();

  const admin = adminClient();
  const logo = await admin.from("company_settings").select("logo_file_id").single();
  if (logo.error !== null) throw logo.error;
  const published = await admin.from("files").select("bucket, variant, derivative_of").eq("id", logo.data.logo_file_id ?? "").single();
  if (published.error !== null) throw published.error;
  expect(published.data).toMatchObject({ bucket: "public-site", variant: "w1600" });
  const original = await admin.from("files").select("bucket").eq("id", published.data.derivative_of ?? "").single();
  if (original.error !== null) throw original.error;
  expect(original.data.bucket).toBe("private-files");
  await expect(page.getByRole("img", { name: "Company logo" })).toBeVisible();
  expect(await page.getByRole("img", { name: "Company logo" }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
});

test("the owner sets the map location from the picker and the home map opens there", async ({ page }) => {
  await setTestMapView(null);
  await signInThroughUi(page, owner);
  await page.goto("/office/settings");
  await expect(page.getByRole("region", { name: "Map location picker" }).locator(".leaflet-container")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Use this view" }).click();
  await expect(page.getByText("Map location saved.")).toBeVisible();
  await expect(page.getByTestId("field-map-location")).not.toContainText("Not set yet");
  await page.goto("/office");
  await expect(page.getByRole("region", { name: "Job map" })).not.toContainText("Map location not set yet");
});
