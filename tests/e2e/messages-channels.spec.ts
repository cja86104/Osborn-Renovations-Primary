// Private channels (Phase 6A spec §6, §11; locked mockup Channels), on a phone and a desktop.
import { expect, test, type Page } from "@playwright/test";
import { ensureCompanySettings } from "../integration/support/company";
import { addMemberAsFixture, createIdentity, createJob, createSubCompany, disposeIdentities, signInAs, type TestIdentity } from "../integration/support/identities";
import { signIn } from "./support/auth";
import { writeMessage } from "./support/messages";

const RUN = crypto.randomUUID().slice(0, 6);
const NEWS = { timeout: 30_000 };
let owner: TestIdentity;
let office: TestIdentity;
let lead: TestIdentity;
let sub: TestIdentity;
let name = "";

test.beforeAll(async () => {
  await ensureCompanySettings();
  office = await createIdentity({ role: "office", displayName: `Karen ${RUN}` });
  lead = await createIdentity({ role: "crew_lead", displayName: `Ben ${RUN}` });
  sub = await createIdentity({ role: "sub", displayName: `Luis ${RUN}`, subCompanyId: await createSubCompany(`Ridgeway ${RUN}`, "Plumbing") });
  const job = await createJob(`Camp Hill ${RUN}`);
  for (const person of [lead, sub]) await addMemberAsFixture(job, person.id);
});
// An owner of its own for each test: how many owners a channel has decides what can be done.
test.beforeEach(async () => {
  owner = await createIdentity({ role: "owner", displayName: `John ${RUN}` });
  name = `Leadership ${crypto.randomUUID().slice(0, 4)}`;
});
test.afterAll(disposeIdentities);

const log = (page: Page) => page.getByRole("log", { name: "Messages" });
const send = async (page: Page, words: string) => {
  await page.getByRole("textbox", { name: /^Write to/ }).fill(words);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log(page)).toContainText(words);
};
const rows = (page: Page) => page.getByRole("region", { name: "Messages" }).getByRole("link", { name: new RegExp(`^${name}`) });
/** One made through the same function the screen uses. */
async function channel(people: TestIdentity[]): Promise<string> {
  const { data, error } = await (await signInAs(owner)).rpc("create_channel", { p_name: name, p_people: people.map((p) => p.id) });
  if (error !== null) throw new Error(error.message);
  return data;
}

test("an owner makes one, and the people in it write to each other", async ({ page, browser }) => {
  await signIn(page, owner);
  await page.goto("/office/messages?show=private");
  await expect(page.getByText("You aren’t in a private channel.")).toBeVisible();
  await page.getByRole("link", { name: "New private channel" }).click();
  await expect(page.getByText("Only the people you pick can see it, or know it’s there. Office staff can’t, unless you pick them.")).toBeVisible();
  // Refused without a name, and the picks stay.
  await page.getByRole("checkbox", { name: new RegExp(`Ben ${RUN}.*Crew lead`) }).check();
  await page.getByRole("button", { name: "Make channel" }).click();
  await expect(page.getByRole("alert")).toContainText("Give the channel a name");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await expect(page.getByRole("checkbox", { name: new RegExp(`Ben ${RUN}`) })).toBeChecked();
  await page.getByRole("button", { name: "Make channel" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByRole("paragraph").filter({ hasText: "Private · you, Ben" })).toBeVisible();
  await expect(page.getByText("Only the people in this channel will see this.")).toBeVisible();
  await send(page, "Who can cover Camp Hill?");
  const theirs = await (await browser.newContext()).newPage();
  await signIn(theirs, lead);
  await theirs.goto("/field/messages");
  await theirs.getByRole("link", { name: new RegExp(`^${name}`) }).click();
  await expect(log(theirs)).toContainText("Who can cover Camp Hill?");
  // Someone in it who isn't an owner runs nothing.
  await expect(theirs.getByRole("link", { name: "People" })).toHaveCount(0);
  await send(theirs, "I can.");
  await expect(log(page)).toContainText("I can.", NEWS);
  await theirs.context().close();
});

test("office not in it see nothing in the inbox, the filter, or at its address", async ({ page }) => {
  const id = await channel([lead]);
  await writeMessage(lead, { conversation: id }, `Secret ${name}`);
  await signIn(page, office);
  for (const address of ["/office/messages", "/office/messages?show=private"]) {
    await page.goto(address);
    await expect(page.getByRole("region", { name: "Messages" })).toBeVisible();
    await expect(page.getByText(name)).toHaveCount(0);
  }
  await expect(page.getByRole("link", { name: "New private channel" })).toHaveCount(0);
  for (const address of [`/office/messages/${id}`, `/office/messages/${id}/people`]) {
    expect((await page.goto(address))?.status()).toBe(404);
    const words = await page.locator("main").innerText();
    // Exactly what an address that never existed says.
    expect((await page.goto(address.replace(id, crypto.randomUUID())))?.status()).toBe(404);
    expect(await page.locator("main").innerText()).toBe(words);
  }
  await page.goto("/office/messages/channel");
  await expect(page).toHaveURL(/\/office\/messages$/);
});

test("adding someone warns first, then they see what was said", async ({ page, browser }) => {
  const id = await channel([lead]);
  await writeMessage(owner, { conversation: id }, "Said before.");
  await signIn(page, owner);
  await page.goto(`/office/messages/${id}?show=private`);
  await page.getByRole("link", { name: "People" }).click();
  // The list beside it still shows what it did.
  await expect(page).toHaveURL(/\/people\?show=private$/);
  await expect(page.getByRole("heading", { name: `People in ${name}` })).toBeVisible();
  await page.getByRole("button", { name: "Add someone" }).click();
  await page.getByRole("button", { name: new RegExp(`Luis ${RUN}.*Ridgeway ${RUN}`) }).click();
  await expect(page.getByRole("heading", { name: `Add Luis ${RUN}?` })).toBeVisible();
  await expect(page.getByText("They will see everything already in this channel.")).toBeVisible();
  await page.getByRole("button", { name: "Add Luis" }).click();
  await expect(page.getByRole("list", { name: "People" }).getByRole("listitem").filter({ hasText: `Luis ${RUN}` })).toBeVisible();
  const theirs = await (await browser.newContext()).newPage();
  await signIn(theirs, sub);
  await theirs.goto(`/sub/messages/${id}`);
  await expect(log(theirs)).toContainText("Said before.");
  await theirs.context().close();
});

test("removing someone while they have it open", async ({ page, browser }) => {
  const id = await channel([lead]);
  await writeMessage(owner, { conversation: id }, "Hello.");
  const theirs = await (await browser.newContext()).newPage();
  await signIn(theirs, lead);
  await theirs.goto(`/field/messages/${id}`);
  await expect(log(theirs)).toContainText("Hello.");
  await signIn(page, owner);
  await page.goto(`/office/messages/${id}/people`);
  await page.getByRole("button", { name: `Remove Ben ${RUN}` }).click();
  await expect(page.getByRole("list", { name: "People" }).getByText(`Ben ${RUN}`)).toHaveCount(0);
  await expect(theirs.getByText("You can’t open this conversation any more.")).toBeVisible(NEWS);
  await expect(log(theirs)).toHaveCount(0);
  await theirs.context().close();
});

test("the last owner has no Remove, and can leave once there is another", async ({ page }) => {
  const second = await createIdentity({ role: "owner", displayName: `Mary ${RUN}` });
  const id = await channel([lead]);
  await signIn(page, owner);
  await page.goto(`/office/messages/${id}/people`);
  await expect(page.getByText("A channel always keeps an owner")).toBeVisible();
  await expect(page.getByRole("button", { name: "Leave" })).toHaveCount(0);
  await page.getByRole("button", { name: "Add someone" }).click();
  await page.getByRole("button", { name: new RegExp(`Mary ${RUN}`) }).click();
  await page.getByRole("button", { name: "Add Mary" }).click();
  await page.getByRole("button", { name: "Leave" }).click();
  await expect(page.getByText("You won’t be able to open it again unless another owner adds you.")).toBeVisible();
  await page.getByRole("button", { name: "Leave channel" }).click();
  await expect(page).toHaveURL(/\/office\/messages$/);
  const { data } = await (await signInAs(second)).rpc("channel_people", { p_conversation: id });
  expect((data as { name: string }[]).map((p) => p.name).sort()).toEqual([`Ben ${RUN}`, `Mary ${RUN}`]);
});

test("closed: read, not written", async ({ page }) => {
  const id = await channel([lead]);
  await writeMessage(owner, { conversation: id }, "Done here.");
  await signIn(page, owner);
  await page.goto(`/office/messages/${id}/people`);
  await page.getByRole("button", { name: "Close this channel" }).click();
  await expect(page.getByText("This can’t be undone.")).toBeVisible();
  await page.getByRole("button", { name: "Close channel" }).click();
  await expect(page.getByRole("button", { name: "Add someone" })).toHaveCount(0);
  await page.getByRole("link", { name: `Back to ${name}` }).click();
  await expect(log(page)).toContainText("Done here.");
  await expect(page.getByText("This channel is closed. You can still read it, but nobody can write in it.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: /^Write to/ })).toHaveCount(0);
});

test("crew and a trade partner find theirs in Messages", async ({ page }) => {
  const id = await channel([lead, sub]);
  await writeMessage(owner, { conversation: id }, "Welcome.");
  for (const [person, area] of [[lead, "field"], [sub, "sub"]] as const) {
    await page.context().clearCookies();
    await signIn(page, person);
    await page.goto(`/${area}/messages`);
    await expect(page.getByRole("heading", { name: "Private channels" })).toBeVisible();
    await page.getByRole("link", { name: new RegExp(`^${name}`) }).click();
    await expect(log(page)).toContainText("Welcome.");
  }
});

test("with no signal, making one keeps the name and the picks", async ({ page }) => {
  await signIn(page, owner);
  await page.goto("/office/messages/channel");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("checkbox", { name: new RegExp(`Ben ${RUN}`) }).check();
  await expect(page.getByRole("button", { name: "Make channel" })).toBeEnabled();
  await page.waitForLoadState("networkidle");
  await page.route("**/office/messages/channel.data*", (route) => route.abort());
  await page.getByRole("button", { name: "Make channel" }).click();
  await expect(page.getByRole("alert")).toContainText("Check your signal");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(name);
  await page.unroute("**/office/messages/channel.data*");
  await page.getByRole("button", { name: "Make channel" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await page.goto("/office/messages?show=private");
  await expect(rows(page)).toHaveCount(1);
});
