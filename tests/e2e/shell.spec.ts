import { expect, test } from "@playwright/test";
import { ensureCompanySettings } from "../integration/support/company";
import {
  addMemberAsFixture,
  createIdentity,
  createJob,
  disposeIdentities,
  type TestIdentity,
} from "../integration/support/identities";
import { signInThroughUi } from "./support/auth";

let owner: TestIdentity;
let crew: TestIdentity;

test.beforeAll(async () => {
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner", displayName: "Olivia Owner" });
  crew = await createIdentity({ role: "crew", displayName: "Carl Crew" });
  await addMemberAsFixture(await createJob("Shell Test Kitchen"), crew.id);
});

test.afterAll(async () => {
  await disposeIdentities();
});

const mainNav = (page: import("@playwright/test").Page) => page.getByRole("navigation", { name: "Main" });

test("crew see only Home and Notifications", async ({ page }) => {
  await signInThroughUi(page, crew);
  const links = mainNav(page).getByRole("link");
  await expect(links).toHaveCount(2);
  await expect(links.nth(0)).toHaveText(/Home/);
  await expect(links.nth(1)).toHaveText(/Notifications/);
});

test("crew see the job they were added to on their home page", async ({ page }) => {
  await signInThroughUi(page, crew);
  await expect(page.getByText("Shell Test Kitchen")).toBeVisible();
});

test("the unread marker clears after opening notifications", async ({ page }) => {
  await signInThroughUi(page, crew);
  const notifications = mainNav(page).getByRole("link", { name: /Notifications/ });
  await expect(notifications).toHaveAccessibleName(/New/);
  await notifications.click();
  await expect(page.getByText("You were added to Shell Test Kitchen")).toBeVisible();
  await mainNav(page).getByRole("link", { name: /Home/ }).click();
  await expect(mainNav(page).getByRole("link", { name: /Notifications/ })).toHaveAccessibleName("Notifications");
});

test("the owner sees Settings", async ({ page }) => {
  await signInThroughUi(page, owner);
  await expect(mainNav(page).getByRole("link", { name: "Settings" })).toBeVisible();
});

test("signing out returns to the sign-in page and protects the office", async ({ page }) => {
  await signInThroughUi(page, crew);
  await page.goto("/office/account");
  await page.getByRole("button", { name: "Sign out" }).last().click();
  await expect(page).toHaveURL(/\/auth\/sign-in/);
  await page.goto("/office");
  await expect(page).toHaveURL(/\/auth\/sign-in\?next=%2Foffice/);
});
