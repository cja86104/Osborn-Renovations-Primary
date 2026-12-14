// Trade partners (Task 11, spec 2026-12-09 §5.3): add a company, mark it not on a project, remove it (its people
// lose access) and add it back (their jobs come back). Changes made through the screen notify the other owners
// and office (0018), so companies created here are tracked and cleanup removes those notifications too.
import { expect, type Page, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import {
  addMemberAsFixture,
  createIdentity,
  createJob,
  createSubCompany,
  disposeIdentities,
  trackSubCompany,
  type TestIdentity,
} from "../integration/support/identities";
import { signIn, signInThroughUi } from "./support/auth";

const RUN = Math.random().toString(36).slice(2, 8);
let owner: TestIdentity;
let office: TestIdentity;
let removableSub: TestIdentity;
let idleSub: TestIdentity;
let removable: string;
let idle: string;
let officeTarget: string;
let editable: string;

test.beforeAll(async () => {
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner", displayName: `Partners Owner ${RUN}` });
  office = await createIdentity({ role: "office", displayName: `Partners Office ${RUN}` });
  removable = await createSubCompany(`Keystone Plumbing ${RUN}`, "Plumbing");
  idle = await createSubCompany(`Idle Electric ${RUN}`, "Electrical");
  officeTarget = await createSubCompany(`Office Tile ${RUN}`, "Tile");
  // Its own company, marked not on a project, so the edit test can check the status survives a save.
  editable = await createSubCompany(`Edit Masonry ${RUN}`, "Masonry");
  const marked = await adminClient().from("sub_companies").update({ status: "inactive" }).eq("id", editable).select("id");
  if (marked.error !== null || marked.data.length !== 1) throw new Error("could not mark the edit fixture not on a project");
  removableSub = await createIdentity({ role: "sub", subCompanyId: removable, displayName: `Ray Removable ${RUN}` });
  idleSub = await createIdentity({ role: "sub", subCompanyId: idle, displayName: `Ida Idle ${RUN}` });
  await addMemberAsFixture(await createJob(`Partners Kitchen ${RUN}`), removableSub.id);
  await addMemberAsFixture(await createJob(`Partners Bath ${RUN}`), idleSub.id);
});

test.afterAll(async () => {
  // Companies this run added through the screen are tracked even if a test stopped before tracking them.
  const { data, error } = await adminClient().from("sub_companies").select("id").ilike("name", `%${RUN}%`);
  const failures: string[] = [];
  if (error !== null) failures.push(`find this run's companies: ${error.message}`);
  for (const row of data ?? []) trackSubCompany(row.id);
  try {
    await disposeIdentities();
  } catch (e) {
    failures.push(`dispose identities: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (failures.length > 0) throw new Error(failures.join("; "));
});

/** The card for one company on the Trade partners screen. */
const card = (page: Page, name: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name }) });

async function openTradePartners(page: Page, phone: boolean, show?: string): Promise<void> {
  if (show !== undefined) {
    await page.goto(`/office/trade-partners?show=${show}`);
  } else if (phone) {
    await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Trade partners" }).click();
  } else {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Trade partners" }).click();
  }
  await expect(page.getByRole("heading", { level: 1, name: "Trade partners" })).toBeVisible();
}

test("adding a company lists it under Active", async ({ page }, testInfo) => {
  await signInThroughUi(page, owner);
  await openTradePartners(page, testInfo.project.name === "iphone-webkit");
  await page.getByRole("button", { name: "Add company" }).click();
  await page.getByLabel("Company name").fill(`New Roofing ${RUN}`);
  await page.getByLabel("Trade").fill("Roofing");
  await page.getByRole("button", { name: "Add company" }).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText(`New Roofing ${RUN} added.`);
  const { data } = await adminClient().from("sub_companies").select("id, trade, status").eq("name", `New Roofing ${RUN}`).single();
  if (data !== null) trackSubCompany(data.id);
  expect(data).toMatchObject({ trade: "Roofing", status: "active" });
  await expect(card(page, `New Roofing ${RUN}`)).toContainText("Roofing");
});

// Spec 2026-12-14: a company's contact details and office notes, on Add company and on its card.
test("adding a company with its details shows them on its card", async ({ page }) => {
  await signInThroughUi(page, owner);
  await openTradePartners(page, false, "active");
  await page.getByRole("button", { name: "Add company" }).click();
  await page.getByLabel("Company name").fill(`Detail Plumbing ${RUN}`);
  await page.getByLabel("Trade").fill("Plumbing");
  await page.getByLabel("Main contact").fill("Pat Rivera");
  await page.getByLabel("Phone").fill("717.555.0148");
  await page.getByLabel("Email").fill("Office@Detail.example");
  await page.getByLabel("Street address").fill("221 Walnut Bottom Rd");
  await page.getByLabel("City or town").fill("Mechanicsburg");
  await page.getByLabel("State").fill("PA");
  await page.getByLabel("ZIP").fill("17055");
  await page.getByLabel("Office notes").fill("Slow to call back");
  await page.getByRole("button", { name: "Add company" }).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText(`Detail Plumbing ${RUN} added.`);
  const added = card(page, `Detail Plumbing ${RUN}`);
  await expect(added).toContainText("Pat Rivera");
  await expect(added.getByRole("link", { name: "(717) 555-0148" })).toHaveAttribute("href", "tel:+17175550148");
  await expect(added.getByRole("link", { name: "office@detail.example" })).toHaveAttribute("href", "mailto:office@detail.example");
  await expect(added).toContainText("221 Walnut Bottom Rd, Mechanicsburg, PA 17055");
  await expect(added).toContainText("Slow to call back");
  const { data } = await adminClient().from("sub_companies").select("phone, email").eq("name", `Detail Plumbing ${RUN}`).single();
  expect(data).toEqual({ phone: "7175550148", email: "office@detail.example" });
});

test("editing a company saves its phone and notes and keeps its status", async ({ page }) => {
  await signInThroughUi(page, office);
  await openTradePartners(page, false, "inactive");
  const before = card(page, `Edit Masonry ${RUN}`);
  await before.getByRole("button", { name: "Edit" }).click();
  await before.getByLabel("Phone").fill("(717) 555-0199");
  await before.getByLabel("Office notes").fill("Call before noon");
  await before.getByRole("button", { name: "Save company" }).click();
  const after = card(page, `Edit Masonry ${RUN}`);
  await expect(after).toContainText("Saved.");
  await expect(after.getByRole("link", { name: "(717) 555-0199" })).toBeVisible();
  await expect(after).toContainText("Call before noon");
  const { data } = await adminClient().from("sub_companies").select("phone, status").eq("id", editable).single();
  expect(data).toEqual({ phone: "7175550199", status: "inactive" });
  // Reopening shows a clean form, not the last "Saved." (review M4).
  await after.getByRole("button", { name: "Edit" }).click();
  await expect(after.getByLabel("Phone")).toHaveValue("(717) 555-0199");
  await expect(after.locator("form").getByText("Saved.")).toHaveCount(0);
  // While editing, the status buttons are out of the way (review M5).
  await expect(after.getByRole("button", { name: "Remove" })).toHaveCount(0);
  // A refused save keeps what was typed and says why, in the form (review M3).
  await after.getByLabel("Phone").fill("555");
  await after.getByLabel("Main contact").fill("Sam Ortiz");
  await after.getByRole("button", { name: "Save company" }).click();
  await expect(after.getByRole("alert")).toHaveText("Use a 10-digit phone number.");
  await expect(after.getByLabel("Phone")).toHaveValue("555");
  await expect(after.getByLabel("Main contact")).toHaveValue("Sam Ortiz");
  // Cancel, then the Remove dialog doesn't carry the edit's error (review M4).
  await after.getByRole("button", { name: "Cancel" }).click();
  await after.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("dialog")).not.toContainText("Use a 10-digit phone number.");
  await page.getByRole("dialog").getByRole("button", { name: "Keep" }).click();
});

test("a company added with its details closes the Add panel, so a second click can't add it twice (review M6)", async ({ page }) => {
  await signInThroughUi(page, owner);
  await openTradePartners(page, false, "active");
  await page.getByRole("button", { name: "Add company" }).click();
  await page.getByLabel("Company name").fill(`Once Only ${RUN}`);
  await page.getByRole("button", { name: "Add company" }).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText(`Once Only ${RUN} added.`);
  await expect(page.getByLabel("Company name")).toHaveCount(0);
  const { data } = await adminClient().from("sub_companies").select("id").eq("name", `Once Only ${RUN}`);
  expect(data ?? []).toHaveLength(1);
});

test("removing a company signs its person out on their next request, and Add back restores their job", async ({ page, browser }) => {
  const subContext = await browser.newContext();
  const subPage = await subContext.newPage();
  try {
    await signIn(subPage, removableSub);
    await expect(subPage.getByText(`Partners Kitchen ${RUN}`, { exact: true })).toBeVisible();

    await signInThroughUi(page, owner);
    await openTradePartners(page, false, "active");
    const keystone = card(page, `Keystone Plumbing ${RUN}`);
    await expect(keystone).toContainText(`Ray Removable ${RUN}`);
    await expect(keystone).toContainText(`Partners Kitchen ${RUN}`);
    await keystone.getByRole("button", { name: "Remove" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove company" }).click();
    await expect(page.getByRole("main").getByRole("status")).toHaveText("Removed. Their people no longer have access.");

    await subPage.reload();
    await expect(subPage).toHaveURL(/\/auth\/sign-in/);
    await expect(subPage.getByText("This account isn't active.")).toBeVisible();

    await openTradePartners(page, false, "removed");
    await card(page, `Keystone Plumbing ${RUN}`).getByRole("button", { name: "Add back" }).click();
    await expect(page.getByRole("main").getByRole("status")).toHaveText("Added back. Their people have access again.");

    await signIn(subPage, removableSub);
    await expect(subPage.getByText(`Partners Kitchen ${RUN}`, { exact: true })).toBeVisible();
  } finally {
    await subContext.close();
  }
});

test("Mark not on a project moves it to that filter and its person keeps access", async ({ page, browser }) => {
  await signInThroughUi(page, owner);
  await openTradePartners(page, false, "active");
  await card(page, `Idle Electric ${RUN}`).getByRole("button", { name: "Mark not on a project" }).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText("Marked not on a project.");
  await openTradePartners(page, false, "inactive");
  await expect(card(page, `Idle Electric ${RUN}`)).toContainText("Not on a project");

  const subContext = await browser.newContext();
  try {
    const subPage = await subContext.newPage();
    await signIn(subPage, idleSub);
    await expect(subPage.getByText(`Partners Bath ${RUN}`, { exact: true })).toBeVisible();
  } finally {
    await subContext.close();
  }
  await card(page, `Idle Electric ${RUN}`).getByRole("button", { name: "Mark active" }).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText("Added back. Their people have access again.");
});

test("office can remove and add back", async ({ page }) => {
  await signInThroughUi(page, office);
  await openTradePartners(page, false, "active");
  await card(page, `Office Tile ${RUN}`).getByRole("button", { name: "Remove" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove company" }).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText("Removed. Their people no longer have access.");
  const removed = await adminClient().from("sub_companies").select("status").eq("id", officeTarget).single();
  expect(removed.data?.status).toBe("removed");
  await openTradePartners(page, false, "removed");
  await card(page, `Office Tile ${RUN}`).getByRole("button", { name: "Add back" }).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText("Added back. Their people have access again.");
  const restored = await adminClient().from("sub_companies").select("status").eq("id", officeTarget).single();
  expect(restored.data?.status).toBe("active");
});

test("a Remove that saves nothing says so inside the dialog", async ({ page }) => {
  const doomed = await createSubCompany(`Vanishing Drywall ${RUN}`, "Drywall");
  await signInThroughUi(page, owner);
  await openTradePartners(page, false, "active");
  await card(page, `Vanishing Drywall ${RUN}`).getByRole("button", { name: "Remove" }).click();
  // Someone else deletes the company while this dialog is open.
  const gone = await adminClient().from("sub_companies").delete().eq("id", doomed).select("id");
  expect(gone.data).toHaveLength(1);
  await page.getByRole("dialog").getByRole("button", { name: "Remove company" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("Nothing was saved. Try again.");
});
