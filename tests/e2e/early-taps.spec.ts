// Early taps (29 Dec 2026): a button that acts through the page's code waits until the page runs, so none is lost; a
// choice made before then is kept. The same rule is checked piece by piece in tests/unit/page-running.test.ts.
import { expect, test } from "@playwright/test";
import { ensureCompanySettings } from "../integration/support/company";
import { createIdentity, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import { signInThroughUi } from "./support/auth";

const RUN = crypto.randomUUID().slice(0, 8);
let owner: TestIdentity;

test.beforeAll(async () => {
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner", displayName: `Early Owner ${RUN}` });
});

test.afterAll(async () => {
  await disposeIdentities();
});

test("Invite someone and Add company wait for the page, then open their forms", async ({ page }) => {
  await signInThroughUi(page, owner);
  for (const [path, button, opened] of [
    ["/office/people", "Invite someone", "Role"],
    ["/office/trade-partners", "Add company", "Company name"],
  ] as const) {
    // The page as the server sends it, before any of its code has run.
    const html = await (await page.request.get(path)).text();
    expect(html).toMatch(new RegExp(`<button[^>]* disabled=""[^>]*>${button}</button>`));
    await page.goto(path);
    await page.getByRole("button", { name: button }).click();
    await expect(page.getByLabel(opened, { exact: true })).toBeVisible();
  }
});

test("how they heard, chosen before the page runs, is kept on New lead", async ({ page }) => {
  await signInThroughUi(page, owner);
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() === "script") await held;
    await route.continue();
  });
  await page.goto("/office/leads/new", { waitUntil: "commit" });
  await expect(page.getByRole("button", { name: "Save lead" })).toBeVisible();
  await page.getByRole("radio", { name: "Website" }).check();
  release();
  // Referred by belongs to Referral, so it goes once the page has read the choice.
  await expect(page.getByLabel("Referred by")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole("radio", { name: "Website" })).toBeChecked();
});
