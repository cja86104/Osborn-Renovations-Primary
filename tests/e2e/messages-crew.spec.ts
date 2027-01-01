// Messages for crew (Phase 6A spec §7, §8; locked mockups Crew, CrewThread and States), on a phone and a desktop.
import { expect, test, type Page } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { addMemberAsFixture, createIdentity, createJob, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import { signIn } from "./support/auth";
import { conversationOf, messagesIn, writeMessage } from "./support/messages";

const RUN = crypto.randomUUID().slice(0, 6);
const JOB = `Camp Hill ${RUN}`;
/** A check every 5 seconds, and the answer itself. */
const NEWS = { timeout: 20_000 };
let owner: TestIdentity;
let office: TestIdentity;
let crew: TestIdentity;
let other: TestIdentity;
let job = "";

test.beforeAll(async () => {
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner", displayName: `Jon${RUN} Owner` });
  office = await createIdentity({ role: "office", displayName: "Karen Bell" });
});
// Its own people and job for each test: a conversation is one per job, and per person.
test.beforeEach(async () => {
  crew = await createIdentity({ role: "crew", displayName: "Marcus Tate" });
  other = await createIdentity({ role: "crew_lead", displayName: "Ben Kowalski" });
  job = await createJob(JOB);
  for (const person of [crew, other]) await addMemberAsFixture(job, person.id);
});
test.afterAll(disposeIdentities);

const bar = (page: Page) => page.getByRole("navigation", { name: "Main" });
const log = (page: Page) => page.getByRole("log", { name: "Messages" });
const openFromBar = async (page: Page, name: string | RegExp) => {
  await bar(page).getByRole("link", { name: /Messages/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Messages" })).toBeVisible();
  await page.getByRole("link", { name }).click();
};

test("crew write to the office and see the answer without reloading", async ({ page }) => {
  await signIn(page, crew);
  await openFromBar(page, /^The office/);
  await expect(page.getByRole("heading", { level: 1, name: "The office" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nothing here yet" })).toBeVisible();
  await page.getByLabel("Write to the office").fill("Running 15 late, 81 is backed up.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log(page)).toContainText("Running 15 late, 81 is backed up.");
  await expect(page.getByLabel("Write to the office")).toHaveValue("");
  await expect(log(page).getByText(/^\d:\d\d left$/)).toBeVisible();
  const conversation = await conversationOf({ person: crew.id });
  await writeMessage(office, { conversation: conversation ?? "" }, "Thanks for letting us know.");
  await expect(log(page)).toContainText("Thanks for letting us know.", NEWS);
  await expect(log(page)).toContainText("Karen Bell · Office");
  // The address of one nobody had written in goes on to the real one.
  await page.reload();
  await expect(page).toHaveURL(new RegExp(`/field/messages/${conversation ?? "none"}$`));
  await expect(log(page)).toContainText("Thanks for letting us know.");
});

test("crew write to an owner, and it says who will see it", async ({ page }) => {
  await signIn(page, crew);
  await page.goto("/field/messages/new?kind=direct");
  const name = `Jon${RUN}`;
  await page.getByText(name, { exact: true }).click();
  await expect(page.getByText(`${name} and the office will see this.`)).toBeVisible();
  await page.getByLabel(`Write to ${name}`).fill("Can I take Friday off?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log(page)).toContainText("Can I take Friday off?");
  const [sent] = await messagesIn((await conversationOf({ person: crew.id })) ?? "");
  expect(sent?.for_owner).toBe(owner.id);
});

test("a job team conversation: everyone on the job, with no one to pick", async ({ page }) => {
  await writeMessage(other, { kind: "team", job }, "Trim is in the garage.");
  await signIn(page, crew);
  await bar(page).getByRole("link", { name: /Messages/ }).click();
  const card = page.getByRole("link", { name: new RegExp(`^${JOB}`) });
  await expect(card).toContainText("Everyone on the job and the office");
  await expect(card).toContainText("Ben: Trim is in the garage.");
  await expect(card).toContainText("New");
  await card.click();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await page.getByLabel("Write to everyone on the job").fill("Got it.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log(page)).toContainText("Got it.");
});

test("New shows in the bar and goes once read", async ({ page }) => {
  const conversation = await writeMessage(office, { kind: "direct", person: crew.id }, "Call me when you can.");
  await signIn(page, crew);
  const tile = bar(page).getByRole("link", { name: /Messages/ });
  await expect(tile).toContainText("New");
  await page.goto(`/field/messages/${conversation}`);
  await expect(log(page)).toContainText("Call me when you can.");
  await expect(tile).not.toContainText("New", NEWS);
  await page.goto("/field");
  await expect(tile).not.toContainText("New");
});

test("a failed send keeps the words, and Try again sends them once", async ({ page }) => {
  await signIn(page, crew);
  await page.goto("/field/messages/new?kind=direct");
  const box = page.getByLabel("Write to the office");
  await box.fill("The side gate is locked.");
  // The message is saved and its answer is lost: the worst case, since trying again must not send a second.
  await page.route("**/api/messages/send", async (route) => {
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Your message didn’t send. It’s still here.")).toBeVisible();
  await expect(box).toHaveValue("The side gate is locked.");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(box).toHaveValue("");
  await expect(log(page).getByText("The side gate is locked.")).toHaveCount(1);
  expect(await messagesIn((await conversationOf({ person: crew.id })) ?? "")).toHaveLength(1);
});

test("what was typed is still there after leaving the page", async ({ page }) => {
  await signIn(page, crew);
  await page.goto("/field/messages/new?kind=direct");
  await page.getByLabel("Write to the office").fill("Half a thought");
  await page.getByRole("link", { name: "Back to Messages" }).click();
  await page.getByRole("link", { name: /^The office/ }).click();
  await expect(page.getByLabel("Write to the office")).toHaveValue("Half a thought");
});

test("with no signal it says it can't check, and comes back by itself", async ({ page, context }) => {
  await signIn(page, crew);
  await page.goto("/field/messages/new?kind=direct");
  await page.getByLabel("Write to the office").fill("Still typing");
  await context.setOffline(true);
  const status = page.getByRole("status").filter({ hasText: "Can’t check for new messages" });
  await expect(status).toContainText(/Last checked \d{1,2}:\d{2} (AM|PM)/, NEWS);
  await expect(page.getByLabel("Write to the office")).toHaveValue("Still typing");
  await context.setOffline(false);
  await expect(status).toHaveCount(0, NEWS);
});

test("a new message never touches what is being typed or moves the page", async ({ page }) => {
  for (let i = 1; i <= 24; i++) await writeMessage(i % 2 === 0 ? office : other, { kind: "team", job }, `Line ${String(i)} of the day's plan for this job.`);
  const conversation = (await conversationOf({ job, kind: "team" })) ?? "";
  await signIn(page, crew);
  await page.goto(`/field/messages/${conversation}`);
  const box = page.getByLabel("Write to everyone on the job");
  await expect(log(page).getByText("Line 24 of")).toBeInViewport();
  await box.click();
  await box.pressSequentially("I have the ladder");
  const before = (await box.boundingBox())?.y ?? 0;
  await writeMessage(office, { conversation }, "One more thing.");
  await expect(log(page).getByText("One more thing.")).toBeInViewport(NEWS);
  expect(Math.abs(((await box.boundingBox())?.y ?? 0) - before)).toBeLessThanOrEqual(2);
  await expect(box).toHaveValue("I have the ladder");
  await expect(box).toBeFocused();
  // Scrolled up to read: nothing moves, and a button says there is more.
  await page.evaluate(() => { window.scrollTo(0, 0); });
  await expect(log(page).getByText("Line 1 of")).toBeInViewport();
  await writeMessage(office, { conversation }, "And another.");
  const more = page.getByRole("button", { name: "New messages" });
  await expect(more).toBeVisible(NEWS);
  await expect(log(page).getByText("Line 1 of")).toBeInViewport();
  await more.click();
  await expect(log(page).getByText("And another.")).toBeInViewport();
  await expect(more).toHaveCount(0);
});

test("earlier messages load above, and the place stays", async ({ page }) => {
  // Past the 50 a page holds. Two people write them: each may send 30 a minute.
  const clerk = await createIdentity({ role: "office", displayName: "Pat Clerk" });
  const conversation = await writeMessage(clerk, { kind: "team", job }, "Entry 1.");
  for (let i = 2; i <= 28; i++) await writeMessage(clerk, { conversation }, `Entry ${String(i)}.`);
  for (let i = 29; i <= 56; i++) await writeMessage(other, { conversation }, `Entry ${String(i)}.`);
  await signIn(page, crew);
  await page.goto(`/field/messages/${conversation}`);
  await expect(log(page).getByText("Entry 56.")).toBeInViewport();
  await expect(log(page).getByText("Entry 7.", { exact: true })).toBeAttached();
  await expect(log(page).getByText("Entry 6.", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Earlier messages" }).click();
  await expect(log(page).getByText("Entry 1.", { exact: true })).toBeAttached();
  await expect(page.getByRole("button", { name: "Earlier messages" })).toHaveCount(0);
  await expect(log(page).getByText("Entry 7.", { exact: true })).toBeInViewport();
});

test("taken off the job while it is open", async ({ page }) => {
  const conversation = await writeMessage(other, { kind: "team", job }, "Lockbox is by the door.");
  await signIn(page, crew);
  await page.goto(`/field/messages/${conversation}`);
  await expect(log(page)).toContainText("Lockbox is by the door.");
  const off = await adminClient().from("job_members").update({ removed_at: new Date().toISOString() }).eq("job_id", job).eq("user_id", crew.id).select("user_id");
  expect(off.data).toHaveLength(1);
  await expect(page.getByText("You can’t open this conversation any more.", { exact: false })).toBeVisible(NEWS);
  await expect(page.getByText("Lockbox is by the door.")).toHaveCount(0);
  await page.getByRole("link", { name: "Back to Messages" }).last().click();
  await expect(page.getByRole("link", { name: new RegExp(JOB) })).toHaveCount(0);
});

test("another person's conversation address says it isn't here", async ({ page }) => {
  const theirs = await writeMessage(other, { kind: "direct", person: other.id }, "About my pay.");
  await signIn(page, crew);
  for (const address of [theirs, crypto.randomUUID(), "nonsense"]) {
    const response = await page.goto(`/field/messages/${address}`);
    expect(response?.status()).toBe(404);
    await expect(page.getByText("This conversation isn’t here.", { exact: false })).toBeVisible();
    await expect(page.getByText("About my pay.")).toHaveCount(0);
  }
  // Another area's address goes to their own.
  await page.goto("/portal/messages");
  await expect(page).toHaveURL(/\/field\/messages$/);
});

test("a long conversation keeps its name and the way back in view", async ({ page }) => {
  let conversation = await writeMessage(other, { kind: "team", job }, "First.");
  for (let i = 2; i <= 12; i++) conversation = await writeMessage(other, { conversation }, `Line ${String(i)}.\n\nAnd more.`);
  await signIn(page, crew);
  await page.goto(`/field/messages/${conversation}`);
  await expect(log(page).getByText("Line 12.")).toBeInViewport();
  const heading = page.getByRole("heading", { level: 1, name: new RegExp(`^${JOB}`) });
  const back = page.getByRole("link", { name: "Back to Messages" });
  for (const part of [heading, back]) await expect(part).toBeInViewport({ ratio: 1 });
  // In view and not behind the bar above it.
  await back.click({ trial: true });
  await back.click();
  await expect(page).toHaveURL(/\/field\/messages$/);
});
