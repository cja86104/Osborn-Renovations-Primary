// Screens for comparing with the locked mockups (docs/design/2026-12-08-locked-mockups). Not part of the normal
// run: npx playwright test --grep @signoff. Screenshots land in test-results/signoff/.
import { test } from "@playwright/test";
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

let savedView: MapView | null = null;
const people = new Map<string, TestIdentity>();
function person(role: string): TestIdentity {
  const identity = people.get(role);
  if (identity === undefined) throw new Error(`no test identity for ${role}`);
  return identity;
}

test.beforeAll(async () => {
  await ensureCompanySettings();
  const { data } = await adminClient().from("company_settings").select("map_center_lat, map_center_lng, map_zoom").single();
  if (data !== null && data.map_center_lat !== null && data.map_center_lng !== null && data.map_zoom !== null) {
    savedView = { lat: data.map_center_lat, lng: data.map_center_lng, zoom: data.map_zoom };
  }
  await setTestMapView({ lat: 40.2015, lng: -77.1889, zoom: 10 });
  const job = await createJob("Maple Street renovation");
  const plumbing = await createSubCompany("Sign-off Plumbing", "Plumbing");
  people.set("owner", await createIdentity({ role: "owner", displayName: "Olivia Owner" }));
  people.set("crew_lead", await createIdentity({ role: "crew_lead", displayName: "Lena Lead" }));
  people.set("sub", await createIdentity({ role: "sub", displayName: "Sam Sub", subCompanyId: plumbing }));
  people.set("homeowner", await createIdentity({ role: "homeowner", displayName: "Hana Home" }));
  for (const role of ["crew_lead", "sub", "homeowner"]) await addMemberAsFixture(job, person(role).id);
});

test.afterAll(async () => {
  await setTestMapView(savedView);
  await disposeIdentities();
});

test("@signoff sign-in", async ({ page }, testInfo) => {
  await page.goto("/auth/sign-in");
  await page.screenshot({ path: `test-results/signoff/${testInfo.project.name}-sign-in.png`, fullPage: true });
});

for (const role of ["owner", "homeowner", "sub", "crew_lead"] as const) {
  test(`@signoff ${role} home`, async ({ page }, testInfo) => {
    if (testInfo.project.name === "desktop-chromium") await page.setViewportSize({ width: 1440, height: 1000 });
    await signIn(page, person(role));
    await page.waitForTimeout(4_000);
    await page.screenshot({ path: `test-results/signoff/${testInfo.project.name}-${role}-home.png`, fullPage: true });
  });
}
