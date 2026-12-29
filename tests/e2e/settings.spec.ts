import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import type { Json } from "~/lib/database.types";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings, setTestMapView } from "../integration/support/company";
import { LOGO_MAX_BYTES, LOGO_MAX_LABEL } from "~/lib/files/limits";
import { removeFilesUploadedBy } from "../integration/support/files";
import { createIdentity, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import { signInThroughUi } from "./support/auth";
import { expectImageLoaded } from "./support/style";

let owner: TestIdentity;
let office: TestIdentity;
let crew: TestIdentity;
type Saved = {
  brand_primary: string;
  dba: string | null;
  contract_boilerplate: string | null;
  warranty_terms: string | null;
  payment_terms: string | null;
  deposit_rules: string | null;
  logo_file_id: string | null;
  logo_dark_file_id: string | null;
  icon_file_id: string | null;
  sign_in_image_file_id: string | null;
  notification_defaults: Json;
  insurer_name: string | null;
  insurer_policy_number: string | null;
  map_center_lat: number | null;
  map_center_lng: number | null;
  map_zoom: number | null;
};
let saved: Saved;
let savedOverhead: number | null;
/** This run's own rows: teardown removes exactly these and nothing anyone else made. */
const RUN = randomUUID().slice(0, 8);
const createdIdentifiers: string[] = [];
const createdRates: string[] = [];

const SETTINGS_PAGES = [
  "/office/settings",
  "/office/settings/identifiers",
  "/office/settings/financial",
  "/office/settings/labor-rates",
  "/office/settings/terms",
  "/office/settings/payments",
  "/office/settings/notifications",
];

/** Fails the run, naming the step, when a fixture or cleanup call reports an error. */
function check(step: string, result: { error: { message: string } | null }): void {
  if (result.error !== null) throw new Error(`${step}: ${result.error.message}`);
}

test.beforeAll(async () => {
  await ensureCompanySettings();
  const admin = adminClient();
  const settings = await admin
    .from("company_settings")
    .select(
      "brand_primary, dba, contract_boilerplate, warranty_terms, payment_terms, deposit_rules, logo_file_id, logo_dark_file_id, icon_file_id, sign_in_image_file_id, notification_defaults, insurer_name, insurer_policy_number, map_center_lat, map_center_lng, map_zoom",
    )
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
  // Every step runs even if an earlier one fails, so one failure never strands users, files or settings.
  const admin = adminClient();
  const failures: string[] = [];
  const step = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  await step("restore company settings", async () => {
    check(
      "restore company settings",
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
          logo_dark_file_id: saved.logo_dark_file_id,
          icon_file_id: saved.icon_file_id,
          sign_in_image_file_id: saved.sign_in_image_file_id,
          notification_defaults: saved.notification_defaults ?? {},
          insurer_name: saved.insurer_name,
          insurer_policy_number: saved.insurer_policy_number,
          map_center_lat: saved.map_center_lat,
          map_center_lng: saved.map_center_lng,
          map_zoom: saved.map_zoom,
        })
        .eq("id", true),
    );
  });
  await step("restore financial settings", async () => {
    check("restore financial settings", await admin.from("company_financial_settings").update({ overhead_bps: savedOverhead }).eq("id", true));
  });
  await step("remove this run's identifiers", async () => {
    if (createdIdentifiers.length > 0) check("remove identifiers", await admin.from("company_identifiers").delete().in("id", createdIdentifiers));
  });
  await step("remove this run's labor rates", async () => {
    if (createdRates.length > 0) check("remove labor rates", await admin.from("labor_rates").delete().in("id", createdRates));
  });
  await step("remove files", () => removeFilesUploadedBy([owner.id]));
  await step("remove identities", () => disposeIdentities());
  if (failures.length > 0) throw new Error(`Cleanup failed:\n${failures.join("\n")}`);
});

/**
 * Records the crew rate this run's owner just added. The database stamps created_by (0012), so a row someone
 * else made with the same role, date and amount can never be mistaken for this run's.
 */
async function trackCrewRate(effectiveFrom: string, cents: number): Promise<void> {
  const rows = await adminClient()
    .from("labor_rates")
    .select("id")
    .eq("created_by", owner.id)
    .eq("role", "crew")
    .eq("effective_from", effectiveFrom)
    .eq("rate_cents_per_hour", cents);
  check("read this run's labor rate", rows);
  expect(rows.data).toHaveLength(1);
  for (const row of rows.data ?? []) createdRates.push(row.id);
}

async function expectNoBrokenText(page: Page) {
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/\bnull\b|\bundefined\b|\bNaN\b/);
}

test("unset settings read Not set yet and no page shows null, undefined or NaN", async ({ page }) => {
  await adminClient()
    .from("company_settings")
    .update({
      dba: null,
      contract_boilerplate: null,
      warranty_terms: null,
      payment_terms: null,
      deposit_rules: null,
      insurer_name: null,
      insurer_policy_number: null,
    })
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
  await expect(page.getByTestId("field-insurer-name")).toContainText("Not set yet");
  await expect(page.getByTestId("field-insurer-policy-number")).toContainText("Not set yet");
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

test("crew opening any settings page are sent to their Today page", async ({ page }) => {
  await signInThroughUi(page, crew);
  for (const path of SETTINGS_PAGES) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/field$/);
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
  const label = `E2E License ${RUN}`;
  await page.getByLabel("Label").fill(label);
  await page.getByLabel("Number or value").fill("E2E-12345");
  await page.getByLabel("Show on documents").check();
  await page.getByRole("button", { name: "Add identifier" }).click();
  await expect(page.getByText("Identifier added.")).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: label });
  await expect(row).toContainText("E2E-12345");
  const added = await adminClient().from("company_identifiers").select("id").eq("label", label).eq("created_by", owner.id);
  check("read this run's identifier", added);
  createdIdentifiers.push(...(added.data ?? []).map((r) => r.id));
  expect(createdIdentifiers).toHaveLength(1);
  await row.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: label })).toHaveCount(0);
});

test("removing an identifier that is already gone says so instead of reporting success", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/settings/identifiers");
  const response = await page.request.post("/office/settings/identifiers", {
    form: { intent: "remove", id: randomUUID() },
  });
  expect(response.status()).toBe(409);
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
  await expect(page.getByText("Rate added.")).toBeVisible();
  const started = page.getByRole("row").filter({ hasText: "$98.76" });
  await expect(started).toBeVisible();
  await trackCrewRate("2020-01-01", 9876);
  await expect(started.getByRole("button", { name: "Remove" })).toHaveCount(0);
});

test("a started labor rate cannot be removed, even by a direct request", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/settings/labor-rates");
  const id = createdRates[0];
  expect(id).toBeDefined();
  const response = await page.request.post("/office/settings/labor-rates", { form: { intent: "remove", id: id ?? "" } });
  expect(response.status()).toBe(409);
  const still = await adminClient().from("labor_rates").select("id").eq("id", id ?? "");
  check("read the started rate", still);
  expect(still.data).toHaveLength(1);
});

test("the owner removes a labor rate that has not started", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/settings/labor-rates");
  await page.getByLabel("Role").selectOption("crew");
  await page.getByLabel("Hourly rate ($)").fill("87.65");
  await page.getByLabel("Starts on").fill("2199-01-01");
  await page.getByRole("button", { name: "Add rate" }).click();
  await expect(page.getByText("Rate added.")).toBeVisible();
  const upcoming = page.getByRole("row").filter({ hasText: "$87.65" });
  await expect(upcoming).toBeVisible();
  await trackCrewRate("2199-01-01", 8765);
  await upcoming.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Rate removed.")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "$87.65" })).toHaveCount(0);
});

// Phase 4 spec §6: the contract template is sections, each optionally initialled; a save is a new frozen version.
// Versions this test saves are deleted again with the secret key (allowed while no contract uses them).
async function latestTemplateNumber(): Promise<number> {
  const { data, error } = await adminClient().from("contract_template_versions").select("number").order("number", { ascending: false }).limit(1);
  if (error !== null) throw error;
  return data[0]?.number ?? 0;
}

test("owner edits sections and marks Initial here", async ({ page }) => {
  const before = await latestTemplateNumber();
  const run = randomUUID().slice(0, 6);
  let cleanup: Error | null = null;
  try {
    await signInThroughUi(page, owner);
    await page.goto("/office/settings/terms");
    const template = page.getByRole("region", { name: "Contract template", exact: true });
    // Start from one section, however many the installation's own template has.
    await expect(template.getByLabel("Section 1 title")).toBeEnabled();
    const extra = template.getByRole("button", { name: "Remove section 2" });
    while ((await extra.count()) > 0) await extra.click();
    await template.getByLabel("Section 1 title").fill(`Scope of work ${run}`);
    await template.getByLabel("Section 1 text").fill("What we build, as listed above.");
    await template.getByRole("button", { name: "Add section" }).click();
    await template.getByLabel("Section 2 title").fill("Changes to the work");
    await template.getByLabel("Section 2 text").fill("Changes are made by signed change order.");
    await template.getByLabel("Initial here, section 2").check();
    await template.getByRole("button", { name: "Move section 2 up" }).click();
    await expect(template.getByLabel("Section 1 title")).toHaveValue("Changes to the work");
    await template.getByRole("button", { name: `Save as version ${String(before + 1)}` }).click();
    await expect(template.getByRole("status")).toHaveText(`Contract template saved as version ${String(before + 1)}.`);
    const { data } = await adminClient().from("contract_template_versions").select("sections").eq("number", before + 1).single();
    expect((data?.sections as unknown[] | undefined)?.slice(0, 2)).toMatchObject([
      { title: "Changes to the work", text: "Changes are made by signed change order.", initial: true },
      { title: `Scope of work ${run}`, text: "What we build, as listed above.", initial: false },
    ]);
    await expect(template).toContainText(`Version ${String(before + 1)} · saved`);

    await page.context().clearCookies();
    await signInThroughUi(page, office);
    await page.goto("/office/settings/terms");
    const read = page.getByRole("region", { name: "Contract template", exact: true });
    await expect(read.getByRole("heading", { name: /1 · Changes to the work/ })).toContainText("Initial here");
    await expect(read.getByRole("button", { name: /Save as version/ })).toHaveCount(0);
  } finally {
    const { error } = await adminClient().from("contract_template_versions").delete().gt("number", before);
    if (error !== null) cleanup = new Error(`remove this test's template versions: ${error.message}`);
  }
  if (cleanup !== null) throw cleanup;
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
  // Only the switch under test is cleared: an empty default means on, so clearing them all emailed the real people here.
  const defaults = saved.notification_defaults;
  const others = Object.fromEntries(Object.entries(defaults !== null && typeof defaults === "object" && !Array.isArray(defaults) ? defaults : {}).filter(([kind]) => kind !== "job_assigned"));
  check("clear defaults", await adminClient().from("company_settings").update({ notification_defaults: others }).eq("id", true));
  await signInThroughUi(page, owner);
  await page.goto("/office/settings/notifications");
  await page.getByRole("switch", { name: /when i'm added to a job: email/i }).click();
  await page.getByRole("button", { name: "Save defaults" }).click();
  await expect(page.getByText("Notification defaults saved.")).toBeVisible();
  const stored = await adminClient().from("company_settings").select("notification_defaults").single();
  check("read defaults", stored);
  expect(stored.data?.notification_defaults).toMatchObject({ job_assigned: { inApp: true, email: false } });
});

test("the owner records the insurer and policy number, and office sees them read-only", async ({ page, browser }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/settings");
  await page.getByLabel("Insurer", { exact: true }).fill(`E2E Mutual ${RUN}`);
  await page.getByLabel("Policy number", { exact: true }).fill(`E2E-POL-${RUN}`);
  await page.getByRole("button", { name: "Save company profile" }).click();
  await expect(page.getByText("Company profile saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Insurer", { exact: true })).toHaveValue(`E2E Mutual ${RUN}`);
  await expect(page.getByLabel("Policy number", { exact: true })).toHaveValue(`E2E-POL-${RUN}`);

  const officeContext = await browser.newContext();
  const officePage = await officeContext.newPage();
  await signInThroughUi(officePage, office);
  await officePage.goto("/office/settings");
  await expect(officePage.getByTestId("field-insurer-name")).toContainText(`E2E Mutual ${RUN}`);
  await expect(officePage.getByTestId("field-insurer-policy-number")).toContainText(`E2E-POL-${RUN}`);
  await officeContext.close();
});

test("the owner uploads a company logo", async ({ page }) => {
  const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#C8A878" } }).png().toBuffer();
  await signInThroughUi(page, owner);
  await page.goto("/office/settings");
  await page.getByLabel("Company logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Upload logo", exact: true }).click();
  // An upload makes several storage and database round trips; on the dev server it can pass 5 seconds.
  await expect(page.getByText("Logo saved.")).toBeVisible({ timeout: 15_000 });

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
  await expectImageLoaded(page.getByRole("img", { name: "Company logo" }));
  const src = await page.getByRole("img", { name: "Company logo" }).getAttribute("src");
  const served = await page.request.get(src ?? "");
  expect(served.ok()).toBe(true);
  const meta = await sharp(await served.body()).metadata();
  expect(meta.exif).toBeUndefined();
  expect(meta.xmp).toBeUndefined();
});

test("a logo over the size limit is refused with a message and nothing changes", async ({ page }) => {
  const before = await adminClient().from("company_settings").select("logo_file_id").single();
  check("read logo", before);
  await signInThroughUi(page, owner);
  await page.goto("/office/settings");
  await page
    .getByLabel("Company logo")
    .setInputFiles({ name: "huge.png", mimeType: "image/png", buffer: Buffer.alloc(LOGO_MAX_BYTES + 1, 1) });
  await page.getByRole("button", { name: "Upload logo", exact: true }).click();
  await expect(page.getByText(`Logos can be up to ${LOGO_MAX_LABEL}.`)).toBeVisible();
  const after = await adminClient().from("company_settings").select("logo_file_id").single();
  check("read logo", after);
  expect(after.data?.logo_file_id).toBe(before.data?.logo_file_id);
});

for (const art of [
  { label: "Logo on dark backgrounds", button: "Upload logo for dark backgrounds", saved: "Logo for dark backgrounds saved.", column: "logo_dark_file_id" },
  { label: "App icon", button: "Upload app icon", saved: "App icon saved.", column: "icon_file_id" },
  { label: "Sign-in picture", button: "Upload sign-in picture", saved: "Sign-in picture saved.", column: "sign_in_image_file_id" },
] as const) {
  test(`the owner uploads the ${art.label.toLowerCase()} and sees it`, async ({ page }) => {
    const png = await sharp({ create: { width: 64, height: 64, channels: 4, background: "#C8A878" } }).png().toBuffer();
    await signInThroughUi(page, owner);
    await page.goto("/office/settings");
    await page.getByLabel(art.label, { exact: true }).setInputFiles({ name: "art.png", mimeType: "image/png", buffer: png });
    await page.getByRole("button", { name: art.button }).click();
    await expect(page.getByText(art.saved)).toBeVisible({ timeout: 15_000 });
    const row = await adminClient().from("company_settings").select("logo_dark_file_id, icon_file_id, sign_in_image_file_id").single();
    check("read brand art", row);
    const fileId = row.data?.[art.column] ?? null;
    expect(fileId).not.toBeNull();
    const preview = page.getByRole("img", { name: art.label, exact: true });
    await expect(preview).toBeVisible();
    await expectImageLoaded(preview);
  });
}

test("on a phone the settings sections show their sideways scroll bar before any scrolling (9 Dec 2026)", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
  await signInThroughUi(page, owner);
  await page.goto("/office/settings");
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  const bar = page.locator("[data-scroll-indicator]");
  const thumb = bar.locator("[data-scroll-thumb]");
  await expect(bar).toBeVisible();
  const track = await bar.boundingBox();
  const atStart = await thumb.boundingBox();
  expect(track).not.toBeNull();
  expect(atStart).not.toBeNull();
  if (track === null || atStart === null) return;
  // The thumb shows the share in view, so there is visibly more to the right.
  expect(atStart.width).toBeLessThan(track.width - 8);
  expect(Math.abs(atStart.x - track.x)).toBeLessThan(2);
  await sections.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await expect.poll(async () => (await thumb.boundingBox())?.x ?? 0).toBeGreaterThan(atStart.x + 8);
});

test("office sees the brand art but no upload controls", async ({ page }) => {
  await signInThroughUi(page, office);
  await page.goto("/office/settings");
  await expect(page.getByRole("heading", { name: "Brand art" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Upload / })).toHaveCount(0);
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

// 9 Dec 2026: the map picker is browser-only; the server must not try to render it. React Router waits for the
// whole page for crawlers (a render error there becomes a 500) and streams it for browsers (React then patches the
// failed part with an $RX(...) client-render script, or marks it <!--$!-->).
test("the settings page renders on the server without falling back to the browser", async ({ page }) => {
  await signInThroughUi(page, owner);
  const whole = await page.request.get("/office/settings", { headers: { "User-Agent": "Googlebot/2.1 (+http://www.google.com/bot.html)" } });
  expect(whole.status()).toBe(200);
  const streamed = await page.request.get("/office/settings", {
    headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" },
  });
  expect(streamed.status()).toBe(200);
  const html = await streamed.text();
  expect(html).toContain("Map location");
  expect(html).not.toContain("<!--$!-->");
  expect(html).not.toContain("$RX(");
});
