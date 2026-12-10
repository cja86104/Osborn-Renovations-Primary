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
    await page.goto("/auth/sign-in?method=password");
    await page.getByLabel("Email", { exact: true }).fill(identity.email);
    await page.getByLabel("Password", { exact: true }).fill(identity.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Homeowners and trade partners sign in with an email link.")).toBeVisible();
    await page.goto("/office");
    await expect(page).toHaveURL(/\/auth\/sign-in/);
  });
}

test("the sign-in page leads with the email link, as in the locked mockup", async ({ page }) => {
  await page.goto("/auth/sign-in");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  await expect(page.getByText("For homeowners, trade partners, and staff.")).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
});

test("Staff password sign-in opens the password form, and back again", async ({ page }) => {
  await page.goto("/auth/sign-in");
  await page.getByRole("link", { name: /Staff password sign-in/ }).click();
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Use an email link instead" }).click();
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
});

test("staff can show the password they typed and hide it again (9 Dec 2026)", async ({ page }) => {
  await page.goto("/auth/sign-in?method=password");
  const field = page.getByLabel("Password", { exact: true });
  await field.fill("typed-secret");
  await expect(field).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(field).toHaveAttribute("type", "text");
  await expect(field).toHaveValue("typed-secret");
  const hide = page.getByRole("button", { name: "Hide password" });
  await expect(hide).toHaveAttribute("aria-pressed", "true");
  await hide.click();
  await expect(field).toHaveAttribute("type", "password");
  await expect(page.getByRole("button", { name: "Show password" })).toHaveAttribute("aria-pressed", "false");
});

test("an expired link explains itself above the form", async ({ page }) => {
  await page.goto("/auth/sign-in?reason=link-expired");
  await expect(page.getByText("That sign-in link has expired or was already used.")).toBeVisible();
});

test("asking for a link always answers the same way", async ({ page }) => {
  await page.goto("/auth/sign-in");
  await page.getByLabel("Email address").fill("nobody-here@example.test");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText("If that address has an account, a sign-in link is on its way.")).toBeVisible();
});

test("the sign-in page shows no broken image when no picture is uploaded", async ({ page }) => {
  await page.goto("/auth/sign-in");
  const broken = await page.locator("img").evaluateAll((imgs) =>
    imgs.filter((img) => img instanceof HTMLImageElement && img.complete && img.naturalWidth === 0).length,
  );
  expect(broken).toBe(0);
});

// Mockup fidelity pass (9 Dec 2026): on phones the wordmark has its own navy band above the picture.
test("on a phone the wordmark sits above the sign-in picture, not on it", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
  await page.goto("/auth/sign-in");
  const picture = page.locator("[data-sign-in-picture]");
  test.skip((await picture.count()) === 0, "this installation has no sign-in picture uploaded");
  const mark = await page.locator("[data-wordmark]").first().boundingBox();
  const pic = await picture.boundingBox();
  expect((mark?.y ?? 0) + (mark?.height ?? 0)).toBeLessThanOrEqual(pic?.y ?? 0);
});
