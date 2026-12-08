import { expect, type Page } from "@playwright/test";
import type { TestIdentity } from "../../integration/support/identities";

/** Signs in through the real sign-in page with the identity's password and waits for the office home. */
export async function signInThroughUi(page: Page, identity: TestIdentity): Promise<void> {
  await page.goto("/auth/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(identity.email);
  await page.getByLabel("Password").fill(identity.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/office$/);
}
