import { expect, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import {
  addMemberAsFixture,
  createIdentity,
  createJob,
  disposeIdentities,
  setCrewNotes,
  type TestIdentity,
} from "../integration/support/identities";
import { signIn } from "./support/auth";
import { classBorderColor, tokenColor } from "./support/style";

let lead: TestIdentity;
let crew: TestIdentity;
let loneCrew: TestIdentity;

test.beforeAll(async () => {
  await ensureCompanySettings();
  lead = await createIdentity({ role: "crew_lead", displayName: "Lena Lead" });
  crew = await createIdentity({ role: "crew", displayName: "Carl Crew" });
  loneCrew = await createIdentity({ role: "crew", displayName: "Lou Alone" });
  await adminClient().from("profile_contacts").update({ phone: "717-555-0199" }).eq("profile_id", lead.id);
  const job = await createJob("Field Maple Street", { work_details: "Gut and retile the hall bath" });
  await setCrewNotes(job, "Lockbox 4417");
  await addMemberAsFixture(job, lead.id);
  await addMemberAsFixture(job, crew.id);
  await addMemberAsFixture(await createJob("Field No Lead Job"), loneCrew.id);
});

test.afterAll(async () => {
  await disposeIdentities();
});

test("crew see Today, the date and their job with the crew lead's phone", async ({ page }) => {
  await signIn(page, crew);
  await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
  await expect(page.getByText(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), [A-Z][a-z]+ \d{1,2}$/)).toBeVisible();
  const card = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: "Field Maple Street" }) });
  await expect(card).toContainText("Pre-construction");
  await expect(card.getByRole("link", { name: /Lena Lead/ })).toHaveAttribute("href", "tel:7175550199");
});

// Spec 2026-12-13: crew read the job's work details and crew notes on their card.
test("crew see the job's work details and crew notes", async ({ page }) => {
  await signIn(page, crew);
  const card = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: "Field Maple Street" }) });
  await expect(card).toContainText("Work details");
  await expect(card).toContainText("Gut and retile the hall bath");
  await expect(card).toContainText("Crew notes");
  await expect(card).toContainText("Lockbox 4417");
});

test("a job with neither shows no empty headings", async ({ page }) => {
  await signIn(page, loneCrew);
  const card = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: "Field No Lead Job" }) });
  await expect(card).toBeVisible();
  await expect(card).not.toContainText("Work details");
  await expect(card).not.toContainText("Crew notes");
});

test("the crew lead sees their card without a phone line for themselves", async ({ page }) => {
  await signIn(page, lead);
  const card = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: "Field Maple Street" }) });
  await expect(card).toBeVisible();
  await expect(card.getByRole("link", { name: /tel|Lena/ })).toHaveCount(0);
});

test("a job with no crew lead shows no phone line and no 'null'", async ({ page }) => {
  await signIn(page, loneCrew);
  const card = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: "Field No Lead Job" }) });
  await expect(card).toBeVisible();
  await expect(card.getByRole("link")).toHaveCount(0);
  expect(await page.locator("main").innerText()).not.toMatch(/\bnull\b|\bundefined\b/);
});

test("on a wide screen the field uses a side rail, not a stretched bottom bar", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "desktop layout only");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, crew);
  const nav = page.getByRole("navigation", { name: "Main" });
  const box = await nav.boundingBox();
  expect(box?.width ?? 2000).toBeLessThan(200);
  // The rail starts below the title bar and the page does not scroll when it has nothing more to show.
  const banner = await page.getByRole("banner").boundingBox();
  expect(box?.y ?? 0).toBeGreaterThanOrEqual((banner?.y ?? 0) + (banner?.height ?? 0) - 1);
  const overflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("crew account menu rows are at least 48px tall on a phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
  await signIn(page, crew);
  await page.getByRole("banner").getByRole("button", { name: /account menu/i }).click();
  for (const item of await page.getByRole("menuitem").all()) {
    const box = await item.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
  }
});

test("crew sign out from the account menu", async ({ page }) => {
  await signIn(page, crew);
  await page.getByRole("banner").getByRole("button", { name: /account menu/i }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/auth\/sign-in/);
});

// Mockup fidelity pass (9 Dec 2026): thin tan card border, tan active tab, readable wordmark. Cards are navy like the
// title bar since Chris's change the same night (the cream card read too light).
test("the job card has a thin tan border as drawn", async ({ page }) => {
  await signIn(page, crew);
  const card = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: "Field Maple Street" }) });
  const border = await card.evaluate((el) => ({ width: getComputedStyle(el).borderTopWidth, color: getComputedStyle(el).borderTopColor }));
  expect(border.width).toBe("1px");
  expect(border.color).toBe(await classBorderColor(card, "border-accent/70"));
});

test("the active tab is underlined in the accent color with a plain label", async ({ page }) => {
  await signIn(page, crew);
  const nav = page.getByRole("navigation", { name: "Main" });
  const label = nav.getByText("Today", { exact: true });
  const style = await label.evaluate((el) => {
    const s = getComputedStyle(el);
    return { width: s.borderBottomWidth, color: s.borderBottomColor, transform: s.textTransform };
  });
  expect(style.width).toBe("2px");
  expect(style.color).toBe(await tokenColor(nav, "--color-accent"));
  expect(style.transform).toBe("none");
});

test("on desktop the field wordmark is at least 40px tall", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "desktop layout only");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, crew);
  const banner = page.getByRole("banner");
  const mark = await banner.locator("[data-wordmark]").first().boundingBox();
  expect(mark?.height ?? 0).toBeGreaterThanOrEqual(40);
});

test("the job card is the title bar's navy", async ({ page }) => {
  await signIn(page, crew);
  const card = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: "Field Maple Street" }) });
  const cardColor = await card.evaluate((el) => getComputedStyle(el).backgroundColor);
  const barColor = await page.getByRole("banner").evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(cardColor).toBe(barColor);
});

test("the 'added to a job' notification opens that job's card", async ({ page }) => {
  // addMemberAsFixture raised "You were added to Field Maple Street" (0020: link /field?job=<id>).
  const { data } = await adminClient()
    .from("notifications")
    .select("link_path")
    .eq("recipient_id", crew.id)
    .eq("kind", "job_assigned")
    .like("title", "%Field Maple Street%")
    .single();
  expect(data?.link_path).toMatch(/^\/field\?job=[0-9a-f-]{36}$/);
  await signIn(page, crew);
  await page.goto(data?.link_path ?? "/field");
  const card = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: "Field Maple Street" }) });
  await expect(card).toHaveAttribute("aria-current", "true");
});
