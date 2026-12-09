// Phones never scroll sideways (mockup fidelity pass, 9 Dec 2026). The sign-off screenshots showed the owner and
// homeowner homes 436-448px wide on a 393px screen: grids without a column template grew to fit long text.
import { expect, test } from "@playwright/test";
import type { MapView } from "~/lib/map/map-view";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings, setTestMapView } from "../integration/support/company";
import {
  addMemberAsFixture,
  createIdentity,
  createJob,
  createSubCompany,
  disposeIdentities,
  type TestIdentity,
} from "../integration/support/identities";
import { signIn } from "./support/auth";

const LONG_NAME = "Maple Street whole-house renovation and addition";
let savedView: MapView | null = null;
const people = new Map<string, TestIdentity>();
function person(role: string): TestIdentity {
  const identity = people.get(role);
  if (identity === undefined) throw new Error(`no test identity for ${role}`);
  return identity;
}

test.beforeAll(async () => {
  await ensureCompanySettings();
  // The owner's home draws the job map only when the installation has a map location (as in the sign-off run).
  const { data } = await adminClient().from("company_settings").select("map_center_lat, map_center_lng, map_zoom").single();
  if (data !== null && data.map_center_lat !== null && data.map_center_lng !== null && data.map_zoom !== null) {
    savedView = { lat: data.map_center_lat, lng: data.map_center_lng, zoom: data.map_zoom };
  }
  await setTestMapView({ lat: 40.2015, lng: -77.1889, zoom: 10 });
  const job = await createJob(LONG_NAME);
  const plumbing = await createSubCompany("Phone Width Plumbing", "Plumbing");
  people.set("owner", await createIdentity({ role: "owner", displayName: "Olivia Owner" }));
  people.set("homeowner", await createIdentity({ role: "homeowner", displayName: "Hana Home" }));
  people.set("sub", await createIdentity({ role: "sub", displayName: "Sam Sub", subCompanyId: plumbing }));
  people.set("crew_lead", await createIdentity({ role: "crew_lead", displayName: "Lena Lead" }));
  // Each membership raises "You were added to <job>", the long notification title that widened the grids.
  for (const role of ["homeowner", "sub", "crew_lead"]) await addMemberAsFixture(job, person(role).id);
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

for (const role of ["owner", "homeowner", "sub", "crew_lead"] as const) {
  test(`${role} home never scrolls sideways on a phone`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
    await signIn(page, person(role));
    await expect(page.locator("main")).toBeVisible();
    // The owner's job map loads after the page; the sideways scroll only showed once it had (sign-off, 9 Dec).
    if (role === "owner") await expect(page.getByRole("region", { name: "Job map" }).locator("canvas").first()).toBeVisible({ timeout: 15_000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test("a long job name wraps on the trade partner home", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
  await signIn(page, person("sub"));
  const heading = page.locator("section.panel-cut h2", { hasText: LONG_NAME });
  await expect(heading).toBeVisible();
  const cut = await heading.evaluate((el) => {
    const title = el.lastElementChild ?? el;
    return title.scrollWidth > title.clientWidth;
  });
  expect(cut).toBe(false);
});
