import { expect, test } from "@playwright/test";
import type { MapView } from "~/lib/map/map-view";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings, setTestMapView } from "../integration/support/company";
import { addMemberAsFixture, createIdentity, createJob, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import { signInThroughUi } from "./support/auth";

let owner: TestIdentity;
/** The installation's own map location, put back after the run (tests share Osborn Testing). */
let savedView: MapView | null = null;
let crew: TestIdentity;

const CARLISLE = { lat: 40.2015, lng: -77.1889, zoom: 11 };
/** A run-unique suffix so this file's jobs never collide with another run's or with real test data. */
const RUN = Math.random().toString(36).slice(2, 8);
const PINNED = { in_progress: `Pin Kitchen ${RUN}`, complete: `Pin Done ${RUN}`, warranty: `Pin Warranty ${RUN}` } as const;
const pinnedIds: Record<keyof typeof PINNED, string> = { in_progress: "", complete: "", warranty: "" };
/** The stage's empty-state line (Task 11): no pinned jobs at all, or none for the chosen filter. */
const OVERLAY = /Jobs appear on the map once they have a map pin\.|No jobs on the map for this filter\./;

test.beforeAll(async () => {
  await ensureCompanySettings();
  const { data } = await adminClient().from("company_settings").select("map_center_lat, map_center_lng, map_zoom").single();
  if (data !== null && data.map_center_lat !== null && data.map_center_lng !== null && data.map_zoom !== null) {
    savedView = { lat: data.map_center_lat, lng: data.map_center_lng, zoom: data.map_zoom };
  }
  owner = await createIdentity({ role: "owner", displayName: "Map Owner" });
  crew = await createIdentity({ role: "crew", displayName: "Map Crew" });
  await addMemberAsFixture(await createJob("Map Test Job"), crew.id);
  // Three pinned jobs around Carlisle (fixtures: no signed-in person, so nobody is notified).
  // Spread out like real jobs in nearby towns (Carlisle, Boiling Springs, Mechanicsburg) so callouts don't overlap.
  pinnedIds.in_progress = await createJob(PINNED.in_progress, { status: "in_progress", site_lat: 40.2412, site_lng: -77.2167 });
  pinnedIds.complete = await createJob(PINNED.complete, { status: "complete", site_lat: 40.2142, site_lng: -77.0086 });
  pinnedIds.warranty = await createJob(PINNED.warranty, { status: "warranty", site_lat: 40.1498, site_lng: -77.1283 });
});

test.afterAll(async () => {
  // Every step runs even if one fails, and all failures are reported (tests share Osborn Testing).
  const failures: string[] = [];
  for (const [name, run] of [
    ["restore map view", () => setTestMapView(savedView)],
    ["dispose identities", () => disposeIdentities()],
  ] as const) {
    try {
      await run();
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failures.length > 0) throw new Error(failures.join("; "));
});

const jobMap = (page: import("@playwright/test").Page) => page.getByRole("region", { name: "Job map" });

test("without a map location the stage says so", async ({ page }) => {
  await setTestMapView(null);
  await signInThroughUi(page, owner);
  await expect(jobMap(page)).toContainText("Map location not set yet");
  // Without a map there is nothing to filter.
  await expect(jobMap(page).getByRole("radiogroup", { name: "Show jobs" })).toHaveCount(0);
});

test("with a map location the map frames and credits OpenStreetMap", async ({ page }) => {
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
  await expect(jobMap(page).getByRole("radiogroup", { name: "Show jobs" })).toBeVisible();
  await page.waitForTimeout(2_000);
  expect(pageErrors).toEqual([]);
});

test("the map frames without relief when the terrain tiles are unreachable", async ({ page }) => {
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
  // The tan mile ruler from the mockup (0 · t/6 · t/3 · 2t/3 · t Miles), not MapLibre's white scale box.
  await expect(jobMap(page).getByRole("img", { name: /^Map scale: [\d.]+ (miles|feet)$/ })).toBeVisible();
  await expect(jobMap(page).locator(".maplibregl-ctrl-scale")).toHaveCount(0);
  // The credits stay visible on a dark strip, not MapLibre's light-grey box.
  const attribution = jobMap(page).locator(".maplibregl-ctrl-attrib");
  const red = await attribution.evaluate((el) => {
    const match = /\d+/.exec(getComputedStyle(el).backgroundColor);
    return match === null ? 255 : Number(match[0]);
  });
  expect(red).toBeLessThan(64);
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
  await expect(jobMap(page).getByRole("radiogroup", { name: "Show jobs" })).toBeVisible();
  await expect(page.locator("section.panel-cut h2", { hasText: /^Job Status$/ })).toBeVisible();
});


test("on a touch screen the map lets one finger scroll the page", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "touch device only");
  await setTestMapView(CARLISLE);
  await signInThroughUi(page, owner);
  await expect(jobMap(page).locator(".maplibregl-cooperative-gesture-screen")).toHaveCount(1, { timeout: 15_000 });
});

// ── Jobs on the map (Task 11, spec 2026-12-09 §5.1) ──
const callout = (page: import("@playwright/test").Page, name: string, status: string) =>
  jobMap(page).getByRole("button", { name: `${name}, ${status}` });

test("a job with a pin shows its callout and opens its panel", async ({ page }) => {
  await setTestMapView(CARLISLE);
  await signInThroughUi(page, owner);
  await jobMap(page).getByRole("radio", { name: /^All/ }).click();
  await expect(callout(page, PINNED.in_progress, "In progress")).toBeVisible({ timeout: 15_000 });
  await callout(page, PINNED.in_progress, "In progress").click();
  await expect(page).toHaveURL(new RegExp(`/office/jobs/${pinnedIds.in_progress}$`));
  await expect(page.getByRole("heading", { level: 1, name: PINNED.in_progress })).toBeVisible();
});

test("a complete job is not on the map", async ({ page }) => {
  await setTestMapView(CARLISLE);
  await signInThroughUi(page, owner);
  await jobMap(page).getByRole("radio", { name: /^All/ }).click();
  await expect(callout(page, PINNED.in_progress, "In progress")).toBeVisible({ timeout: 15_000 });
  await expect(jobMap(page).getByRole("button", { name: new RegExp(PINNED.complete) })).toHaveCount(0);
});

test("a filter with no jobs says so", async ({ page }) => {
  await setTestMapView(CARLISLE);
  await signInThroughUi(page, owner);
  const filters = jobMap(page).getByRole("radiogroup", { name: "Show jobs" });
  await expect(filters).toBeVisible();
  // Pick a filter whose count is 0 if there is one (Osborn Testing holds other jobs too); otherwise nothing to check.
  for (const name of ["Upcoming", "Active", "Warranty"]) {
    const chip = filters.getByRole("radio", { name: new RegExp(`^${name}`) });
    if (/\b0$/.test((await chip.textContent()) ?? "")) {
      await chip.click();
      await expect(jobMap(page)).toContainText(OVERLAY);
      break;
    }
  }
  await filters.getByRole("radio", { name: /^All/ }).click();
});

test("the warranty filter shows only warranty jobs and is remembered", async ({ page }) => {
  await setTestMapView(CARLISLE);
  await signInThroughUi(page, owner);
  const warranty = jobMap(page).getByRole("radio", { name: /^Warranty/ });
  await warranty.click();
  await expect(warranty).toHaveAttribute("aria-checked", "true");
  await expect(callout(page, PINNED.warranty, "Warranty")).toBeVisible({ timeout: 15_000 });
  await expect(jobMap(page).getByRole("button", { name: new RegExp(PINNED.in_progress) })).toHaveCount(0);
  await page.reload();
  await expect(jobMap(page).getByRole("radio", { name: /^Warranty/ })).toHaveAttribute("aria-checked", "true");
  await expect(callout(page, PINNED.warranty, "Warranty")).toBeVisible({ timeout: 15_000 });
  await jobMap(page).getByRole("radio", { name: /^All/ }).click();
});

test("the flat map shows the same jobs and opens one", async ({ page }) => {
  await setTestMapView(CARLISLE);
  await page.addInitScript(() => {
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
  await jobMap(page).getByRole("radio", { name: /^All/ }).click();
  await expect(callout(page, PINNED.warranty, "Warranty")).toBeVisible({ timeout: 15_000 });
  await expect(jobMap(page).getByRole("button", { name: new RegExp(PINNED.complete) })).toHaveCount(0);
  await callout(page, PINNED.warranty, "Warranty").click();
  await expect(page).toHaveURL(new RegExp(`/office/jobs/${pinnedIds.warranty}$`));
});

test("a recent job row opens its panel", async ({ page }) => {
  // Created right before signing in so it is among the newest jobs Recent Jobs lists, whatever else ran first.
  const recent = await createJob(`Recent Row ${RUN}`);
  await signInThroughUi(page, owner);
  await page.getByRole("link", { name: new RegExp(`Recent Row ${RUN}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/office/jobs/${recent}$`));
  await expect(page.getByRole("heading", { level: 1, name: `Recent Row ${RUN}` })).toBeVisible();
});

test("the 3D map stops redrawing while a job covers it, and starts again when the job closes", async ({ page }) => {
  await setTestMapView(CARLISLE);
  // Counts the frames the page asks the browser for: MapLibre asks for one per redraw.
  await page.addInitScript(() => {
    const counter = window as unknown as { frames: number };
    counter.frames = 0;
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      counter.frames++;
      return request(callback);
    };
  });
  const frames = () => page.evaluate(() => (window as unknown as { frames: number }).frames);
  /** Frames asked for in the next half second. */
  const drawing = async () => {
    const before = await frames();
    await page.waitForTimeout(500);
    return (await frames()) - before;
  };
  await signInThroughUi(page, owner);
  await expect(jobMap(page)).toHaveAttribute("data-beacon", "ready", { timeout: 10_000 });
  expect(await drawing()).toBeGreaterThan(0);
  await page.getByRole("link", { name: new RegExp(PINNED.in_progress) }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: PINNED.in_progress })).toBeVisible();
  // Tiles still arriving may draw a few more times; then it is still.
  await expect.poll(drawing, { timeout: 15_000 }).toBe(0);
  await page.getByRole("link", { name: "Close job" }).click();
  await expect.poll(drawing, { timeout: 10_000 }).toBeGreaterThan(0);
});
