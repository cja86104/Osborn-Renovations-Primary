import { expect, test } from "@playwright/test";
import { ensureCompanySettings } from "../integration/support/company";
import { createIdentity, createSubCompany, disposeIdentities, type TestIdentity } from "../integration/support/identities";

let homeowner: TestIdentity;
let sub: TestIdentity;

test.beforeAll(async () => {
  await ensureCompanySettings();
  homeowner = await createIdentity({ role: "homeowner", displayName: "Hana Homeowner" });
  sub = await createIdentity({ role: "sub", displayName: "Sam Sub", subCompanyId: await createSubCompany("E2E Auth Plumbing", "Plumbing") });
});

test.afterAll(async () => {
  await disposeIdentities();
});

for (const who of ["homeowner", "sub"] as const) {
  test(`a ${who} with a password is sent to the email link instead`, async ({ page }) => {
    const identity = who === "homeowner" ? homeowner : sub;
    await page.goto("/auth/sign-in");
    await page.getByLabel("Email", { exact: true }).fill(identity.email);
    await page.getByLabel("Password").fill(identity.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Homeowners and trade partners sign in with an email link.")).toBeVisible();
    await page.goto("/office");
    await expect(page).toHaveURL(/\/auth\/sign-in/);
  });
}
