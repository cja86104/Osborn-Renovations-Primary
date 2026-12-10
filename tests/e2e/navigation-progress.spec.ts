import { expect, test } from "@playwright/test";
import { createIdentity, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import { signInThroughUi } from "./support/auth";

// 10 Dec 2026: on phones a tap waiting on the server looked like a tap that hadn't worked. A line along the top
// shows from the moment the tap reaches the server until the next screen arrives.

let crew: TestIdentity;

test.beforeAll(async () => {
  crew = await createIdentity({ role: "crew", displayName: "Progress Crew" });
});

test.afterAll(async () => {
  await disposeIdentities();
});

test("a tap that waits on the server shows the progress line until the next screen arrives", async ({ page }) => {
  await signInThroughUi(page, crew);
  await expect(page).toHaveURL(/\/field$/);
  const progress = page.getByRole("progressbar", { name: "Loading" });
  await expect(progress).toHaveCount(0);

  // Hold the next screen's data so the wait is long enough to see.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/field/notifications.data**", async (route) => {
    await held;
    await route.continue();
  });

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /Notifications/ }).click();
  await expect(progress).toBeVisible();
  release();
  await expect(page).toHaveURL(/\/field\/notifications$/);
  await expect(progress).toHaveCount(0);
});
