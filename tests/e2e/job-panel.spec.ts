// The job panel (Task 11, spec 2026-12-09 §5.2, approved layout B): details, edit with address and pin,
// people on the job, delete. Fixtures are made without a signed-in person, so nobody is notified.
import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import type { MapView } from "~/lib/map/map-view";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings, setTestMapView } from "../integration/support/company";
import {
  addMemberAsFixture,
  createIdentity,
  createJob,
  createSubCompany,
  disposeIdentities,
  jobSite,
  signInAs,
  type TestIdentity,
} from "../integration/support/identities";
import {
  createLeadFixture,
  createTemplateFixture,
  disposeLeads,
  disposeTemplates,
  estimateWithVersionFixture,
} from "../integration/support/leads";
// (the address lookup tests below call the live US Census service)
import { signIn, signInThroughUi } from "./support/auth";

const RUN = Math.random().toString(36).slice(2, 8);
const CARLISLE = { lat: 40.2015, lng: -77.1889, zoom: 11 };
let savedView: MapView | null = null;

let owner: TestIdentity;
let office: TestIdentity;
let crew: TestIdentity;
let staffedJob: string;
let emptyJob: string;
let editJob: string;
let detailsJob: string;
let removeJob: string;
let pinnedJob: string;
let oldPinJob: string;
let dragJob: string;
let unknownJob: string;
let staleJob: string;
let redragJob: string;
let lateJob: string;
let lookupCompany: string;
let lookupSub: TestIdentity;
let lookupHomeowner: TestIdentity;

// Real addresses for the live US Census lookup (spec 2026-12-10), with the points Census gave for them on 10 Dec 2026.
// Winchester is far from the test company's map location (Carlisle), so a pin left at the map's opening center fails.
const WINCHESTER_COLUMNS = { address_line1: "100 N Loudoun St", city: "Winchester", region: "VA", postal_code: "22601" };
const WINCHESTER_POINT = { lat: 39.184682, lng: -78.165321 };
const HIGH_ST_POINT = { lat: 40.201506, lng: -77.190309 };

async function savedPin(id: string) {
  const { site_lat, site_lng, site_pin_source } = await jobSite(id);
  return { site_lat, site_lng, site_pin_source };
}

function expectNear(pin: { site_lat: number | null; site_lng: number | null }, point: { lat: number; lng: number }): void {
  expect(Math.abs((pin.site_lat ?? 0) - point.lat)).toBeLessThan(0.01);
  expect(Math.abs((pin.site_lng ?? 0) - point.lng)).toBeLessThan(0.01);
}

const PIN_AT = /^Pin at .+\. Drag the map if it's off\.$/;

test.beforeAll(async () => {
  await ensureCompanySettings();
  const { data } = await adminClient().from("company_settings").select("map_center_lat, map_center_lng, map_zoom").single();
  if (data !== null && data.map_center_lat !== null && data.map_center_lng !== null && data.map_zoom !== null) {
    savedView = { lat: data.map_center_lat, lng: data.map_center_lng, zoom: data.map_zoom };
  }
  await setTestMapView(CARLISLE);
  owner = await createIdentity({ role: "owner", displayName: `Panel Owner ${RUN}` });
  office = await createIdentity({ role: "office", displayName: `Panel Office ${RUN}` });
  crew = await createIdentity({ role: "crew", displayName: `Panel Crew ${RUN}` });
  const tile = await createSubCompany(`Removed Tile ${RUN}`, "Tile");
  await createIdentity({ role: "sub", subCompanyId: tile, displayName: `Removed Sub ${RUN}` });
  const removed = await adminClient().from("sub_companies").update({ status: "removed" }).eq("id", tile).select("id");
  if (removed.error !== null || removed.data.length !== 1) throw new Error("could not mark the fixture company removed");
  staffedJob = await createJob(`Panel Kitchen ${RUN}`, { status: "in_progress", city: "Carlisle", region: "PA" });
  await addMemberAsFixture(staffedJob, crew.id);
  emptyJob = await createJob(`Panel Empty ${RUN}`);
  editJob = await createJob(`Panel Edit ${RUN}`);
  detailsJob = await createJob(`Panel Details ${RUN}`);
  const details = await adminClient().from("jobs").update({ work_details: "Gut the hall bath" }).eq("id", detailsJob).select("id");
  const notes = await adminClient().from("job_crew_notes").insert({ job_id: detailsJob, body: "Lockbox 4417" }).select("job_id");
  if (details.error !== null || details.data.length !== 1 || notes.error !== null || notes.data.length !== 1)
    throw new Error("could not set the fixture job's work details and crew notes");
  removeJob = await createJob(`Panel Remove ${RUN}`);
  await addMemberAsFixture(removeJob, crew.id);
  // Placed by hand (0021), so a rename keeps it (spec 2026-12-10 §4 rule 2).
  pinnedJob = await createJob(`Panel Pinned ${RUN}`, { site_lat: 40.1498, site_lng: -77.1283, site_pin_source: "hand" });
  // Chris's bug, 10 Dec: a Virginia address with a pin saved before 10 Dec at Mt Holly Springs, PA (no recorded source).
  oldPinJob = await createJob(`Panel Old Pin ${RUN}`, { ...WINCHESTER_COLUMNS, site_lat: 40.1187, site_lng: -77.1891 });
  dragJob = await createJob(`Panel Drag ${RUN}`, WINCHESTER_COLUMNS);
  redragJob = await createJob(`Panel Redrag ${RUN}`, WINCHESTER_COLUMNS);
  lateJob = await createJob(`Panel Late ${RUN}`, WINCHESTER_COLUMNS);
  unknownJob = await createJob(`Panel Unknown ${RUN}`);
  staleJob = await createJob(`Panel Stale ${RUN}`, WINCHESTER_COLUMNS);
  lookupCompany = await createSubCompany(`Lookup Plumbing ${RUN}`, "Plumbing");
  lookupSub = await createIdentity({ role: "sub", subCompanyId: lookupCompany, displayName: `Lookup Sub ${RUN}` });
  lookupHomeowner = await createIdentity({ role: "homeowner", displayName: `Lookup Homeowner ${RUN}` });
});

test.afterAll(async () => {
  const failures: string[] = [];
  for (const [name, run] of [
    ["restore map view", () => setTestMapView(savedView)],
    // A won lead with an estimate: its job goes with the lead, its customer through the owner's delete_customer (0035).
    ["dispose leads", () => disposeLeads(owner)],
    ["dispose templates", () => disposeTemplates()],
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

const panel = (page: Page) => page.locator("section[aria-labelledby]").filter({ has: page.getByRole("heading", { level: 1 }) }).last();

/**
 * Pans the small map with the keyboard. A found address rebuilds the map at its new start, and a key pressed as that
 * happens goes nowhere (seen once on the iPhone run, 26 Dec 2026), so an unanswered press is made again.
 */
async function nudgePin(page: Page): Promise<void> {
  await expect(async () => {
    await page.getByRole("region", { name: "Job pin picker" }).locator(".leaflet-container").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.locator('input[name="pin_source"]')).toHaveValue("hand", { timeout: 1_500 });
  }).toPass({ timeout: 15_000 });
}

test("the panel shows the job's details and people", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${staffedJob}`);
  await expect(page.getByRole("heading", { level: 1, name: `Panel Kitchen ${RUN}` })).toBeVisible();
  await expect(panel(page)).toContainText("In progress");
  await expect(panel(page)).toContainText("Carlisle, PA");
  await expect(panel(page)).toContainText(`Panel Crew ${RUN}`);
});

test("Edit waits until the page runs in the browser, so an early tap is never lost", async ({ page }) => {
  await signInThroughUi(page, owner);
  // The page as the server sends it, before any of its code has run.
  const html = await (await page.request.get(`/office/jobs/${editJob}`)).text();
  expect(html).toMatch(/<button[^>]* disabled=""[^>]*>Edit<\/button>/);
  await page.goto(`/office/jobs/${editJob}`);
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeEnabled();
});

test("editing the address and pin saves and reads back", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${editJob}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Street address").fill("100 N Loudoun St");
  await page.getByLabel("City or town").fill("Winchester");
  await page.getByLabel("State").fill("VA");
  await page.getByLabel("ZIP").fill("22601");
  await page.getByLabel("Put this job on the map").check();
  // Spec 2026-12-10: the pin is looked up from the address (live US Census lookup), never the map's opening center.
  await expect(panel(page).getByText(PIN_AT)).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(panel(page)).toContainText("Job saved.");
  await expect(panel(page)).toContainText("100 N Loudoun St, Winchester, VA 22601");
  await expect(panel(page)).toContainText("Pin on the map");
  const saved = await jobSite(editJob);
  expect({ city: saved.city, postal_code: saved.postal_code }).toEqual({ city: "Winchester", postal_code: "22601" });
  const pin = await savedPin(editJob);
  expect(pin.site_pin_source).toBe("address");
  expectNear(pin, WINCHESTER_POINT);
});

// Spec 2026-12-13: emptying crew notes removes them; work details stay as edited.
test("work details and crew notes edit on the panel, and an emptied box reads Not set yet", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${detailsJob}`);
  await expect(page.getByTestId("field-job-work-details")).toContainText("Gut the hall bath");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Work details").fill("Gut the hall bath and the closet");
  await page.getByLabel("Crew notes").fill("   ");
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(panel(page)).toContainText("Job saved.");
  await expect(page.getByTestId("field-job-work-details")).toContainText("Gut the hall bath and the closet");
  await expect(page.getByTestId("field-job-crew-notes")).toContainText("Not set yet");
  const { data } = await adminClient().from("job_crew_notes").select("job_id").eq("job_id", detailsJob);
  expect(data ?? []).toHaveLength(0);
});

test("an old pin far from its address moves to the address when the form opens and on save (Chris, 10 Dec)", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${oldPinJob}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(panel(page).getByText(PIN_AT)).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(panel(page)).toContainText("Job saved.");
  const pin = await savedPin(oldPinJob);
  expect(pin.site_pin_source).toBe("address");
  expectNear(pin, WINCHESTER_POINT);
});

test("the address answer shows without reloading the page's data", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${lateJob}`);
  const reloads: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "GET" && new URL(request.url()).pathname === `/office/jobs/${lateJob}.data`) reloads.push(request.url());
  });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Put this job on the map").check();
  await expect(panel(page).getByText(PIN_AT)).toBeVisible({ timeout: 15_000 });
  expect(reloads).toEqual([]);
});

test("an address answer that arrives after the person moved the map doesn't take their pin away (review 4)", async ({ page }) => {
  // Hold the small map's lookup until the person has moved the map.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  // React Router fetchers post to `<route>.data` (seen in the 10 Dec trace: /api/geocode.data).
  await page.route("**/api/geocode*", async (route) => {
    await held;
    await route.continue();
  });
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${lateJob}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Put this job on the map").check();
  await expect(panel(page).getByText("Finding the address on the map…")).toBeVisible();
  await nudgePin(page);
  const placed = await page.locator('input[name="lat"]').inputValue();
  const answered = page.waitForResponse("**/api/geocode*");
  release();
  await answered;
  await expect(panel(page).getByRole("status").filter({ hasText: "Pin placed by hand." })).toBeVisible();
  await expect(page.locator('input[name="pin_source"]')).toHaveValue("hand");
  await expect(page.locator('input[name="lat"]')).toHaveValue(placed);
});

test("changing the address after dragging gives up the hand pin, even when Save is pressed straight away (review 1)", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${redragJob}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Put this job on the map").check();
  await expect(panel(page).getByText(PIN_AT)).toBeVisible({ timeout: 15_000 });
  await nudgePin(page);
  await page.getByLabel("Street address").fill("50 W High St");
  await page.getByLabel("City or town").fill("Carlisle");
  await page.getByLabel("State").fill("PA");
  await page.getByLabel("ZIP").fill("17013");
  await expect(page.locator('input[name="pin_source"]')).toHaveValue("");
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(panel(page)).toContainText("Job saved.", { timeout: 15_000 });
  const pin = await savedPin(redragJob);
  expect(pin.site_pin_source).toBe("address");
  expectNear(pin, HIGH_ST_POINT);
});

test("a pin moved by hand is saved as the person's, and a rename keeps it", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${dragJob}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Put this job on the map").check();
  await expect(panel(page).getByText(PIN_AT)).toBeVisible({ timeout: 15_000 });
  // Pan the small map with the keyboard (works the same on the phone and desktop runs).
  await nudgePin(page);
  const placed = { lat: Number(await page.locator('input[name="lat"]').inputValue()), lng: Number(await page.locator('input[name="lng"]').inputValue()) };
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(panel(page)).toContainText("Job saved.");
  expect(await savedPin(dragJob)).toEqual({ site_lat: placed.lat, site_lng: placed.lng, site_pin_source: "hand" });

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Job name").fill(`Panel Drag Renamed ${RUN}`);
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(panel(page)).toContainText("Job saved.");
  expect(await savedPin(dragJob)).toEqual({ site_lat: placed.lat, site_lng: placed.lng, site_pin_source: "hand" });
});

test("Edit pressed right after a save keeps the pin that was just saved", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${staleJob}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Put this job on the map").check();
  await expect(panel(page).getByText(PIN_AT)).toBeVisible({ timeout: 15_000 });
  // The save answers at once; the page's reload after it is slow (seen on Osborn Testing, 26 Dec 2026).
  await page.route(`**/office/jobs/${staleJob}.data*`, async (route) => {
    if (route.request().method() === "GET") await new Promise((resolve) => setTimeout(resolve, 2_000));
    await route.continue();
  });
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(panel(page)).toContainText("Job saved.");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByLabel("Put this job on the map")).toBeChecked();
  await page.getByLabel("Job name").fill(`Panel Stale Renamed ${RUN}`);
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Panel Stale Renamed ${RUN}` })).toBeVisible({ timeout: 15_000 });
  const pin = await savedPin(staleJob);
  expect(pin.site_pin_source).toBe("address");
  expectNear(pin, WINCHESTER_POINT);
});

test("an address the lookup can't find saves the job without a pin and says so", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${unknownJob}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Put this job on the map").check();
  await page.getByLabel("Street address").fill("1 Zzyzx Qqqq Ln");
  await page.getByLabel("City or town").fill("Carlisle");
  await page.getByLabel("State").fill("PA");
  await page.getByLabel("ZIP").fill("17013");
  await page.getByLabel("ZIP").press("Tab");
  await expect(panel(page)).toContainText("We couldn't find that address on the map. Check it, or drag the map to place the pin.", {
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(panel(page)).toContainText(
    "Saved. We couldn't find that address on the map. Check it, or drag the map to place the pin.",
  );
  expect(await savedPin(unknownJob)).toEqual({ site_lat: null, site_lng: null, site_pin_source: null });
});

test("only owner and office can use the address lookup: crew, trade partners and homeowners are refused", async ({ browser }) => {
  for (const person of [crew, lookupSub, lookupHomeowner]) {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await signIn(page, person);
      const response = await page.request.post("/api/geocode", { form: { address_line1: "50 W High St", postal_code: "17013" } });
      expect(response.status(), person.role).toBe(403);
    } finally {
      await context.close();
    }
  }
});

test("the 'saved without a pin' note from New projects shows only while the job has no pin (review 9)", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${staffedJob}?pin=not_found`);
  await expect(panel(page)).toContainText("Saved. We couldn't find that address on the map.");
  await page.goto(`/office/jobs/${pinnedJob}?pin=not_found`);
  // The page also has the screen-reader "Command Center" heading: name the job's own heading.
  await expect(page.getByRole("heading", { level: 1, name: /^Panel Pinned / })).toBeVisible();
  await expect(panel(page)).not.toContainText("couldn't find that address");
  await page.goto(`/office/jobs/${staffedJob}?pin=<script>`);
  await expect(page.getByRole("heading", { level: 1, name: `Panel Kitchen ${RUN}` })).toBeVisible();
  await expect(panel(page)).not.toContainText("Saved.");
});

test("removing a crew member hides the job from them on reload", async ({ page, browser }) => {
  const crewContext = await browser.newContext();
  const crewPage = await crewContext.newPage();
  try {
    await signIn(crewPage, crew);
    await expect(crewPage.getByText(`Panel Remove ${RUN}`)).toBeVisible();
    await signInThroughUi(page, owner);
    await page.goto(`/office/jobs/${removeJob}`);
    await page.getByRole("button", { name: `Take Panel Crew ${RUN} off this job` }).click();
    await expect(panel(page)).toContainText("Taken off the job.");
    await crewPage.reload();
    await expect(crewPage.getByText(`Panel Remove ${RUN}`)).toHaveCount(0);
  } finally {
    await crewContext.close();
  }
});

test("a person at a removed company is not offered", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${emptyJob}`);
  const picker = page.getByLabel("Add someone to this job");
  await expect(picker).toBeVisible();
  await expect(picker.locator("option", { hasText: `Removed Sub ${RUN}` })).toHaveCount(0);
});

test("Delete is not offered once someone has been on the job", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${staffedJob}`);
  await expect(page.getByRole("heading", { level: 1, name: `Panel Kitchen ${RUN}` })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete job" })).toHaveCount(0);
});

test("office deletes an empty pre-construction job", async ({ page }) => {
  await signInThroughUi(page, office);
  await page.goto(`/office/jobs/${emptyJob}`);
  await page.getByRole("button", { name: "Delete job" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete job" }).click();
  await expect(page).toHaveURL(/\/office$/);
  const { data } = await adminClient().from("jobs").select("id").eq("id", emptyJob);
  expect(data).toEqual([]);
});

test('a job that no longer exists says "This job no longer exists."', async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${randomUUID()}`);
  await expect(page.getByRole("heading", { level: 1, name: "This job no longer exists." })).toBeVisible();
});

test("Escape and × close the panel back to the map", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${staffedJob}`);
  // Focus moves to the heading once the page runs in the browser; Escape works from then on.
  await expect(page.getByRole("heading", { level: 1, name: `Panel Kitchen ${RUN}` })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/office$/);
  await page.goto(`/office/jobs/${staffedJob}`);
  await page.getByRole("link", { name: "Close job" }).click();
  await expect(page).toHaveURL(/\/office$/);
  await expect(page.getByRole("region", { name: "Job map" })).toBeVisible();
});

// ── Review fixes (Task 9) ──
test("saving before the pin map loads keeps the job's pin", async ({ page }) => {
  // The pin picker's code never arrives (a slow phone, or a failed download).
  await page.route("**/MapPicker.client*", (route) => route.abort());
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${pinnedJob}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(panel(page)).toContainText("The map couldn't load. The job keeps its current pin");
  await page.getByLabel("Job name").fill(`Panel Pinned Renamed ${RUN}`);
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(panel(page)).toContainText("Job saved.");
  const { data } = await adminClient().from("jobs").select("name").eq("id", pinnedJob).single();
  const site = await jobSite(pinnedJob);
  expect({ name: data?.name, site_lat: site.site_lat, site_lng: site.site_lng }).toEqual({
    name: `Panel Pinned Renamed ${RUN}`,
    site_lat: 40.1498,
    site_lng: -77.1283,
  });
});

test("Move pin opens the edit form", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${pinnedJob}`);
  await page.getByRole("button", { name: "Move pin" }).click();
  await expect(page.getByLabel("Put this job on the map")).toBeChecked();
  await expect(page.getByRole("button", { name: "Save job" })).toBeVisible();
});

test("the pin map on a job that already has a pin is drawn once and stays put", async ({ page }) => {
  // Chris, 10 Dec 2026: on the phone this map never settled. Each render handed the picker a new start object, so it
  // was torn down and rebuilt over and over. Mark the map's inner pane, then check the same pane is still there.
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${pinnedJob}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const picker = page.getByRole("region", { name: "Job pin picker" });
  const pane = picker.locator(".leaflet-map-pane");
  await expect(pane).toHaveCount(1, { timeout: 15_000 });
  await pane.evaluate((el) => {
    el.setAttribute("data-probe", "first");
  });
  // A rebuilt map replaces the pane within a frame or two; 1.5 s covers many rebuilds on a slow runner.
  await page.waitForTimeout(1500);
  await expect(picker.locator('.leaflet-map-pane[data-probe="first"]')).toHaveCount(1);
  await expect(page.locator('input[name="lat"]')).toHaveValue("40.1498");
  await expect(page.locator('input[name="lng"]')).toHaveValue("-77.1283");
  // Its pin was placed by hand (0021), and the line says so (review 10).
  await expect(panel(page).getByRole("status").filter({ hasText: "Pin placed by hand." })).toBeVisible();
});

test("Escape in the Delete dialog closes only the dialog", async ({ page }) => {
  const job = await createJob(`Panel Escape ${RUN}`);
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${job}`);
  await page.getByRole("button", { name: "Delete job" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/office/jobs/${job}$`));
  await expect(page.getByRole("heading", { level: 1, name: `Panel Escape ${RUN}` })).toBeVisible();
});

test("a delete refused because the job is already gone says so inside the dialog", async ({ page }) => {
  const job = await createJob(`Panel Gone ${RUN}`);
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${job}`);
  await page.getByRole("button", { name: "Delete job" }).click();
  // Someone else deletes it while the dialog is open.
  const gone = await adminClient().from("jobs").delete().eq("id", job).select("id");
  expect(gone.data).toHaveLength(1);
  await page.getByRole("dialog").getByRole("button", { name: "Delete job" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("This job no longer exists.");
});

test("after Win the job panel shows the estimate read-only", async ({ page }) => {
  const { leadId } = await createLeadFixture({ name: `Panel Estimate Lowe ${RUN}`, ownerId: office.id, description: "Porch" });
  const templateId = await createTemplateFixture(`Porch basic ${RUN}`, 1_000_000);
  await estimateWithVersionFixture(office, leadId, templateId);
  const won = await (await signInAs(office)).rpc("win_lead", { p_lead: leadId, p_job_name: `Panel Porch ${RUN}` });
  if (won.error !== null) throw new Error(won.error.message);

  await signInThroughUi(page, office);
  await page.goto(`/office/jobs/${won.data}`);
  const card = page.getByRole("region", { name: "Estimate" });
  await expect(card).toContainText("Read-only");
  await expect(card).toContainText("Version 1");
  await expect(card).toContainText("$12,500.00");
  await expect(card).toContainText("Cost $10,000.00 · margin 20.0%");
  await expect(card.getByRole("button")).toHaveCount(0);
  await card.getByRole("link", { name: "View estimate" }).click();
  await expect(page).toHaveURL(new RegExp(`/office/leads/${leadId}/estimate\\?version=`));
  await expect(page.getByText("Version 1 · read-only").filter({ visible: true })).toBeVisible();
});

// Phase 4 spec §5: a job made before customers were required gets Add customer on its panel.
test("an older job gets Add customer", async ({ page }) => {
  const older = await createJob(`Panel Older ${RUN}`);
  await signInThroughUi(page, office);
  await page.goto(`/office/jobs/${older}`);
  const card = page.getByRole("region", { name: "Customer", exact: true });
  await expect(card).toContainText("No customer on this job yet.");
  await card.getByRole("button", { name: "Add customer" }).click();
  await card.getByLabel("New customer").check();
  await card.getByLabel("Name", { exact: true }).fill(`Pat Lee ${RUN}`);
  await card.getByLabel("Email", { exact: true }).fill(`pat-${RUN}@example.test`);
  await card.getByRole("button", { name: "Save customer" }).click();
  await expect(card).toContainText(`Pat Lee ${RUN}`);
  await expect(card).toContainText(`pat-${RUN}@example.test`);
  const { data } = await adminClient().from("jobs").select("customer:customers(display_name)").eq("id", older).single();
  expect(data?.customer).toEqual({ display_name: `Pat Lee ${RUN}` });
});
