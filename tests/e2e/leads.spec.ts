// Phase 2 leads in the browser (spec 2026-12-10 §7; locked mockups docs/design/2026-12-10-phase-2-mockups). Runs on
// iPhone WebKit and desktop Chromium against Osborn Testing; everything created is removed in afterAll.
import { expect, test } from "@playwright/test";
import type { Database } from "~/lib/database.types";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { createIdentity, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import {
  createLeadFixture,
  createTemplateFixture,
  disposeLeads,
  disposeTemplates,
  estimateWithVersionFixture,
  trackLead,
} from "../integration/support/leads";
import { signInThroughUi } from "./support/auth";

const RUN = crypto.randomUUID().slice(0, 8);
let office: TestIdentity;
let owner: TestIdentity;
let overdueLead = "";
let winLeadId = "";
let loseLeadId = "";
let moveLeadId = "";
let rewinLeadId = "";
let archiveLeadId = "";
let deleteLeadId = "";
let blankEstimateLead = "";
let templateEstimateLead = "";
let versionLead = "";
let templateId = "";
let savedSettings: Database["public"]["Tables"]["company_lead_settings"]["Row"] | null = null;

test.beforeAll(async () => {
  await ensureCompanySettings();
  office = await createIdentity({ role: "office", displayName: `Leads Office ${RUN}` });
  owner = await createIdentity({ role: "owner", displayName: `Leads Owner ${RUN}` });
  const settings = await adminClient().from("company_lead_settings").select("*").single();
  if (settings.error !== null) throw new Error(settings.error.message);
  savedSettings = settings.data;
  overdueLead = (
    await createLeadFixture({
      name: `Overdue Miller ${RUN}`,
      ownerId: office.id,
      stage: "contacted",
      nextStep: "Call back",
      nextStepDue: new Date(Date.now() - 2 * 86_400_000).toISOString(),
    })
  ).leadId;
  winLeadId = (
    await createLeadFixture({
      name: `Win Keller ${RUN}`,
      ownerId: office.id,
      description: "Bathroom",
      address: { address_line1: "50 W High St", city: "Carlisle", region: "PA", postal_code: "17013", site_lat: 40.201506, site_lng: -77.190309 },
    })
  ).leadId;
  loseLeadId = (await createLeadFixture({ name: `Lose Reyes ${RUN}`, ownerId: office.id, stage: "proposal_sent" })).leadId;
  moveLeadId = (await createLeadFixture({ name: `Move Ortiz ${RUN}`, ownerId: office.id, stage: "site_visit" })).leadId;
  rewinLeadId = (await createLeadFixture({ name: `Rewin Shaw ${RUN}`, ownerId: office.id, description: "Siding" })).leadId;
  archiveLeadId = (await createLeadFixture({ name: `Archive Ford ${RUN}`, ownerId: office.id, phone: "7175550191" })).leadId;
  deleteLeadId = (await createLeadFixture({ name: `Delete Grant ${RUN}`, ownerId: office.id, phone: "7175550192" })).leadId;
  // Phase 3A: start an estimate blank and from a template, and a lead whose estimate has a saved version.
  blankEstimateLead = (await createLeadFixture({ name: `Blank Estimate Hale ${RUN}`, ownerId: office.id, stage: "contacted", description: "Deck" })).leadId;
  templateEstimateLead = (await createLeadFixture({ name: `Template Estimate Cho ${RUN}`, ownerId: office.id, description: "Roof" })).leadId;
  versionLead = (await createLeadFixture({ name: `Version Estimate Park ${RUN}`, ownerId: office.id, description: "Kitchen" })).leadId;
  templateId = await createTemplateFixture(`Roof basic ${RUN}`, 1_000_000);
  await estimateWithVersionFixture(office, versionLead, templateId);
  // Archive and Delete need the customer's leads closed: mark these two lost (fixture writes, no one notified).
  for (const id of [archiveLeadId, deleteLeadId]) {
    const lost = await adminClient()
      .from("leads")
      .update({ stage: "lost", lost_reason: "timing", lost_at: new Date().toISOString(), next_step: null, next_step_due: null })
      .eq("id", id)
      .select("id");
    if (lost.error !== null || lost.data.length !== 1) throw new Error(`mark lost: ${lost.error?.message ?? "no row"}`);
  }
});

test.afterAll(async () => {
  const failures: string[] = [];
  if (savedSettings !== null) {
    const { error } = await adminClient().from("company_lead_settings").update(savedSettings).eq("id", true);
    if (error !== null) failures.push(`restore lead settings: ${error.message}`);
  }
  // Leads with estimates are removed through the owner's delete_customer (0035), before the identities go.
  for (const run of [() => disposeLeads(owner), disposeTemplates, disposeIdentities]) {
    try {
      await run();
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (failures.length > 0) throw new Error(failures.join("\n"));
});

test("quick add from a phone: the lead opens with its owner and next step", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone flow");
  await signInThroughUi(page, office);
  await page.getByRole("link", { name: "New lead" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New lead" })).toBeVisible();
  await page.getByLabel("Name").fill(`Quick Add ${RUN}`);
  await page.getByLabel("Phone").fill("(717) 555-0123");
  await page.getByLabel("Street address").fill("221 Walnut Bottom Rd");
  await page.getByLabel("Town").fill("Mechanicsburg");
  await page.getByLabel("ZIP").fill("17055");
  await page.getByLabel("What's the job").fill("Kitchen remodel");
  await page.getByText("Repeat customer", { exact: true }).click();
  await page.getByRole("button", { name: "Save lead" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Quick Add ${RUN}` })).toBeVisible({ timeout: 15_000 });
  trackLead(page.url().split("/office/leads/")[1]?.split("?")[0] ?? "");
  await expect(page.getByText(`owner Leads Office ${RUN}`)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Next step" })).toBeVisible();
  await expect(page.getByText("Call back", { exact: true })).toBeVisible();
});

test("phone home lists next steps due today, overdue first in red", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone home");
  await signInThroughUi(page, office);
  const panel = page.getByRole("region", { name: "Next steps today" });
  await expect(panel.getByText(`Call back · Overdue Miller ${RUN}`)).toBeVisible();
  await expect(panel.getByText("Overdue · 2 days")).toBeVisible();
  await expect(page.getByRole("region", { name: "Leads" }).getByText("Overdue")).toBeVisible();
});

test("board shows each lead's owner and next step, overdue in red; Mine keeps mine", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "desktop board");
  await signInThroughUi(page, office);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Leads" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Leads" })).toBeVisible();
  const card = page.getByRole("link", { name: new RegExp(`Overdue Miller ${RUN}`) });
  await expect(card).toBeVisible();
  await expect(card.getByText(/Overdue · 2 days · Call back/)).toBeVisible();
  await page.getByRole("link", { name: "Mine" }).click();
  await expect(page.getByRole("link", { name: new RegExp(`Overdue Miller ${RUN}`) })).toBeVisible();
});

test("Win twice makes one job, on the map", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "one run is enough: the database decides");
  await signInThroughUi(page, office);
  await page.goto(`/office/leads/${winLeadId}`);
  await page.getByRole("button", { name: "Win · make the job" }).click();
  await page.getByRole("button", { name: "Win and open the job" }).click();
  await expect(page).toHaveURL(/\/office\/jobs\//, { timeout: 15_000 });
  await page.goto(`/office/leads/${winLeadId}`);
  await expect(page.getByRole("link", { name: "Won · open the job" })).toBeVisible();
  const { data } = await adminClient().from("jobs").select("id, property:properties(site_lat)").eq("lead_id", winLeadId);
  expect(data).toHaveLength(1);
  expect(data?.[0]?.property?.site_lat).not.toBeNull();
});

test("Lose needs a reason", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "one run is enough");
  await signInThroughUi(page, office);
  await page.goto(`/office/leads/${loseLeadId}`);
  await page.getByRole("button", { name: "Lose" }).click();
  await page.getByRole("button", { name: "Mark lost" }).click();
  // The browser's own required check stops the form; nothing changed.
  const before = await adminClient().from("leads").select("stage").eq("id", loseLeadId).single();
  expect(before.data?.stage).toBe("proposal_sent");
  await page.getByLabel("Price").check();
  await page.getByRole("button", { name: "Mark lost" }).click();
  await expect(page.getByRole("heading", { name: /Lost · Price/ })).toBeVisible();
});

test("site visits shows today then upcoming, with call and directions", async ({ page }) => {
  const at = new Date(Date.now() + 3 * 86_400_000);
  const { error } = await adminClient().from("site_visits").insert({ lead_id: overdueLead, starts_at: at.toISOString() });
  if (error !== null && !error.message.includes("site_visits_one_scheduled")) throw new Error(error.message);
  await signInThroughUi(page, office);
  await page.goto("/office/site-visits");
  await expect(page.getByRole("heading", { level: 1, name: "Site visits" })).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: `Overdue Miller ${RUN}` });
  await expect(row).toBeVisible();
  await expect(row.getByRole("link", { name: /Directions to/ })).toHaveAttribute("href", /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/);
});

test("Settings · Leads saves waits; the homeowner note shows only while messages are off", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "settings are shared: one project changes them");
  await signInThroughUi(page, office);
  await page.goto("/office/settings/leads");
  await page.getByLabel("Contacted").fill("4");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  const { data } = await adminClient().from("company_lead_settings").select("wait_contacted").single();
  expect(data?.wait_contacted).toBe(4);
  await page.goto("/office/site-visits");
  await expect(page.getByText("Homeowner confirmations and day-before reminders turn on once email is approved.")).toBeVisible();
});

test("a house on file picked with Use it shows, and Change brings back the typed address (deep review)", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "one run is enough");
  await signInThroughUi(page, office);
  await page.goto("/office/leads/new");
  // The lead fixtures' house: 14 Pine St, Carlisle, PA 17013.
  await page.getByLabel("Street address").fill("14 Pine St");
  await page.getByLabel("Town").fill("Carlisle");
  await page.getByLabel("ZIP").fill("17013");
  await page.getByLabel("ZIP").blur();
  await page.getByRole("button", { name: "Use it" }).click();
  await expect(page.getByText("House on file")).toBeVisible();
  await expect(page.getByLabel("Street address")).toBeHidden();
  await page.getByRole("button", { name: "Change" }).click();
  await expect(page.getByLabel("Street address")).toHaveValue("14 Pine St");
});

test("a booked visit can be moved to a new time (deep review)", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "one run is enough");
  const at = new Date(Date.now() + 4 * 86_400_000);
  const { error } = await adminClient().from("site_visits").insert({ lead_id: moveLeadId, starts_at: at.toISOString() });
  if (error !== null) throw new Error(error.message);
  await signInThroughUi(page, office);
  await page.goto(`/office/leads/${moveLeadId}`);
  await page.getByRole("button", { name: "Move", exact: true }).click();
  const later = new Date(Date.now() + 6 * 86_400_000);
  const local = `${later.toISOString().slice(0, 10)}T14:30`;
  await page.getByLabel("New time").fill(local);
  await page.getByRole("button", { name: "Move visit" }).click();
  await expect(page.getByText("Visit moved.")).toBeVisible();
  await expect(page.getByText(/Site visit moved to/)).toBeVisible();
});

test("a won lead whose job was deleted says so and can be won again (deep review)", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "one run is enough");
  await signInThroughUi(page, office);
  await page.goto(`/office/leads/${rewinLeadId}`);
  await page.getByRole("button", { name: "Win · make the job" }).click();
  await page.getByRole("button", { name: "Win and open the job" }).click();
  await expect(page).toHaveURL(/\/office\/jobs\//, { timeout: 15_000 });
  const first = await adminClient().from("jobs").select("id").eq("lead_id", rewinLeadId).single();
  if (first.error !== null) throw new Error(first.error.message);
  // The job's "new job" notices reach real owner and office accounts: removed with it (disposeLeads only sees the
  // job that exists at the end).
  const notices = await adminClient().from("notifications").select("id").eq("entity_id", first.data.id);
  if (notices.error !== null) throw new Error(notices.error.message);
  const ids = notices.data.map((n) => n.id);
  if (ids.length > 0) {
    const emails = await adminClient().from("outbound_operations").delete().in("operation_key", ids.map((id) => `notification:${id}`));
    if (emails.error !== null) throw new Error(emails.error.message);
    const gone = await adminClient().from("notifications").delete().in("id", ids);
    if (gone.error !== null) throw new Error(gone.error.message);
  }
  const removed = await adminClient().from("jobs").delete().eq("id", first.data.id).select("id");
  expect(removed.data).toHaveLength(1);
  await page.goto("/office/leads");
  await expect(page.getByRole("link", { name: new RegExp(`Rewin Shaw ${RUN}`) }).getByText(/Job deleted/)).toBeVisible();
  await page.goto(`/office/leads/${rewinLeadId}`);
  await expect(page.getByText("The job made from this lead was deleted.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Win again · make the job" }).click();
  await page.getByRole("button", { name: "Win and open the job" }).click();
  await expect(page).toHaveURL(/\/office\/jobs\//, { timeout: 15_000 });
  const second = await adminClient().from("jobs").select("id").eq("lead_id", rewinLeadId);
  expect(second.data).toHaveLength(1);
  expect(second.data?.[0]?.id).not.toBe(first.data.id);
});

test("office archives a customer from their lead and restores them from Leads · Archived; only the owner sees Delete", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "one run is enough");
  await signInThroughUi(page, office);
  await page.goto(`/office/leads/${archiveLeadId}`);
  await expect(page.getByRole("button", { name: "Delete customer for good" })).toHaveCount(0);
  await page.getByRole("button", { name: "Archive customer" }).click();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  // The confirmation stays once the page shows the customer as archived (the pop-up it came from is gone by then).
  await expect(page.getByRole("button", { name: "Restore customer" })).toBeVisible();
  await expect(page.getByText("Customer archived.", { exact: false })).toBeVisible();
  await page.goto("/office/leads?show=archived");
  const archived = page.getByRole("list", { name: "Archived customers" }).getByRole("listitem").filter({ hasText: `Archive Ford ${RUN}` });
  await expect(archived).toBeVisible();
  await archived.getByRole("button", { name: `Restore Archive Ford ${RUN}` }).click();
  await expect(page.getByText("Customer restored.")).toBeVisible();
  await expect(page.getByText(`Archive Ford ${RUN}`)).toHaveCount(0);
});

test("the owner deletes a customer for good after typing their name", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "one run is enough");
  const lead = await adminClient().from("leads").select("customer_id").eq("id", deleteLeadId).single();
  if (lead.error !== null) throw new Error(lead.error.message);
  await signInThroughUi(page, owner);
  await page.goto(`/office/leads/${deleteLeadId}`);
  await page.getByRole("button", { name: "Delete customer for good" }).click();
  await page.getByLabel(`Type Delete Grant ${RUN} to confirm`).fill("Someone Else");
  await page.getByRole("button", { name: "Delete for good" }).click();
  await expect(page.getByText("Type the customer's name exactly to delete them")).toBeVisible();
  await page.getByLabel(`Type Delete Grant ${RUN} to confirm`).fill(`Delete Grant ${RUN}`);
  await page.getByRole("button", { name: "Delete for good" }).click();
  await expect(page).toHaveURL(/\/office\/leads\?deleted=done/);
  await expect(page.getByText("Customer deleted.")).toBeVisible();
  const gone = await adminClient().from("customers").select("id").eq("id", lead.data.customer_id);
  expect(gone.data).toHaveLength(0);
});

test("Start estimate (blank or from a template) opens the builder and moves the lead to Estimating", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "one run is enough: the database decides");
  await signInThroughUi(page, office);
  await page.goto(`/office/leads/${blankEstimateLead}`);
  const card = page.getByRole("region", { name: "Estimate" });
  await expect(card).toContainText("Starting moves the lead to Estimating.");
  await card.getByRole("button", { name: "Start blank estimate" }).click();
  await expect(page).toHaveURL(new RegExp(`/office/leads/${blankEstimateLead}/estimate$`), { timeout: 15_000 });
  const blank = await adminClient().from("leads").select("stage").eq("id", blankEstimateLead).single();
  expect(blank.data?.stage).toBe("estimating");

  await page.goto(`/office/leads/${templateEstimateLead}`);
  await page.getByLabel("Or start from a template").selectOption({ label: `Roof basic ${RUN}` });
  await page.getByRole("button", { name: "Start from template" }).click();
  await expect(page).toHaveURL(new RegExp(`/office/leads/${templateEstimateLead}/estimate$`), { timeout: 15_000 });
  // The line is drawn twice (phone sentence, desktop row); one copy is visible.
  await expect(page.getByText(`Roof basic ${RUN} material`).filter({ visible: true }).first()).toBeVisible();
  const fromTemplate = await adminClient().from("leads").select("stage").eq("id", templateEstimateLead).single();
  expect(fromTemplate.data?.stage).toBe("estimating");

  // Started once: the lead's card now opens the estimate instead of offering Start.
  await page.goto(`/office/leads/${templateEstimateLead}`);
  await expect(page.getByRole("button", { name: "Start blank estimate" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open estimate" })).toBeVisible();
});

test("the lead panel shows the latest version and recommended total", async ({ page }) => {
  await signInThroughUi(page, office);
  await page.goto(`/office/leads/${versionLead}`);
  const card = page.getByRole("region", { name: "Estimate" });
  await expect(card).toContainText("Version 1");
  await expect(card).toContainText("Recommended");
  // $10,000.00 cost at 25% markup.
  await expect(card).toContainText("$12,500.00");
  await expect(card).toContainText("margin 20.0%");
  await expect(card).not.toContainText("Draft has unsaved changes");
  await card.getByRole("link", { name: "Open estimate" }).click();
  await expect(page).toHaveURL(new RegExp(`/office/leads/${versionLead}/estimate$`));
});
