import { expect, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import {
  addMemberAsFixture,
  createIdentity,
  createJob,
  createSubCompany,
  disposeIdentities,
  type TestIdentity,
} from "../integration/support/identities";
import { signIn } from "./support/auth";
import { tokenColor } from "./support/style";

let homeowner: TestIdentity;
let sub: TestIdentity;
let noTradeSub: TestIdentity;

test.beforeAll(async () => {
  await ensureCompanySettings();
  const job = await createJob("Portal Shell Kitchen");
  const plumbing = await createSubCompany("Portal Shell Plumbing", "Plumbing");
  const general = await createSubCompany("Portal Shell General", "General");
  await adminClient().from("sub_companies").update({ trade: null }).eq("id", general);
  homeowner = await createIdentity({ role: "homeowner", displayName: "Hana Home" });
  sub = await createIdentity({ role: "sub", displayName: "Sam Sub", subCompanyId: plumbing });
  noTradeSub = await createIdentity({ role: "sub", displayName: "Gus General", subCompanyId: general });
  for (const person of [homeowner, sub, noTradeSub]) await addMemberAsFixture(job, person.id);
});

test.afterAll(async () => {
  await disposeIdentities();
});

test("tapping the 'You were added' row on the homeowner home opens the notifications, not the same screen (Chris, 10 Dec)", async ({ page }) => {
  // addMemberAsFixture raised "You were added to Portal Shell Kitchen", linking to the project already on screen.
  await signIn(page, homeowner);
  const row = page.getByRole("link", { name: /You were added to Portal Shell Kitchen/ });
  await expect(row).toHaveAttribute("href", "/portal/notifications");
  await row.click();
  await expect(page).toHaveURL(/\/portal\/notifications$/);
  await expect(page.getByText("You were added to Portal Shell Kitchen").first()).toBeVisible();
});

test("the homeowner portal title bar says Homeowner portal and has the account circle", async ({ page }) => {
  await signIn(page, homeowner);
  const banner = page.getByRole("banner");
  await expect(banner.getByText("Homeowner portal", { exact: true })).toBeVisible();
  await expect(banner.getByRole("button", { name: /account menu/i })).toHaveText("HH");
  await expect(page.locator('[data-theme="command"]')).toBeVisible();
});

test("the trade partner portal shows the company's trade", async ({ page }) => {
  await signIn(page, sub);
  const banner = page.getByRole("banner");
  await expect(banner.getByText("Trade partner portal", { exact: true })).toBeVisible();
  await expect(banner.getByText("Plumbing", { exact: true })).toBeVisible();
});

test("a trade partner company with no trade shows no trade label and no 'null'", async ({ page }) => {
  await signIn(page, noTradeSub);
  const banner = page.getByRole("banner");
  await expect(banner.getByText("Trade partner portal", { exact: true })).toBeVisible();
  expect(await banner.innerText()).not.toMatch(/\bnull\b|\bundefined\b/);
});

test("the homeowner reaches notifications and signs out from the account menu", async ({ page }) => {
  await signIn(page, homeowner);
  await page.getByRole("banner").getByRole("button", { name: /account menu/i }).click();
  await page.getByRole("menuitem", { name: /Notifications/ }).click();
  await expect(page).toHaveURL(/\/portal\/notifications$/);
  await page.getByRole("banner").getByRole("button", { name: /account menu/i }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/auth\/sign-in/);
});

// Mockup fidelity pass (9 Dec 2026): frame, title bar layout and navigation labels.
test("the portal sits in a gold frame on desktop", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "desktop layout only");
  await signIn(page, homeowner);
  const frame = page.locator("[data-shell-frame]");
  await expect(frame).toBeVisible();
  const border = await frame.evaluate((el) => getComputedStyle(el).borderTopColor);
  expect(border).toBe(await tokenColor(frame, "--color-line-strong"));
  const box = await frame.boundingBox();
  expect(box?.x ?? 0).toBeGreaterThanOrEqual(8);
  expect(box?.y ?? 0).toBeGreaterThanOrEqual(8);
});

test("on desktop the portal wordmark sits at the left of the title bar", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "desktop layout only");
  await signIn(page, homeowner);
  const banner = page.getByRole("banner");
  const bar = await banner.boundingBox();
  const wordmark = banner.locator("[data-wordmark]").first();
  const mark = await wordmark.boundingBox();
  expect((mark?.x ?? 1000) - (bar?.x ?? 0)).toBeLessThanOrEqual(48);
  // A logo image must not be stretched across the bar (it would draw itself centred inside the wider box).
  const stretched = await wordmark.evaluate((el) =>
    el instanceof HTMLImageElement && el.naturalHeight > 0
      ? el.getBoundingClientRect().width > (el.naturalWidth / el.naturalHeight) * el.getBoundingClientRect().height + 2
      : false,
  );
  expect(stretched).toBe(false);
});

test("portal navigation labels are in the interface font, not HUD capitals", async ({ page }) => {
  await signIn(page, homeowner);
  const label = page.getByRole("navigation", { name: "Main" }).getByText("Home", { exact: true });
  const style = await label.evaluate((el) => ({ transform: getComputedStyle(el).textTransform, font: getComputedStyle(el).fontFamily }));
  expect(style.transform).toBe("none");
  expect(style.font).toMatch(/^"?Hanken Grotesk/);
});

test("on a phone the trade partner title bar shows the portal name in full and the trade below the wordmark", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
  await signIn(page, sub);
  const banner = page.getByRole("banner");
  const portal = banner.getByText("Trade partner portal", { exact: true });
  expect(await portal.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
  const mark = await banner.locator("[data-wordmark]").first().boundingBox();
  const trade = await banner.getByText("Plumbing", { exact: true }).boundingBox();
  expect(trade?.y ?? 0).toBeGreaterThanOrEqual((mark?.y ?? 0) + (mark?.height ?? 0));
});

test("the portal rail's focus ring sits inside the rail, not cut off", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "desktop layout only");
  await signIn(page, homeowner);
  const home = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Home" });
  await page.keyboard.press("Tab");
  await home.focus();
  expect(await home.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");
  expect(await home.evaluate((el) => getComputedStyle(el).outlineOffset)).toBe("-3px");
});
