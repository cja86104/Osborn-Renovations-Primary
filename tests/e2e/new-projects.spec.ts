// New projects (Task 11, spec 2026-12-09 §5.5): the rail tile, the New job form and the not-started list.
// Jobs created through the screen notify the other owners and office (0018), so each is tracked for cleanup,
// which also removes those notifications.
import { expect, type Page, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { createIdentity, createJob, disposeIdentities, jobSite, trackJob, type TestIdentity } from "../integration/support/identities";
import { signInThroughUi } from "./support/auth";

const RUN = Math.random().toString(36).slice(2, 8);
let owner: TestIdentity;
let secondOwner: TestIdentity;
let office: TestIdentity;

test.beforeAll(async () => {
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner", displayName: `Projects Owner ${RUN}` });
  secondOwner = await createIdentity({ role: "owner", displayName: `Projects Watcher ${RUN}` });
  office = await createIdentity({ role: "office", displayName: `Projects Office ${RUN}` });
  await createJob(`Scheduled Listed ${RUN}`, { status: "scheduled", city: "Camp Hill", region: "PA" });
  await createJob(`Started Not Listed ${RUN}`, { status: "in_progress" });
});

test.afterAll(async () => {
  // Jobs this run created through the screen are tracked even if a test stopped before tracking them.
  const { data, error } = await adminClient().from("jobs").select("id").ilike("name", `%${RUN}%`);
  const failures: string[] = [];
  if (error !== null) failures.push(`find this run's jobs: ${error.message}`);
  for (const row of data ?? []) trackJob(row.id);
  try {
    await disposeIdentities();
  } catch (e) {
    failures.push(`dispose identities: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (failures.length > 0) throw new Error(failures.join("; "));
});

/** Opens New projects the way the person would: the rail on desktop, the bar beside Home on a phone (10 Dec 2026). */
async function openNewProjects(page: Page, phone: boolean): Promise<void> {
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "New projects" }).click();
  if (phone) await expect(nav.getByRole("link", { name: "New projects" })).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveURL(/\/office\/projects$/);
  await expect(page.getByRole("heading", { level: 1, name: "New projects" })).toBeVisible();
}

/** The new job's id from the panel's address, recorded for cleanup. */
function trackFromUrl(page: Page): string {
  const id = /\/office\/jobs\/([0-9a-f-]{36})$/.exec(page.url())?.[1];
  if (id === undefined) throw new Error(`not on a job panel: ${page.url()}`);
  trackJob(id);
  return id;
}

test("New projects lists jobs not started yet, and nothing else", async ({ page }, testInfo) => {
  await signInThroughUi(page, owner);
  await openNewProjects(page, testInfo.project.name === "iphone-webkit");
  await expect(page.getByRole("link", { name: new RegExp(`Scheduled Listed ${RUN}`) })).toContainText("Camp Hill, PA");
  await expect(page.getByRole("link", { name: new RegExp(`Started Not Listed ${RUN}`) })).toHaveCount(0);
});

test("creating a job opens its panel and lists it under New projects", async ({ page }, testInfo) => {
  await signInThroughUi(page, owner);
  await openNewProjects(page, testInfo.project.name === "iphone-webkit");
  await page.getByRole("button", { name: "New job" }).click();
  await page.getByLabel("Job name").fill(`Created Bath ${RUN}`);
  await page.getByLabel("Status").selectOption("scheduled");
  await page.getByLabel("City or town").fill("Mechanicsburg");
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Created Bath ${RUN}` })).toBeVisible();
  const id = trackFromUrl(page);
  const { data } = await adminClient().from("jobs").select("status").eq("id", id).single();
  const site = await jobSite(id);
  expect({ status: data?.status, city: site.city, site_lat: site.site_lat }).toEqual({ status: "scheduled", city: "Mechanicsburg", site_lat: null });
  await page.goto("/office/projects");
  await expect(page.getByRole("link", { name: new RegExp(`Created Bath ${RUN}`) })).toBeVisible();
});

// Spec 2026-12-13: work details and crew notes are written on New job and shown on the new job's panel.
test("a new job keeps its work details and crew notes", async ({ page }, testInfo) => {
  await signInThroughUi(page, owner);
  await openNewProjects(page, testInfo.project.name === "iphone-webkit");
  await page.getByRole("button", { name: "New job" }).click();
  await page.getByLabel("Job name").fill(`Details Bath ${RUN}`);
  await page.getByLabel("Work details").fill("Gut and retile the hall bath\nNew tub");
  await page.getByLabel("Crew notes").fill("Lockbox 4417");
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Details Bath ${RUN}` })).toBeVisible();
  const id = trackFromUrl(page);
  await expect(page.getByTestId("field-job-work-details")).toContainText("Gut and retile the hall bath");
  await expect(page.getByTestId("field-job-crew-notes")).toContainText("Lockbox 4417");
  const { data } = await adminClient().from("jobs").select("work_details").eq("id", id).single();
  expect(data?.work_details).toBe("Gut and retile the hall bath\nNew tub");
});

// Spec 2026-12-10: the pin comes from the address (live US Census lookup), never from where the map happened to open.
// A Virginia address, far from the test company's map location (Carlisle), so a pin left at the map's opening center
// (Chris's Mt Holly Springs bug) can't pass. Census point for it, read 10 Dec 2026: 39.184682, -78.165321.
const WINCHESTER = { street: "100 N Loudoun St", city: "Winchester", state: "VA", zip: "22601", lat: 39.184682, lng: -78.165321 };

async function fillWinchester(page: Page): Promise<void> {
  await page.getByLabel("Street address").fill(WINCHESTER.street);
  await page.getByLabel("City or town").fill(WINCHESTER.city);
  await page.getByLabel("State").fill(WINCHESTER.state);
  await page.getByLabel("ZIP").fill(WINCHESTER.zip);
}

async function expectPinnedAtWinchester(id: string): Promise<void> {
  const data = await jobSite(id);
  expect(data.site_pin_source).toBe("address");
  expect(Math.abs((data.site_lat ?? 0) - WINCHESTER.lat)).toBeLessThan(0.01);
  expect(Math.abs((data.site_lng ?? 0) - WINCHESTER.lng)).toBeLessThan(0.01);
}

test("ticking 'Put this job on the map' pins a new job at its address, and the small map shows it first", async ({ page }) => {
  await signInThroughUi(page, office);
  await page.goto("/office/projects");
  await page.getByRole("button", { name: "New job" }).click();
  await page.getByLabel("Job name").fill(`Address Pin ${RUN}`);
  await fillWinchester(page);
  await page.getByLabel("Put this job on the map").check();
  await expect(page.getByText(/^Pin at .+\. Drag the map if it's off\.$/)).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Address Pin ${RUN}` })).toBeVisible();
  await expectPinnedAtWinchester(trackFromUrl(page));
});

test("the job is pinned at its address even when the small map never loads", async ({ page }) => {
  await page.route("**/MapPicker.client*", (route) => route.abort());
  await signInThroughUi(page, office);
  await page.goto("/office/projects");
  await page.getByRole("button", { name: "New job" }).click();
  await page.getByLabel("Job name").fill(`Address No Map ${RUN}`);
  await fillWinchester(page);
  await page.getByLabel("Put this job on the map").check();
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Address No Map ${RUN}` })).toBeVisible({ timeout: 15_000 });
  await expectPinnedAtWinchester(trackFromUrl(page));
});

test("a job without a pin is created and stays off the map", async ({ page }) => {
  await signInThroughUi(page, office);
  await page.goto("/office/projects");
  await page.getByRole("button", { name: "New job" }).click();
  await page.getByLabel("Job name").fill(`No Pin Yet ${RUN}`);
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `No Pin Yet ${RUN}` })).toBeVisible();
  trackFromUrl(page);
  await page.goto("/office");
  await expect(page.getByRole("region", { name: "Job map" }).getByRole("button", { name: new RegExp(`No Pin Yet ${RUN}`) })).toHaveCount(0);
});

test("a missing name shows a message and creates nothing", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/projects");
  await page.getByRole("button", { name: "New job" }).click();
  // Skip the browser's own required check to reach the server's.
  await page.getByLabel("Job name").evaluate((el) => {
    el.removeAttribute("required");
  });
  await page.getByLabel("Job name").fill("   ");
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("alert")).toHaveText("Give the job a name.");
  await expect(page).toHaveURL(/\/office\/projects$/);
});

test("the new job notifies the other owner, not the one who made it", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/projects");
  await page.getByRole("button", { name: "New job" }).click();
  await page.getByLabel("Job name").fill(`Notice Deck ${RUN}`);
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Notice Deck ${RUN}` })).toBeVisible();
  const id = trackFromUrl(page);
  const { data } = await adminClient().from("notifications").select("recipient_id, title, link_path").eq("entity_id", id).eq("kind", "job_created");
  const recipients = (data ?? []).map((n) => n.recipient_id);
  expect(recipients).toContain(secondOwner.id);
  expect(recipients).toContain(office.id);
  expect(recipients).not.toContain(owner.id);
  expect(data?.find((n) => n.recipient_id === secondOwner.id)).toMatchObject({ title: `New job: Notice Deck ${RUN}`, link_path: `/office/jobs/${id}` });
});
