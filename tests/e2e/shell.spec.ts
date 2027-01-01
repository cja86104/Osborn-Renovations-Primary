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

test("crew see Today, Messages and Notifications in the bar and the rest in the account menu", async ({ page }) => {
  await signInThroughUi(page, crew);
  const links = mainNav(page).getByRole("link");
  await expect(links).toHaveCount(3);
  await expect(links.nth(0)).toHaveText(/Today/);
  await expect(links.nth(1)).toHaveText(/Messages/);
  await expect(links.nth(2)).toHaveText(/Notifications/);
  await page.getByRole("banner").getByRole("button", { name: /account menu/i }).click();
  await expect(page.getByRole("menuitem", { name: /Notifications/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Account" })).toBeVisible();
});

test("crew see the job they were added to on their home page", async ({ page }) => {
  await signInThroughUi(page, crew);
  await expect(page.getByText("Shell Test Kitchen")).toBeVisible();
});

test("the unread marker clears after opening notifications", async ({ page }) => {
  await signInThroughUi(page, crew);
  const menu = page.getByRole("banner").getByRole("button", { name: /account menu/i });
  await expect(menu).toHaveAccessibleName(/new notifications/);
  await menu.click();
  await page.getByRole("menuitem", { name: /Notifications/ }).click();
  await expect(page.getByText("You were added to Shell Test Kitchen")).toBeVisible();
  await mainNav(page).getByRole("link", { name: /Today/ }).click();
  await expect(page.getByRole("banner").getByRole("button", { name: /account menu/i })).not.toHaveAccessibleName(/new notifications/);
});

test("the owner reaches Settings: account menu on desktop, More on a phone", async ({ page }, testInfo) => {
  await signInThroughUi(page, owner);
  if (testInfo.project.name === "iphone-webkit") {
    await mainNav(page).getByRole("button", { name: "More" }).click();
    await expect(page.getByRole("dialog").getByRole("link", { name: "Settings" })).toBeVisible();
  } else {
    await page.getByRole("banner").getByRole("button", { name: /account menu/i }).click();
    await expect(page.getByRole("menuitem", { name: "Settings" })).toBeVisible();
  }
});

test("signing out returns to the sign-in page and protects the office", async ({ page }) => {
  await signInThroughUi(page, crew);
  await page.goto("/office/account");
  await page.getByRole("button", { name: "Sign out" }).last().click();
  await expect(page).toHaveURL(/\/auth\/sign-in/);
  await page.goto("/office");
  await expect(page).toHaveURL(/\/auth\/sign-in\?next=%2Foffice/);
});

test("the crew bar's Notifications tile says New until they are read (9 Dec 2026)", async ({ page }) => {
  // A fresh unread notification of its own (an earlier test in this file reads the beforeAll one).
  await addMemberAsFixture(await createJob("Shell Bar Notice Job"), crew.id);
  await signInThroughUi(page, crew);
  const tile = mainNav(page).getByRole("link", { name: /Notifications/ });
  await expect(tile).toContainText("New");
  await tile.click();
  await expect(page).toHaveURL(/\/field\/notifications$/);
  await expect(page.getByText(/You were added to Shell Bar Notice Job/)).toBeVisible();
  await mainNav(page).getByRole("link", { name: /Today/ }).click();
  await expect(mainNav(page).getByRole("link", { name: /Notifications/ })).not.toContainText("New");
});
