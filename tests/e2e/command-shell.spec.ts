import { expect, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { createIdentity, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import { signInThroughUi } from "./support/auth";

let owner: TestIdentity;
let crew: TestIdentity;
let originalDba: string | null = null;

test.beforeAll(async () => {
  await ensureCompanySettings();
  const { data } = await adminClient().from("company_settings").select("dba").single();
  originalDba = data?.dba ?? null;
  owner = await createIdentity({ role: "owner", displayName: "Olivia Owner" });
  crew = await createIdentity({ role: "crew", displayName: "Carl Crew" });
});

test.afterAll(async () => {
  await adminClient().from("company_settings").update({ dba: originalDba }).eq("id", true);
  await disposeIdentities();
});

test("owner gets the Command Center look", async ({ page }) => {
  await signInThroughUi(page, owner);
  await expect(page.locator('[data-theme="command"]')).toBeVisible();
});

test("the title bar clock shows the time without a hydration error", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") consoleErrors.push(msg.text());
  });
  await signInThroughUi(page, owner);
  await expect(page.getByRole("banner").locator("time").first()).toHaveText(/^\d{2}:\d{2}:\d{2}$/, { timeout: 3_000 });
  expect(consoleErrors.filter((t) => /Hydration|did not match/i.test(t))).toEqual([]);
});

test("a long company name never makes the phone title bar scroll sideways", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
  await adminClient()
    .from("company_settings")
    .update({ dba: "Osborn Renovations and Restoration Contractors of Cumberland County Pennsylvania" })
    .eq("id", true);
  await signInThroughUi(page, owner);
  const banner = page.getByRole("banner");
  await expect(banner).toBeVisible();
  const overflow = await banner.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await adminClient().from("company_settings").update({ dba: originalDba }).eq("id", true);
});

test("crew get the daylight look", async ({ page }) => {
  await signInThroughUi(page, crew);
  await expect(page.locator('[data-theme="daylight"]')).toBeVisible();
});

test("the page carries the company's brand colors", async ({ page }) => {
  const { data } = await adminClient().from("company_settings").select("brand_primary, brand_secondary").single();
  await signInThroughUi(page, owner);
  const vars = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return {
      primary: style.getPropertyValue("--brand-primary").trim(),
      secondary: style.getPropertyValue("--brand-secondary").trim(),
    };
  });
  expect(vars).toEqual({ primary: data?.brand_primary, secondary: data?.brand_secondary });
});

test("crew navigation targets are at least 48px tall on a phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
  await signInThroughUi(page, crew);
  const links = page.getByRole("navigation", { name: "Main" }).getByRole("link");
  await expect(links).toHaveCount(2);
  for (const link of await links.all()) {
    const box = await link.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
  }
});

test("the crew sign-out button is at least 48px tall on a phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
  await signInThroughUi(page, crew);
  await page.goto("/office/account");
  const box = await page.getByRole("button", { name: "Sign out" }).last().boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
});

test("the owner's notifications sit in a Command Center panel", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/notifications");
  await expect(page.locator("section.panel-cut h2").first()).toHaveText(/notifications/i);
});

test("the owner can sign out from the title bar", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.getByRole("banner").getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/auth\/sign-in/);
});

test("crew can sign out from the title bar", async ({ page }) => {
  await signInThroughUi(page, crew);
  const button = page.getByRole("banner").getByRole("button", { name: "Sign out" });
  const box = await button.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  await button.click();
  await expect(page).toHaveURL(/\/auth\/sign-in/);
});
