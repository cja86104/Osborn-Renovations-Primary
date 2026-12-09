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
