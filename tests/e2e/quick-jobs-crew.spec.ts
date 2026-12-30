// Quick jobs for whoever is going (Phase 5B Task 5; spec 2026-12-29 §6 and §9, locked mockups Today, Main and
// CrewStates): the Today card, Take payment and every state it can be in. Stripe's own page is never opened: a payment
// is started and moved on with the secret key, as the customer's page and Stripe's messages do. The code needs Stripe
// connected, so this needs the test keys in .env.local. No customer here has an email address, so no receipt is queued.
import { expect, type Page, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { addMemberAsFixture, createIdentity, createJob, createSubCompany, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import { signIn } from "./support/auth";
import { declineQuickPayment, liveTotal, makeQuickJob, moveQuickPayment, startQuickPayment } from "./support/quick-jobs";

const RUN = crypto.randomUUID().slice(0, 8);
/** The screen asks every 3 seconds; Osborn Testing can take a few more. */
const FOLLOWS = { timeout: 20_000 };
let owner: TestIdentity;
let office: TestIdentity;
let crew: TestIdentity;
let other: TestIdentity;

test.beforeAll(async () => {
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner", displayName: `Quick Owner ${RUN}` });
  office = await createIdentity({ role: "office", displayName: `Quick Office ${RUN}` });
  crew = await createIdentity({ role: "crew", displayName: `Marcus ${RUN}` });
  other = await createIdentity({ role: "crew_lead", displayName: `Ben ${RUN}` });
});
test.afterAll(async () => {
  await disposeIdentities();
});

const quickJob = (label: string, o: { totalCents?: number; at?: Date } = {}) => makeQuickJob(office, { name: `${label} ${RUN}`, customer: `Rosa ${RUN}`, going: [crew.id], ...o });
const main = (page: Page) => page.locator("main");
const today = (page: Page, name: string) => page.locator("section.panel-cut", { has: page.getByRole("heading", { level: 2, name }) });
const theCode = (page: Page, amount: string) => page.getByRole("img", { name: `Code the customer scans to pay ${amount}` });
async function takePayment(page: Page, jobId: string): Promise<void> {
  await page.goto(`/field/jobs/${jobId}/pay`);
  await expect(page).toHaveURL(new RegExp(`/field/jobs/${jobId}/pay$`));
}

test("crew see the address, the customer and what's wrong, and nothing about money elsewhere", async ({ page }) => {
  const later = await quickJob("Later door", { at: new Date(Date.now() + 26 * 3_600_000), totalCents: 9900 });
  const job = await quickJob("Leaking sink", { totalCents: 18500 });
  const ordinary = await createJob(`Maple Street ${RUN}`);
  await addMemberAsFixture(ordinary, crew.id);
  await signIn(page, crew);
  const card = today(page, job.name);
  await expect(card).toContainText("Quick job");
  await expect(card).toContainText("Drips under the basin.");
  await expect(card.getByRole("link", { name: /12 Test Lane/ })).toHaveAttribute("href", /google\.com\/maps\/dir\/\?api=1&destination=12%20Test%20Lane%2C%20Carlisle%2C%20PA%2017013$/);
  await expect(card.getByRole("link", { name: new RegExp(`Rosa ${RUN}`) })).toHaveAttribute("href", "tel:+17175550148");
  await expect(card.getByRole("link", { name: "Take payment" })).toHaveAttribute("href", `/field/jobs/${job.id}/pay`);
  await expect(main(page)).not.toContainText("$");
  // Quick jobs first, soonest first, each once.
  const names = (await main(page).getByRole("heading", { level: 2 }).allTextContents()).filter((n) => n.includes(RUN));
  expect(names).toEqual([job.name, later.name, `Maple Street ${RUN}`]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("type the total, check it, show the code", async ({ page }) => {
  const job = await quickJob("Type it");
  await signIn(page, crew);
  await today(page, job.name).getByRole("link", { name: "Take payment" }).click();
  await page.getByLabel("Total for this job").fill("0.49");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("alert")).toContainText("Enter a total between $0.50");
  await page.getByLabel("Total for this job").fill("$1,185.5");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Charge $1,185.50?" })).toBeVisible();
  await expect(main(page)).toContainText(`Rosa ${RUN} will see ${job.name} and $1,185.50.`);
  // Nothing is set, and no code is shown, before it is checked.
  expect(await liveTotal(job.id)).toBeNull();
  await expect(page.getByRole("img", { name: /^Code the customer scans/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Go back" }).click();
  await expect(page.getByLabel("Total for this job")).toHaveValue("$1,185.5");
  await page.getByLabel("Total for this job").fill("185");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Yes, show the code" }).click();
  await expect(theCode(page, "$185.00")).toBeVisible(FOLLOWS);
  await expect(main(page).getByRole("status")).toHaveText("Waiting for them to scan");
  expect((await liveTotal(job.id))?.amount_cents).toBe(18500);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("the customer's page and the crew screen both turn to Paid", async ({ page, browser }) => {
  const job = await quickJob("Both paid", { totalCents: 18500 });
  await signIn(page, crew);
  await takePayment(page, job.id);
  // Set by the office, and still checked before any code.
  await page.getByRole("button", { name: "Yes, show the code" }).click();
  await expect(theCode(page, "$185.00")).toBeVisible();
  const total = await liveTotal(job.id);
  const context = await browser.newContext();
  try {
    const theirs = await context.newPage();
    await theirs.goto(`/pay/${total?.link_key ?? ""}`);
    await expect(theirs.getByRole("button", { name: "Pay by card" })).toBeVisible();
    const payment = await startQuickPayment(total?.link_key);
    await expect(main(page)).toContainText("Rosa is paying now", FOLLOWS);
    await expect(main(page)).toContainText("Wait for this screen to say Paid before you leave.");
    await theirs.goto(`/pay/${total?.link_key ?? ""}?back=1`);
    await expect(main(theirs)).toContainText("Confirming your payment");
    await moveQuickPayment(payment, "succeeded");
    await expect(page.getByRole("heading", { level: 1, name: "Paid" })).toBeVisible(FOLLOWS);
    await expect(main(page)).toContainText("$185.00");
    await expect(main(page)).toContainText("The receipt is on Rosa’s phone.");
    await expect(main(theirs)).toContainText("Keep this link: it’s your receipt.", FOLLOWS);
  } finally {
    await context.close();
  }
  await page.getByRole("link", { name: "Back to Today" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
  await expect(today(page, job.name)).toHaveCount(0);
});

test("declined, then paid", async ({ page }) => {
  const job = await quickJob("Declined", { totalCents: 18500 });
  await signIn(page, crew);
  await takePayment(page, job.id);
  await page.getByRole("button", { name: "Yes, show the code" }).click();
  const payment = await startQuickPayment((await liveTotal(job.id))?.link_key);
  await declineQuickPayment(payment);
  await expect(main(page)).toContainText("Rosa’s card was declined", FOLLOWS);
  await expect(main(page)).toContainText("Nothing was charged.");
  await page.getByRole("button", { name: "Show the code again" }).click();
  await expect(theCode(page, "$185.00")).toBeVisible();
  await moveQuickPayment(payment, "succeeded");
  await expect(page.getByRole("heading", { level: 1, name: "Paid" })).toBeVisible(FOLLOWS);
});

test("change the total: the old link says it changed", async ({ page }) => {
  const job = await quickJob("Change it", { totalCents: 18500 });
  const before = await liveTotal(job.id);
  await signIn(page, crew);
  await takePayment(page, job.id);
  await page.getByRole("button", { name: "Yes, show the code" }).click();
  await page.getByRole("button", { name: "Change total" }).click();
  await expect(main(page)).toContainText("The code for $185.00 stops working.");
  await page.getByLabel("New total").fill("220");
  await page.getByRole("button", { name: "Change to $220.00" }).click();
  await expect(theCode(page, "$220.00")).toBeVisible(FOLLOWS);
  await page.goto(`/pay/${before?.link_key ?? ""}`);
  await expect(page.getByRole("heading", { level: 1, name: "This total changed" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay by card" })).toHaveCount(0);
});

test("a total the office changed meanwhile is shown and asked about, not replaced unseen", async ({ page }) => {
  const job = await quickJob("Two totals", { totalCents: 18500 });
  await signIn(page, crew);
  await takePayment(page, job.id);
  await page.getByRole("button", { name: "Change total" }).click();
  await page.getByLabel("New total").fill("220");
  const mine = await liveTotal(job.id);
  await job.setTotal(25000, mine?.id);
  await page.getByRole("button", { name: "Change to $220.00" }).click();
  await expect(page.getByRole("alert")).toContainText("Someone else just set another total.");
  await expect(page.getByRole("heading", { level: 1, name: "Charge $250.00?" })).toBeVisible();
  expect((await liveTotal(job.id))?.amount_cents).toBe(25000);
});

test("no signal says it can't check, then shows Paid", async ({ page, context }) => {
  const job = await quickJob("Basement", { totalCents: 18500 });
  await signIn(page, crew);
  await takePayment(page, job.id);
  await page.getByRole("button", { name: "Yes, show the code" }).click();
  const payment = await startQuickPayment((await liveTotal(job.id))?.link_key);
  await expect(main(page)).toContainText("Rosa is paying now", FOLLOWS);
  await context.setOffline(true);
  await expect(main(page)).toContainText("Can’t check right now", FOLLOWS);
  await expect(main(page)).not.toContainText("is paying now");
  await moveQuickPayment(payment, "succeeded");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(main(page)).toContainText("Can’t check right now", FOLLOWS);
  await context.setOffline(false);
  await expect(page.getByRole("heading", { level: 1, name: "Paid" })).toBeVisible(FOLLOWS);
});

test("opened behind another tab, it checks before it says anything", async ({ page }) => {
  const job = await quickJob("Behind", { totalCents: 18500 });
  await startQuickPayment((await liveTotal(job.id))?.link_key);
  await signIn(page, crew);
  await page.addInitScript(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  });
  await takePayment(page, job.id);
  await expect(main(page).getByRole("status")).toHaveText("Checking…");
  await expect(main(page)).not.toContainText("is paying now");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(main(page).getByRole("status")).toHaveText("Rosa is paying now", FOLLOWS);
});

test("with no signal a typed total stays in its box", async ({ page, context }) => {
  const job = await quickJob("Typed offline");
  await signIn(page, crew);
  await takePayment(page, job.id);
  await page.getByLabel("Total for this job").fill("185");
  await page.getByRole("button", { name: "Next" }).click();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Yes, show the code" }).click();
  await expect(page.getByRole("alert")).toContainText("That didn’t go through.");
  await context.setOffline(false);
  await page.getByRole("button", { name: "Yes, show the code" }).click();
  await expect(theCode(page, "$185.00")).toBeVisible(FOLLOWS);
});

test("not by card says to call the office", async ({ page }) => {
  const job = await quickJob("By check", { totalCents: 18500 });
  await signIn(page, crew);
  await takePayment(page, job.id);
  await page.getByRole("button", { name: "Yes, show the code" }).click();
  await page.getByRole("button", { name: "Not by card?" }).click();
  await expect(main(page)).toContainText("Call the office before you take it.");
  await expect(page.getByRole("button", { name: /Record/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Back to the code" }).click();
  await expect(theCode(page, "$185.00")).toBeVisible();
});

test("taken off the job, the screen sends them to Today", async ({ page }) => {
  const job = await quickJob("Taken off", { totalCents: 18500 });
  await signIn(page, crew);
  await takePayment(page, job.id);
  await page.getByRole("button", { name: "Yes, show the code" }).click();
  await expect(theCode(page, "$185.00")).toBeVisible();
  const removed = await adminClient().from("job_members").update({ removed_at: new Date().toISOString() }).eq("job_id", job.id).eq("user_id", crew.id).select("job_id");
  expect(removed.data).toHaveLength(1);
  await expect(page).toHaveURL(/\/field$/, FOLLOWS);
  await expect(today(page, job.name)).toHaveCount(0);
});

test("crew on another job, a trade partner and a homeowner can't open it", async ({ page, browser }) => {
  const job = await quickJob("Not theirs", { totalCents: 18500 });
  await signIn(page, other);
  await page.goto(`/field/jobs/${job.id}/pay`);
  await expect(page).toHaveURL(/\/field$/);
  const refused = await page.request.get(`/api/quick-jobs/${job.id}`);
  expect(await refused.json()).toEqual({ kind: "gone" });
  const tried = await page.request.post(`/api/quick-jobs/${job.id}`, { data: { cents: 50, replaces: null }, headers: { Origin: new URL(page.url()).origin } });
  expect(await tried.json()).toEqual({ kind: "gone" });
  expect((await liveTotal(job.id))?.amount_cents).toBe(18500);
  const people = [
    { home: /\/sub$/, person: await createIdentity({ role: "sub", displayName: `Quick sub ${RUN}`, subCompanyId: await createSubCompany(`Quick Plumbing ${RUN}`, "Plumbing") }) },
    { home: /\/portal$/, person: await createIdentity({ role: "homeowner", displayName: `Quick homeowner ${RUN}` }) },
  ];
  for (const { home, person } of people) {
    await addMemberAsFixture(job.id, person.id);
    const context = await browser.newContext();
    try {
      const theirs = await context.newPage();
      await signIn(theirs, person);
      await theirs.goto(`/field/jobs/${job.id}/pay`);
      await expect(theirs).toHaveURL(home);
      expect(await (await theirs.request.get(`/api/quick-jobs/${job.id}`)).json()).toEqual({ kind: "gone" });
    } finally {
      await context.close();
    }
  }
});

test("a called-off job opens from its notification, and can't be charged", async ({ page }) => {
  const job = await quickJob("Off it goes", { totalCents: 18500 });
  await job.callOff("Rosa fixed it herself");
  await signIn(page, crew);
  await expect(today(page, job.name)).toHaveCount(0);
  await page.goto(`/field?job=${job.id}`);
  await expect(today(page, job.name)).toContainText("Don’t go.");
  await expect(today(page, job.name).getByRole("link", { name: "Take payment" })).toHaveCount(0);
  await takePayment(page, job.id);
  await expect(page.getByRole("heading", { level: 1, name: "This job was called off" })).toBeVisible();
});

test("office takes the payment from the card", async ({ page }) => {
  const job = await quickJob("From the office");
  await signIn(page, owner);
  await page.goto(`/office/jobs/${job.id}`);
  const card = page.getByRole("region", { name: "Quick job", exact: true });
  await card.getByRole("link", { name: "Take payment" }).click();
  await page.getByLabel("Total for this job").fill("185");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Yes, show the code" }).click();
  await expect(theCode(page, "$185.00")).toBeVisible(FOLLOWS);
  await page.getByRole("button", { name: "Not by card?" }).click();
  await page.getByRole("link", { name: "Record it on the job" }).click();
  await expect(card.getByRole("link", { name: "Show the code" })).toBeVisible();
  await expect(card.getByRole("button", { name: /^Record a check or cash/ })).toBeVisible();
});

test("an ordinary job has no Take payment screen", async ({ page }) => {
  const id = await createJob(`Ordinary ${RUN}`);
  await signIn(page, office);
  await page.goto(`/office/jobs/${id}/pay`);
  await expect(page).toHaveURL(new RegExp(`/office/jobs/${id}$`));
});
