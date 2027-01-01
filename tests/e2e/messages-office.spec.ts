// The office inbox (Phase 6A spec §6; locked mockups Main, InboxPhone, ThreadPhone and Office), on a phone and a desktop.
import { expect, test, type Page } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { addMemberAsFixture, createIdentity, createJob, createSubCompany, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import { signIn } from "./support/auth";
import { messagesIn, writeMessage } from "./support/messages";

const RUN = crypto.randomUUID().slice(0, 6);
const NEWS = { timeout: 30_000 };
const JOB = `Boiling Springs ${RUN}`;
const COMPANY = `Ridgeway ${RUN}`;
let owner: TestIdentity;
let office: TestIdentity;
let crew: TestIdentity;
let sub: TestIdentity;
let homeowner: TestIdentity;
let job = "";
let company = "";

test.beforeAll(async () => {
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner", displayName: `Jon${RUN} Owner` });
  office = await createIdentity({ role: "office", displayName: `Karen Bell` });
});
test.beforeEach(async () => {
  const tag = crypto.randomUUID().slice(0, 4);
  company = await createSubCompany(COMPANY, "Plumbing");
  crew = await createIdentity({ role: "crew", displayName: `Marcus T${tag}` });
  sub = await createIdentity({ role: "sub", displayName: "Luis Ortega", subCompanyId: company });
  homeowner = await createIdentity({ role: "homeowner", displayName: `Dana M${tag}` });
  job = await createJob(JOB);
  for (const person of [crew, sub, homeowner]) await addMemberAsFixture(job, person.id);
});
test.afterEach(async () => {
  // Each test's conversations go before the next one's: names are shared within a run.
  const { removeConversationsOf } = await import("../integration/support/messages");
  await removeConversationsOf({ jobs: [job], people: [crew.id] });
});
test.afterAll(disposeIdentities);

const nameOf = async (who: TestIdentity) => (await adminClient().from("profiles").select("display_name").eq("id", who.id).single()).data?.display_name ?? "";
const log = (page: Page) => page.getByRole("log", { name: "Messages" });
const inbox = (page: Page) => page.getByRole("region", { name: "Messages" });
const isPhone = (name: string) => name === "iphone-webkit";
const send = async (page: Page, words: string) => {
  await page.getByRole("textbox", { name: /^Write to/ }).fill(words);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log(page)).toContainText(words);
};
/** Back to the list: its own page on a phone, beside the conversation on a desktop. */
const list = async (page: Page, project: string) => {
  if (isPhone(project)) await page.getByRole("link", { name: "Back to Messages" }).click();
  await expect(inbox(page)).toBeVisible();
};

test("office answers crew, a trade partner and a homeowner from one screen", async ({ page }, info) => {
  await writeMessage(crew, { kind: "direct", person: crew.id }, "Can I take Friday off?");
  const partner = await writeMessage(sub, { kind: "company", job, company }, "Rough-in is done.");
  await writeMessage(homeowner, { kind: "homeowner", job }, "Is this the right side?");
  await signIn(page, office);
  await page.goto("/office/messages");
  const waiting = page.getByRole("list", { name: "Needs an answer" });
  for (const [title, line, words, reply] of [
    [await nameOf(crew), "Crew · direct", "Can I take Friday off?", "Yes, Friday is fine."],
    [COMPANY, `Trade partner · ${JOB}`, "Luis: Rough-in is done.", "Great, the inspector is booked."],
    [await nameOf(homeowner), `Homeowner · ${JOB}`, "Dana: Is this the right side?", "Yes, it is."],
  ] as const) {
    const row = waiting.getByRole("link", { name: new RegExp(`^${title}`) });
    await expect(row).toContainText(line);
    await expect(row).toContainText(words);
    await row.click();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await send(page, reply);
    await list(page, info.project.name);
    // Answered: it leaves that part of the list by itself.
    await expect(waiting.getByRole("link", { name: new RegExp(`^${title}`) })).toHaveCount(0, NEWS);
  }
  expect((await messagesIn(partner)).map((m) => m.body)).toEqual(["Rough-in is done.", "Great, the inspector is booked."]);
});

test("a reply shows who sent it, on the office's side", async ({ page }) => {
  const conversation = await writeMessage(homeowner, { kind: "homeowner", job }, "When do you start?");
  await writeMessage(owner, { conversation }, "Monday at 8.");
  await signIn(page, office);
  await page.goto(`/office/messages/${conversation}`);
  const reply = log(page).getByRole("article").filter({ hasText: "Monday at 8." });
  await expect(reply).toContainText(`Jon${RUN} Owner · Owner`);
  const [ours, theirs] = [await reply.boundingBox(), await log(page).getByRole("article").filter({ hasText: "When do you start?" }).boundingBox()];
  expect((ours?.x ?? 0) + (ours?.width ?? 0)).toBeGreaterThan((theirs?.x ?? 0) + (theirs?.width ?? 0));
  // Someone else's message is theirs to change, whatever side it is on.
  await expect(page.getByRole("button", { name: "Unsend" })).toHaveCount(0);
});

test("No reply needed clears it, a new message brings it back", async ({ page }, info) => {
  const conversation = await writeMessage(crew, { kind: "direct", person: crew.id }, "Thanks!");
  const title = new RegExp(`^${await nameOf(crew)}`);
  await signIn(page, office);
  await page.goto(`/office/messages/${conversation}`);
  const button = page.getByRole("button", { name: "No reply needed" });
  await button.click();
  await expect(button).toHaveCount(0);
  await list(page, info.project.name);
  const waiting = page.getByRole("list", { name: "Needs an answer" });
  await expect(page.getByRole("list", { name: "Answered" }).getByRole("link", { name: title })).toBeVisible(NEWS);
  await expect(waiting.getByRole("link", { name: title })).toHaveCount(0);
  await writeMessage(crew, { conversation }, "One more thing.");
  await expect(waiting.getByRole("link", { name: title })).toContainText("One more thing.", NEWS);
  await waiting.getByRole("link", { name: title }).click();
  await expect(button).toBeVisible();
});

test("a long conversation keeps its name and No reply needed in view", async ({ page }, info) => {
  const conversation = await writeMessage(homeowner, { kind: "homeowner", job }, "First.");
  for (const n of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) await writeMessage(n % 2 === 0 ? owner : homeowner, { conversation }, `Line ${String(n)}.\n\nAnd more.`);
  await writeMessage(homeowner, { conversation }, "Last.");
  await signIn(page, office);
  await page.goto(`/office/messages/${conversation}`);
  await expect(log(page).getByText("Last.")).toBeInViewport();
  await expect(page.getByRole("heading", { level: 1, name: await nameOf(homeowner) })).toBeInViewport();
  // On a phone each conversation is its own page, so the way back stays too, in front of anything above it.
  if (isPhone(info.project.name)) await page.getByRole("link", { name: "Back to Messages" }).click({ trial: true });
  await expect(page.getByRole("button", { name: "No reply needed" })).toBeInViewport();
});

test("the owner's own filter shows only what is for them", async ({ page }, info) => {
  const { signInAs } = await import("../integration/support/identities");
  const marked = await (await signInAs(crew)).rpc("send_message", { p_id: crypto.randomUUID(), p_to: { kind: "direct", person: crew.id }, p_body: "About my pay.", p_for_owner: owner.id });
  expect(marked.error).toBeNull();
  await writeMessage(homeowner, { kind: "homeowner", job }, "Which side?");
  await signIn(page, owner);
  await page.goto("/office/messages");
  const label = `For Jon${RUN}`;
  if (isPhone(info.project.name)) await page.getByRole("combobox", { name: "Show" }).selectOption({ label: `${label} (1)` });
  else await page.getByRole("navigation", { name: "Show" }).getByRole("link", { name: `${label} 1` }).click();
  await expect(page).toHaveURL(/\?show=for-me$/);
  const rows = inbox(page).getByRole("list").getByRole("link");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("About my pay.");
  await expect(rows.getByText(label, { exact: true })).toBeVisible();
  await rows.click();
  await expect(log(page).getByText(label, { exact: true })).toBeVisible();
  // The filter is still on, back at the list.
  await expect(page).toHaveURL(/\?show=for-me$/);
});

test("finds a conversation by person or job", async ({ page }, info) => {
  test.skip(isPhone(info.project.name), "the box is on the desktop, as drawn");
  await writeMessage(sub, { kind: "company", job, company }, "Rough-in is done.");
  await signIn(page, office);
  await page.goto("/office/messages");
  const box = page.getByLabel("Find a person or job");
  for (const words of ["Luis Ort", COMPANY.toLowerCase(), JOB]) {
    await box.fill(words);
    await expect(inbox(page).getByRole("link", { name: new RegExp(`^${COMPANY}`) }).first()).toBeVisible();
  }
  await box.fill(`nobody ${RUN}`);
  await expect(inbox(page).getByText(`Nothing matches “nobody ${RUN}”.`)).toBeVisible();
});

test("a new message in two steps, and it says who will see it", async ({ page }) => {
  await signIn(page, office);
  await page.goto("/office/messages");
  await page.getByRole("link", { name: "New message" }).click();
  await page.getByLabel("Find a job or a crew member").fill(JOB);
  await page.getByRole("link", { name: new RegExp(`^${JOB}`) }).first().click();
  await expect(page.getByRole("heading", { name: JOB })).toBeVisible();
  await page.getByRole("radio", { name: new RegExp(COMPANY) }).check();
  await expect(page.getByText(`Only ${COMPANY} and the office will see this.`)).toBeVisible();
  await page.getByRole("button", { name: "Write message" }).click();
  await expect(page.getByRole("heading", { level: 1, name: COMPANY })).toBeVisible();
  await expect(page.getByText(`Only ${COMPANY} and the office will see this.`)).toBeVisible();
  await send(page, "Can you start Monday?");
  // And one person, in one step.
  const name = await nameOf(crew);
  await page.goto("/office/messages/new");
  await page.getByLabel("Find a job or a crew member").fill(name);
  await page.getByRole("link", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByLabel("Write to Marcus")).toBeVisible();
});

test("the job panel lists its conversations and starts one", async ({ page }) => {
  await signIn(page, office);
  await page.goto(`/office/jobs/${job}`);
  const card = page.getByRole("region", { name: "Messages" });
  await expect(card).toContainText("Nobody has written about this job yet.");
  await writeMessage(sub, { kind: "company", job, company }, "Rough-in is done.");
  await writeMessage(office, { kind: "team", job }, "Lumber lands at 7 tomorrow, so the driveway has to be clear and the side gate left open for the truck.");
  await page.reload();
  // A long message is cut short; it never makes the panel wider than the screen.
  const [box, screen] = [await card.boundingBox(), page.viewportSize()];
  expect((box?.x ?? 0) + (box?.width ?? Infinity)).toBeLessThanOrEqual(screen?.width ?? 0);
  await expect(card).toContainText("1 needs an answer");
  await expect(card.getByRole("link", { name: /^Job team/ })).toContainText("Marcus");
  await expect(card.getByRole("listitem").first()).toContainText(COMPANY);
  await card.getByRole("link", { name: "New message" }).click();
  await expect(page.getByRole("radio", { name: /The homeowner/ })).toBeVisible();
  await page.goBack();
  await card.getByRole("link", { name: new RegExp(`^${COMPANY}`) }).click();
  await expect(log(page)).toContainText("Rough-in is done.");
});

test("on a phone it is in More, tagged New; on a desktop on the rail", async ({ page }, info) => {
  await writeMessage(crew, { kind: "direct", person: crew.id }, "Hello?");
  await signIn(page, office);
  const nav = page.getByRole("navigation", { name: "Main" });
  if (isPhone(info.project.name)) {
    await expect(nav.getByRole("button", { name: /More/ })).toContainText("New");
    await nav.getByRole("button", { name: /More/ }).click();
    const item = page.getByRole("dialog").getByRole("link", { name: /Messages/ });
    await expect(item).toContainText("New");
    await item.click();
  } else {
    const tile = nav.getByRole("link", { name: /Messages/ });
    await expect(tile).toContainText("New");
    await tile.click();
  }
  await expect(page).toHaveURL(/\/office\/messages$/);
  await expect(page.getByRole("list", { name: "Needs an answer" })).toBeVisible();
});

test("homeowner emails off is said, with the switch for an owner", async ({ page }) => {
  const settings = await adminClient().from("company_lead_settings").select("homeowner_messages_enabled").maybeSingle();
  const was = settings.data?.homeowner_messages_enabled ?? false;
  const conversation = await writeMessage(homeowner, { kind: "homeowner", job }, "Hello?");
  try {
    if (was) await adminClient().from("company_lead_settings").update({ homeowner_messages_enabled: false }).eq("id", true);
    await signIn(page, owner);
    await page.goto(`/office/messages/${conversation}`);
    await expect(page.getByText("Homeowner emails are off. Dana will only see this when they open the portal.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Open the switch in Settings" })).toHaveAttribute("href", "/office/settings/leads");
  } finally {
    if (was) await adminClient().from("company_lead_settings").update({ homeowner_messages_enabled: true }).eq("id", true);
  }
});
