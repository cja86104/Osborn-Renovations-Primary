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
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  await signInThroughUi(page, owner);
  await expect(jobMap(page).locator("canvas").first()).toBeVisible({ timeout: 15_000 });
  await expect(jobMap(page)).toContainText(/OpenStreetMap/);
  await page.waitForTimeout(2_000);
  expect(consoleErrors.filter((t) => /worker/i.test(t))).toEqual([]);
});

test("a device without WebGL gets a flat map instead", async ({ page }) => {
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
  await expect(jobMap(page)).toContainText("Flat map: this device can't show 3D.");
  await expect(jobMap(page).locator(".leaflet-container canvas").first()).toBeVisible({ timeout: 15_000 });
  await expect(jobMap(page)).toContainText(/OpenStreetMap/);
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

test("the map draws without relief when the terrain tiles are unreachable", async ({ page }) => {
  await setTestMapView(CARLISLE);
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.route("https://s3.amazonaws.com/elevation-tiles-prod/**", (route) => route.abort());
  await signInThroughUi(page, owner);
  await expect(jobMap(page).locator("canvas").first()).toBeVisible({ timeout: 15_000 });
  await expect(jobMap(page)).toContainText(/OpenStreetMap/);
  await expect(jobMap(page).getByText("HQ", { exact: true })).toBeVisible();
  await page.waitForTimeout(2_000);
  expect(pageErrors).toEqual([]);
});

test("the map credits the terrain data and shows a mile scale", async ({ page }) => {
  await setTestMapView(CARLISLE);
  await signInThroughUi(page, owner);
  await expect(jobMap(page).locator("canvas").first()).toBeVisible({ timeout: 15_000 });
  await expect(jobMap(page)).toContainText(/Mapzen Terrain Tiles/);
  await expect(jobMap(page).locator(".maplibregl-ctrl-scale")).toContainText(/mi|ft/);
});

test("crew never see the job map", async ({ page }) => {
  await signInThroughUi(page, crew);
  await expect(page.getByText("Map Test Job")).toBeVisible();
  await expect(jobMap(page)).toHaveCount(0);
});

test("the 3D company beacon comes up on the map", async ({ page }) => {
  await setTestMapView(CARLISLE);
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await signInThroughUi(page, owner);
  await expect(jobMap(page)).toHaveAttribute("data-beacon", "ready", { timeout: 10_000 });
  expect(pageErrors).toEqual([]);
});

test("a map that fails to load leaves the rest of the home page working", async ({ page }) => {
  await setTestMapView(CARLISLE);
  await page.route("**/JobMap.client*", (route) => route.abort());
  await signInThroughUi(page, owner);
  await expect(jobMap(page)).toContainText("The map couldn't load.");
  await expect(jobMap(page)).toContainText(OVERLAY);
  await expect(page.locator("section.panel-cut h2", { hasText: /^Job Status$/ })).toBeVisible();
});


test("on a touch screen the map lets one finger scroll the page", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "touch device only");
  await setTestMapView(CARLISLE);
  await signInThroughUi(page, owner);
  await expect(jobMap(page).locator(".maplibregl-cooperative-gesture-screen")).toHaveCount(1, { timeout: 15_000 });
});
