import { expect, test } from "@playwright/test";
import { ensureCompanySettings, setTestMapView } from "../integration/support/company";
import { addMemberAsFixture, createIdentity, createJob, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import { signInThroughUi } from "./support/auth";

let owner: TestIdentity;
let crew: TestIdentity;

const CARLISLE = { lat: 40.2015, lng: -77.1889, zoom: 11 };
const OVERLAY = /No active jobs yet|Active jobs appear on the map once they have an address\./;

test.beforeAll(async () => {
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner", displayName: "Map Owner" });
  crew = await createIdentity({ role: "crew", displayName: "Map Crew" });
  await addMemberAsFixture(await createJob("Map Test Job"), crew.id);
});

test.afterAll(async () => {
  await setTestMapView(null);
  await disposeIdentities();
});

const jobMap = (page: import("@playwright/test").Page) => page.getByRole("region", { name: "Job map" });

test("without a map location the stage says so", async ({ page }) => {
  await setTestMapView(null);
  await signInThroughUi(page, owner);
  await expect(jobMap(page)).toContainText("Map location not set yet");
  await expect(jobMap(page)).toContainText(OVERLAY);
});

test("with a map location the map draws and credits OpenStreetMap", async ({ page }) => {
  await setTestMapView(CARLISLE);
  await signInThroughUi(page, owner);
  await expect(jobMap(page).locator("canvas").first()).toBeVisible({ timeout: 15_000 });
  await expect(jobMap(page)).toContainText(/OpenStreetMap/);
});

test("a device without WebGL gets the fallback", async ({ page }) => {
  await setTestMapView(CARLISLE);
  await page.addInitScript(() => {
    // Make WebGL unavailable, as on a device without it; other canvas contexts keep working.
    type GetContext = (this: HTMLCanvasElement, contextId: string, options?: unknown) => RenderingContext | null;
    const native = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext")?.value as GetContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      writable: true,
      value: function (this: HTMLCanvasElement, contextId: string, options?: unknown) {
        if (contextId === "webgl" || contextId === "webgl2") return null;
        return native.call(this, contextId, options);
      },
    });
  });
  await signInThroughUi(page, owner);
  await expect(jobMap(page)).toContainText("This device can't show the 3D map.");
});

test("the stage survives the map tiles being unreachable", async ({ page }) => {
  await setTestMapView(CARLISLE);
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.route("https://tiles.openfreemap.org/**", (route) => route.abort());
  await signInThroughUi(page, owner);
  await expect(jobMap(page)).toContainText(OVERLAY);
  await page.waitForTimeout(2_000);
  expect(pageErrors).toEqual([]);
});

test("crew never see the job map", async ({ page }) => {
  await signInThroughUi(page, crew);
  await expect(page.getByText("Map Test Job")).toBeVisible();
  await expect(jobMap(page)).toHaveCount(0);
});
