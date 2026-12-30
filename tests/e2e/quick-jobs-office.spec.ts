// Quick jobs on the office side (Phase 5B Task 4; spec 2026-12-29 §5, locked mockups NewQuickJob and JobCard): the New
// quick job form, the job panel's Quick job card, and Money. Paying by card is quick-jobs-pay's; no customer here has an
// email address, so no receipt is ever queued.
import { expect, type Page, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { createIdentity, createJob, disposeIdentities, jobSite, signInAs, trackCustomer, trackJob, type TestIdentity } from "../integration/support/identities";
import { signIn } from "./support/auth";

const RUN = crypto.randomUUID().slice(0, 8);
// The Census lookup's answer for it was read on 10 Dec 2026 (new-projects.spec.ts).
const HOUSE = { address_line1: "100 N Loudoun St", city: "Winchester", region: "VA", postal_code: "22601" };
let owner: TestIdentity;
let office: TestIdentity;
let crew: TestIdentity;

test.beforeAll(async () => {
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner", displayName: `Quick Owner ${RUN}` });
  office = await createIdentity({ role: "office", displayName: `Quick Office ${RUN}` });
  crew = await createIdentity({ role: "crew_lead", displayName: `Marcus ${RUN}` });
});

test.afterAll(async () => {
  const failures: unknown[] = [];
  // Jobs made through the form are tracked even when a test stopped before reading their address.
  const made = await adminClient().from("jobs").select("id").ilike("name", `%${RUN}%`);
  if (made.error !== null) failures.push(new Error(made.error.message));
  for (const job of made.data ?? []) trackJob(job.id);
  try {
    await disposeIdentities();
  } catch (error) {
    failures.push(error);
  }
  if (failures.length > 0) throw new AggregateError(failures, "quick jobs cleanup");
});

const card = (page: Page) => page.getByRole("region", { name: "Quick job", exact: true });
const group = (page: Page, name: string) => page.getByRole("group", { name, exact: true });

/** A quick job as the form makes one, set for now, with the crew lead going. */
async function quickJob(label: string, totalCents?: number): Promise<{ id: string; name: string }> {
  const name = `${label} ${RUN}`;
  const { data, error } = await (await signInAs(office)).rpc("create_quick_job", {
    p_name: name,
    p_site: { address_line1: "12 Test Lane", address_line2: null, city: "Carlisle", region: "PA", postal_code: "17013", site_lat: null, site_lng: null, site_pin_source: null },
    p_scheduled_at: new Date().toISOString(),
    p_going: [crew.id],
    p_total_cents: totalCents,
    p_customer_name: `Rosa ${RUN}`,
    p_phone: "7175550148",
  });
  if (error !== null) throw new Error(`create_quick_job: ${error.message}`);
  trackJob(data);
  return { id: data, name };
}

async function openForm(page: Page): Promise<void> {
  await page.goto("/office/projects");
  await page.getByRole("link", { name: "New quick job" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New quick job" })).toBeVisible();
  // Its choices work once the page runs in the browser.
  await expect(page.getByRole("radio", { name: "New customer" })).toBeEnabled();
}
async function fillHouse(page: Page): Promise<void> {
  await page.getByLabel("Street address").fill(HOUSE.address_line1);
  await page.getByLabel("Town").fill(HOUSE.city);
  await page.getByLabel("State").fill(HOUSE.region);
  await page.getByLabel("ZIP").fill(HOUSE.postal_code);
}
/** The new job's id, from the panel it opens. */
async function opened(page: Page, name: string): Promise<string> {
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
  const id = /\/office\/jobs\/([0-9a-f-]{36})/.exec(page.url())?.[1];
  if (id === undefined) throw new Error(`not on a job: ${page.url()}`);
  trackJob(id);
  return id;
}

test("office sets up a quick job on a phone with a new customer", async ({ page }) => {
  const name = `Leaking sink ${RUN}`;
  await signIn(page, office);
  await openForm(page);
  await page.getByLabel("In a few words").fill(name);
  await page.getByLabel("Details for whoever goes (optional)").fill("Shutoff is in the basement");
  await group(page, "Customer").getByLabel("Name", { exact: true }).fill(`Rosa New ${RUN}`);
  await group(page, "Customer").getByLabel("Phone").fill("717-555-0148");
  await fillHouse(page);
  await page.getByLabel("ZIP").blur();
  await expect(page.getByText("Found on the map")).toBeVisible({ timeout: 15_000 });
  await group(page, "Who’s going").getByRole("checkbox", { name: new RegExp(`Marcus ${RUN}`) }).check();
  await expect(group(page, "Total")).toContainText("Leave it empty and Marcus types it at the house.");
  await page.getByLabel("Time").fill("13:30");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.getByRole("button", { name: "Create quick job" }).click();

  const id = await opened(page, name);
  await expect(card(page)).toContainText("1:30 PM");
  await expect(card(page)).toContainText(`Marcus ${RUN}`);
  await expect(card(page)).toContainText("Not set");
  await expect(page.getByRole("region", { name: "Payments", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete job" })).toHaveCount(0);
  const site = await jobSite(id);
  expect(site).toMatchObject({ city: "Winchester", site_pin_source: "address" });
  const told = await adminClient().from("notifications").select("kind").eq("recipient_id", crew.id).eq("entity_id", id);
  expect(told.data?.length).toBeGreaterThan(0);
});

test("with a customer on file and nobody going", async ({ page }) => {
  const customer = await adminClient().from("customers").insert({ display_name: `Filed Fiona ${RUN}`, phone: "7175550163" }).select("id").single();
  if (customer.error !== null) throw new Error(customer.error.message);
  trackCustomer(customer.data.id);
  const name = `Stuck door ${RUN}`;
  await signIn(page, office);
  await openForm(page);
  await page.getByLabel("In a few words").fill(name);
  await group(page, "Customer").getByLabel("On file").check();
  await page.getByLabel("Find a customer").fill(`Filed Fiona ${RUN}`);
  await page.getByRole("button", { name: new RegExp(`Filed Fiona ${RUN}`) }).click();
  await fillHouse(page);
  await page.getByLabel("Time").fill("09:00");
  await page.getByLabel("Amount (optional)").fill("$1,185.5");
  await page.getByRole("button", { name: "Create quick job" }).click();
  const id = await opened(page, name);
  await expect(card(page)).toContainText("$1,185.50");
  await expect(card(page)).toContainText("Nobody from the crew");
  const job = await adminClient().from("jobs").select("customer_id").eq("id", id).single();
  expect(job.data?.customer_id).toBe(customer.data.id);
});

test("a missing address or time is said beside its box and loses nothing typed", async ({ page }) => {
  await signIn(page, office);
  await openForm(page);
  await page.getByLabel("In a few words").fill(`Never made ${RUN}`);
  await group(page, "Customer").getByLabel("Name", { exact: true }).fill(`Nobody ${RUN}`);
  await group(page, "Customer").getByLabel("Phone").fill("717-555-0148");
  await group(page, "Who’s going").getByRole("checkbox", { name: new RegExp(`Marcus ${RUN}`) }).check();
  // Spaces get past the browser's own check; the server says what is missing.
  await page.getByLabel("Street address").fill("   ");
  await page.getByLabel("Time").fill("13:30");
  await page.getByRole("button", { name: "Create quick job" }).click();
  await expect(page.getByRole("alert")).toContainText("Add the street address");
  // A form sent without a time, as a browser that skips the check would.
  await page.getByLabel("Street address").fill(HOUSE.address_line1);
  await page.getByLabel("Time").evaluate((box: HTMLInputElement) => {
    box.required = false;
  });
  await page.getByLabel("Time").fill("");
  await page.getByRole("button", { name: "Create quick job" }).click();
  await expect(group(page, "When").getByRole("alert")).toContainText("Pick a day and time.");
  await expect(page.getByLabel("In a few words")).toHaveValue(`Never made ${RUN}`);
  await expect(group(page, "Customer").getByLabel("Phone")).toHaveValue("717-555-0148");
  await expect(group(page, "Who’s going").getByRole("checkbox", { name: new RegExp(`Marcus ${RUN}`) })).toBeChecked();
  const made = await adminClient().from("jobs").select("id").eq("name", `Never made ${RUN}`);
  expect(made.data).toEqual([]);
});

test("with no signal, the map lookup and the customer search leave what was typed", async ({ page }) => {
  await signIn(page, office);
  await openForm(page);
  await page.route(/\/api\/(geocode|leads)/, (route) => route.abort());
  await page.getByLabel("In a few words").fill("Typed in a basement");
  await fillHouse(page);
  await page.getByLabel("ZIP").blur();
  await expect(page.getByText("The map lookup didn’t answer.")).toBeVisible();
  await group(page, "Customer").getByLabel("On file").check();
  await page.getByLabel("Find a customer").fill("Rosa");
  await expect(page.getByText("The search didn’t answer.")).toBeVisible();
  await expect(page.getByLabel("In a few words")).toHaveValue("Typed in a basement");
});

test("creating it with no signal says so and keeps everything typed", async ({ page, context }) => {
  const name = `No bars ${RUN}`;
  await signIn(page, office);
  await openForm(page);
  await page.getByLabel("In a few words").fill(name);
  await group(page, "Customer").getByLabel("Name", { exact: true }).fill(`Rosa Offline ${RUN}`);
  await group(page, "Customer").getByLabel("Phone").fill("717-555-0148");
  await fillHouse(page);
  await page.getByLabel("Time").fill("13:30");
  await context.setOffline(true);
  await page.getByRole("button", { name: "Create quick job" }).click();
  await expect(page.getByText("No answer came back.")).toBeVisible();
  await expect(page.getByLabel("In a few words")).toHaveValue(name);
  await expect(page.getByLabel("Street address")).toHaveValue(HOUSE.address_line1);
  await context.setOffline(false);
  await page.getByRole("button", { name: "Create quick job" }).click();
  await opened(page, name);
});

test("change the time", async ({ page }) => {
  const job = await quickJob("Move it");
  await signIn(page, office);
  await page.goto(`/office/jobs/${job.id}`);
  await card(page).getByRole("button", { name: "Change time" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Day").fill("2027-07-06");
  await dialog.getByLabel("Time").fill("15:15");
  await dialog.getByRole("button", { name: "Save time" }).click();
  await expect(card(page)).toContainText("Tue, Jul 6, 3:15 PM");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("change the total, which stops the old link", async ({ page }) => {
  const job = await quickJob("Total twice", 18500);
  const key = async () => (await adminClient().from("invoices").select("link_key, amount_cents").eq("job_id", job.id).neq("status", "void").single()).data;
  const before = await key();
  await signIn(page, office);
  await page.goto(`/office/jobs/${job.id}`);
  await expect(card(page)).toContainText("Not paid");
  await card(page).getByRole("button", { name: "Change total" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("New total").fill("0.49");
  await dialog.getByRole("button", { name: "Change total" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByLabel("New total").fill("210");
  await dialog.getByRole("button", { name: "Change total" }).click();
  await expect(card(page)).toContainText("$210.00");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const after = await key();
  expect(after?.amount_cents).toBe(21000);
  expect(after?.link_key).not.toBe(before?.link_key);
});

test("call it off, with why", async ({ page }) => {
  const job = await quickJob("Called off", 18500);
  await signIn(page, office);
  await page.goto(`/office/jobs/${job.id}`);
  await card(page).getByRole("button", { name: "Call it off" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Why").fill("   ");
  await dialog.getByRole("button", { name: "Call it off" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Say why");
  await dialog.getByLabel("Why").fill("Rosa fixed it herself");
  await dialog.getByRole("button", { name: "Call it off" }).click();
  await expect(card(page)).toContainText(`Rosa fixed it herself. Called off by Quick Office ${RUN}`);
  await expect(card(page).getByRole("button")).toHaveCount(0);
});

test("record a check, take it back; an owner refunds, office has no Refund", async ({ page, browser }) => {
  const job = await quickJob("By check", 18500);
  await signIn(page, office);
  await page.goto(`/office/jobs/${job.id}`);
  const record = async (number: string) => {
    await card(page).getByRole("button", { name: /^Record a check or cash/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Check", { exact: true }).check();
    await dialog.getByLabel("Check number").fill(number);
    await dialog.getByRole("button", { name: "Record payment" }).click();
    await expect(card(page)).toContainText(`check ${number}`);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  await record("2214");
  await expect(card(page).getByRole("button", { name: /^Refund/ })).toHaveCount(0);
  await card(page).getByRole("button", { name: "Take back the check 2214" }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("Wrong job");
  await page.getByRole("dialog").getByRole("button", { name: "Take it back" }).click();
  await expect(card(page)).toContainText("To pay");
  await record("2215");

  const context = await browser.newContext();
  try {
    const theirs = await context.newPage();
    await signIn(theirs, owner);
    await theirs.goto(`/office/jobs/${job.id}`);
    // Two entries now, the one taken back and this one, so both are under Details.
    await card(theirs).getByText(/^Details/).click();
    await card(theirs).getByRole("button", { name: "Refund the check 2215" }).click();
    const dialog = theirs.getByRole("dialog");
    await dialog.getByLabel("Reason").fill("Goodwill");
    await dialog.getByPlaceholder("Check number, or cash").fill("cash");
    await dialog.getByRole("button", { name: "Record the refund" }).click();
    await expect(theirs.getByRole("dialog")).toHaveCount(0);
    await expect(card(theirs)).toContainText("Refund");
  } finally {
    await context.close();
  }
});

test("Money lists it as Quick job and opens the job", async ({ page }) => {
  const job = await quickJob("On Money", 18500);
  await signIn(page, office);
  await page.goto("/office/money");
  const phone = (page.viewportSize()?.width ?? 0) < 1024;
  const row = (phone ? page.getByRole("list", { name: "Invoices" }).getByRole("listitem") : page.getByRole("table").getByRole("row")).filter({ hasText: job.name });
  await expect(row).toContainText("Quick job");
  await expect(row).toContainText("$185.00");
  await row.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/office/jobs/${job.id}`));
  await expect(card(page)).toContainText("Not paid");
});

test("an ordinary job shows no Quick job card", async ({ page }) => {
  const id = await createJob(`Ordinary ${RUN}`);
  await signIn(page, office);
  await page.goto(`/office/jobs/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: `Ordinary ${RUN}` })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});
