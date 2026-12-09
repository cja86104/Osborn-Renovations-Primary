import { expect, test } from "@playwright/test";
import { homePathFor } from "~/lib/auth/areas";
import { ensureCompanySettings } from "../integration/support/company";
import {
  addMemberAsFixture,
  createIdentity,
  createJob,
  createSubCompany,
  disposeIdentities,
  type TestIdentity,
} from "../integration/support/identities";
import { signIn } from "./support/auth";

const people = new Map<string, TestIdentity>();
function person(role: string): TestIdentity {
  const identity = people.get(role);
  if (identity === undefined) throw new Error(`no test identity for ${role}`);
  return identity;
}

test.beforeAll(async () => {
  await ensureCompanySettings();
  const job = await createJob("Areas Test Kitchen");
  const plumbing = await createSubCompany("Areas Test Plumbing", "Plumbing");
  people.set("owner", await createIdentity({ role: "owner", displayName: "Olivia Owner" }));
  people.set("office", await createIdentity({ role: "office", displayName: "Oscar Office" }));
  people.set("crew_lead", await createIdentity({ role: "crew_lead", displayName: "Lena Lead" }));
  people.set("crew", await createIdentity({ role: "crew", displayName: "Carl Crew" }));
  people.set("sub", await createIdentity({ role: "sub", displayName: "Sam Sub", subCompanyId: plumbing }));
  people.set("homeowner", await createIdentity({ role: "homeowner", displayName: "Hana Home" }));
  for (const role of ["crew_lead", "crew", "sub", "homeowner"]) await addMemberAsFixture(job, person(role).id);
});

test.afterAll(async () => {
  await disposeIdentities();
});

for (const role of ["owner", "office", "crew_lead", "crew", "sub", "homeowner"] as const) {
  test(`${role} lands on their own area`, async ({ page }) => {
    await signIn(page, person(role));
    await expect(page).toHaveURL(new RegExp(`${homePathFor(role)}$`));
  });
}

test("an old /office notifications link opens the homeowner's own notifications", async ({ page }) => {
  await signIn(page, person("homeowner"));
  await page.goto("/office/notifications");
  await expect(page).toHaveURL(/\/portal\/notifications$/);
});

test("the owner opening the portal goes back to the Command Center", async ({ page }) => {
  await signIn(page, person("owner"));
  await page.goto("/portal");
  await expect(page).toHaveURL(/\/office$/);
});

test("crew opening company settings go to their Today page", async ({ page }) => {
  await signIn(page, person("crew"));
  await page.goto("/office/settings");
  await expect(page).toHaveURL(/\/field$/);
});

test("the bare address sends a signed-out visitor to sign-in without any /office in it", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/auth\/sign-in$/);
});

test("the bare address sends a signed-in homeowner to the portal, never through /office", async ({ page }) => {
  const visited: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) visited.push(new URL(frame.url()).pathname);
  });
  await signIn(page, person("homeowner"));
  await page.goto("/");
  await expect(page).toHaveURL(/\/portal$/);
  expect(visited.filter((p) => p.startsWith("/office"))).toEqual([]);
});
