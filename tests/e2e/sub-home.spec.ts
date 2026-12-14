import { expect, test } from "@playwright/test";
import { ensureCompanySettings } from "../integration/support/company";
import {
  addMemberAsFixture,
  createIdentity,
  createJob,
  createSubCompany,
  disposeIdentities,
  setCrewNotes,
  type TestIdentity,
} from "../integration/support/identities";
import { signIn } from "./support/auth";

let sub: TestIdentity;
let idleSub: TestIdentity;

test.beforeAll(async () => {
  await ensureCompanySettings();
  const plumbing = await createSubCompany("Sub Home Plumbing", "Plumbing");
  const idle = await createSubCompany("Sub Home Idle", "Electrical");
  sub = await createIdentity({ role: "sub", displayName: "Sam Sub", subCompanyId: plumbing });
  idleSub = await createIdentity({ role: "sub", displayName: "Ivy Idle", subCompanyId: idle });
  await addMemberAsFixture(await createJob("Sub Home Maple Street"), sub.id);
  const detailed = await createJob("Sub Home Hall Bath", { work_details: "Gut and retile the hall bath" });
  await setCrewNotes(detailed, "Lockbox 4417");
  await addMemberAsFixture(detailed, sub.id);
});

test.afterAll(async () => {
  await disposeIdentities();
});

test("a trade partner sees their jobs, how to reach the office and their notifications", async ({ page }) => {
  await signIn(page, sub);
  await expect(page.getByRole("heading", { level: 1, name: "Your jobs" })).toBeVisible();
  const job = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: "Sub Home Maple Street" }) });
  await expect(job).toContainText("Pre-construction");
  await expect(page.locator("section.panel-cut h2", { hasText: "Contact the office" })).toBeVisible();
  await expect(page.locator("section.panel-cut h2", { hasText: /^Notifications$/ })).toBeVisible();
  expect(await page.locator("main").innerText()).not.toMatch(/\bnull\b|\bundefined\b/);
});

// Spec 2026-12-13: trade partners read the job's work details and crew notes; a job with neither keeps its line.
test("a trade partner sees the job's work details and crew notes", async ({ page }) => {
  await signIn(page, sub);
  const detailed = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: "Sub Home Hall Bath" }) });
  await expect(detailed).toContainText("Gut and retile the hall bath");
  await expect(detailed).toContainText("Lockbox 4417");
  await expect(detailed).not.toContainText("Your company is on this job.");
  const plain = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: "Sub Home Maple Street" }) });
  await expect(plain).toContainText("Your company is on this job.");
});

test("a trade partner with no jobs is told the office will add them", async ({ page }) => {
  await signIn(page, idleSub);
  await expect(page.getByText("No jobs yet. The office will add you to a job here.")).toBeVisible();
});

test("tapping 'You were added to …' opens that job (it used to go nowhere)", async ({ page }) => {
  await signIn(page, sub);
  await page.getByRole("link", { name: /You were added to Sub Home Maple Street/ }).click();
  await expect(page).toHaveURL(/\/sub\?job=[0-9a-f-]{36}$/);
  const job = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: "Sub Home Maple Street" }) });
  await expect(job).toHaveAttribute("aria-current", "true");
});

test("trade partners have Notifications in their bar, marked New when unread", async ({ page }) => {
  await signIn(page, sub);
  const tile = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /Notifications/ });
  await expect(tile).toContainText("New");
  await tile.click();
  await expect(page).toHaveURL(/\/sub\/notifications$/);
});
