import { expect, type Page } from "@playwright/test";
import { homePathFor } from "~/lib/auth/areas";
import { adminClient } from "../../integration/support/clients";
import type { TestIdentity } from "../../integration/support/identities";

/** Signing in is two server round trips (sign-in, then the home's data), each calling Supabase. */
const SIGN_IN_TIMEOUT_MS = 15_000;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Staff sign in through the real sign-in page with their password and land on their area's home. */
export async function signInThroughUi(page: Page, identity: TestIdentity): Promise<void> {
  await page.goto("/auth/sign-in?method=password");
  await page.getByLabel("Email", { exact: true }).fill(identity.email);
  await page.getByLabel("Password", { exact: true }).fill(identity.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`${escape(homePathFor(identity.role))}$`), { timeout: SIGN_IN_TIMEOUT_MS });
}

/**
 * Homeowners and subs sign in the way an emailed link does: an admin-generated magic link opened at the app's
 * callback (the only sign-in method their accounts accept, 0012). Lands on their area's home.
 */
export async function signInByEmailLinkUi(page: Page, identity: TestIdentity): Promise<void> {
  const link = await adminClient().auth.admin.generateLink({ type: "magiclink", email: identity.email });
  if (link.error !== null) throw new Error(`email link for ${identity.role}: ${link.error.message}`);
  const params = new URLSearchParams({ token_hash: link.data.properties.hashed_token, type: "magiclink" });
  await page.goto(`/auth/callback?${params.toString()}`);
  await expect(page).toHaveURL(new RegExp(`${escape(homePathFor(identity.role))}$`), { timeout: SIGN_IN_TIMEOUT_MS });
}

/** Signs in the way the role really does: password for staff, email link for homeowners and subs. */
export async function signIn(page: Page, identity: TestIdentity): Promise<void> {
  if (identity.role === "homeowner" || identity.role === "sub") await signInByEmailLinkUi(page, identity);
  else await signInThroughUi(page, identity);
}
