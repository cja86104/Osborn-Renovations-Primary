import { expect, test } from "@playwright/test";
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

let sub: TestIdentity;
let idleSub: TestIdentity;

test.beforeAll(async () => {
  await ensureCompanySettings();
  const plumbing = await createSubCompany("Sub Home Plumbing", "Plumbing");
  const idle = await createSubCompany("Sub Home Idle", "Electrical");
  sub = await createIdentity({ role: "sub", displayName: "Sam Sub", subCompanyId: plumbing });
  idleSub = await createIdentity({ role: "sub", displayName: "Ivy Idle", subCompanyId: idle });
  await addMemberAsFixture(await createJob("Sub Home Maple Street"), sub.id);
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

test("a trade partner with no jobs is told the office will add them", async ({ page }) => {
  await signIn(page, idleSub);
  await expect(page.getByText("No jobs yet. The office will add you to a job here.")).toBeVisible();
});
