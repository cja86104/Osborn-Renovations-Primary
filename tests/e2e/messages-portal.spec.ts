// Messages for trade partners and homeowners (Phase 6A spec §7, §8; locked mockups Partner, Homeowner and States).
import { expect, test, type Locator, type Page } from "@playwright/test";
import sharp from "sharp";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { addMemberAsFixture, createIdentity, createJob, createSubCompany, disposeIdentities, signInAs, type TestIdentity } from "../integration/support/identities";
import { signIn } from "./support/auth";
import { conversationOf, messagesIn, writeMessage } from "./support/messages";
import { expectImageLoaded } from "./support/style";

const RUN = crypto.randomUUID().slice(0, 6);
const NEWS = { timeout: 20_000 };
const PDF = Buffer.from("%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
let office: TestIdentity;
let sub: TestIdentity;
let homeowner: TestIdentity;
let photo: Buffer;
let job = "";
let company = "";

test.beforeAll(async () => {
  await ensureCompanySettings();
  photo = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#8a6d3b" } }).jpeg().toBuffer();
  office = await createIdentity({ role: "office", displayName: "Karen Bell" });
});
test.beforeEach(async () => {
  company = await createSubCompany(`Ridgeway ${RUN}`, "Plumbing");
  sub = await createIdentity({ role: "sub", displayName: "Luis Ortega", subCompanyId: company });
  homeowner = await createIdentity({ role: "homeowner", displayName: "Dana Miller" });
  job = await createJob(`Boiling Springs ${RUN}`);
  for (const person of [sub, homeowner]) await addMemberAsFixture(job, person.id);
});
test.afterAll(disposeIdentities);

const bar = (page: Page) => page.getByRole("navigation", { name: "Main" });
const log = (page: Page) => page.getByRole("log", { name: "Messages" });
/** Picks files as a person does: once the button that opens the picker is on. */
async function pick(page: Page, files: { name: string; mimeType: string; buffer: Buffer }[]): Promise<void> {
  await expect(page.getByRole("button", { name: "Photo or PDF" })).toBeEnabled();
  await page.getByLabel("Photos or PDFs").setInputFiles(files);
}

test("a trade partner sends a photo and a PDF", async ({ page }) => {
  await signIn(page, sub);
  await page.getByRole("link", { name: "Message the office" }).click();
  await page.getByRole("link", { name: new RegExp(`^Boiling Springs ${RUN}`) }).click();
  await expect(page.getByText(`Ridgeway ${RUN} and the office`)).toBeVisible();
  await pick(page, [
    { name: "pipes.jpg", mimeType: "image/jpeg", buffer: photo },
    { name: "Fixture list.pdf", mimeType: "application/pdf", buffer: PDF },
  ]);
  await expect(page.getByRole("list", { name: "Files" }).getByText("Done")).toHaveCount(2, NEWS);
  await page.getByLabel("Write to the office").fill("Rough-in is done.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log(page)).toContainText("Rough-in is done.");
  await expectImageLoaded(log(page).getByRole("img", { name: "Photo from you" }));
  const pdf = log(page).getByRole("link", { name: /Fixture list\.pdf/ });
  await expect(pdf).toContainText("1 KB");
  expect((await page.request.get((await pdf.getAttribute("href")) ?? "")).ok()).toBe(true);
  await expect(page.getByRole("list", { name: "Files" })).toHaveCount(0);
});

test("a file that can't go is said, and can be taken off", async ({ page }) => {
  await signIn(page, sub);
  await page.goto(`/sub/messages/new?kind=company&job=${job}`);
  await pick(page, [
    { name: "Walkthrough.mov", mimeType: "video/quicktime", buffer: Buffer.from("not a film") },
    { name: "pipes.jpg", mimeType: "image/jpeg", buffer: photo },
  ]);
  await expect(page.getByText("Walkthrough.mov can’t be sent. Use a photo or a PDF, up to 25 MB.")).toBeVisible();
  await expect(page.getByText("Done", { exact: true })).toBeVisible(NEWS);
  await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Take it off" }).click();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log(page).getByRole("img")).toHaveCount(1);
});

test("a failed send keeps the words and the files", async ({ page }) => {
  await signIn(page, sub);
  await page.goto(`/sub/messages/new?kind=company&job=${job}`);
  // The photo fails on its way first; the rest of the message waits for it.
  await page.route("**/storage/v1/object/upload/sign/**", (route) => route.abort(), { times: 1 });
  await pick(page, [{ name: "pipes.jpg", mimeType: "image/jpeg", buffer: photo }]);
  await expect(page.getByText("Photo 1 didn’t upload.", { exact: false })).toBeVisible(NEWS);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Done", { exact: true })).toBeVisible(NEWS);
  await page.getByLabel("Write to the office").fill("Both sides.");
  await page.route("**/api/messages/send", (route) => route.abort(), { times: 1 });
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Your message didn’t send. It’s still here.")).toBeVisible();
  await expect(page.getByLabel("Write to the office")).toHaveValue("Both sides.");
  await expect(page.getByText("Done", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(log(page)).toContainText("Both sides.");
  await expect(log(page).getByRole("img")).toHaveCount(1);
});

test("a homeowner writes, edits, then unsends", async ({ page }) => {
  await signIn(page, homeowner);
  await bar(page).getByRole("link", { name: /Messages/ }).click();
  await expect(page.getByText(`Boiling Springs ${RUN} · you and the office`)).toBeVisible();
  await page.getByLabel("Write to the office").fill("The inspector comes at 2.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log(page)).toContainText("The inspector comes at 2.");
  await log(page).getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Edit your message").fill("The inspector comes at 2:30.");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(log(page)).toContainText("The inspector comes at 2:30.");
  await expect(log(page).getByText("Edited", { exact: true })).toBeVisible();
  await log(page).getByRole("button", { name: "Unsend" }).click();
  await expect(log(page)).toContainText("You unsent a message");
  await expect(log(page)).not.toContainText("The inspector comes");
  const [kept] = await messagesIn((await conversationOf({ job, kind: "homeowner" })) ?? "");
  expect(kept?.body).toBeNull();
});

test("a homeowner's Messages follows the project they have open", async ({ page }) => {
  const second = await createJob(`Porch ${RUN}`);
  await addMemberAsFixture(second, homeowner.id);
  await writeMessage(office, { kind: "homeowner", job }, "The cabinets are in.");
  await signIn(page, homeowner);
  await page.goto(`/portal?job=${job}`);
  await bar(page).getByRole("link", { name: /Messages/ }).click();
  await expect(page).toHaveURL(new RegExp(`/portal/messages\\?job=${job}$`));
  await expect(log(page)).toContainText("The cabinets are in.");
  await page.getByLabel("Your projects").selectOption({ label: `Porch ${RUN}` });
  await expect(page.getByText(`Porch ${RUN} · you and the office`)).toBeVisible();
  await expect(page.getByText("The cabinets are in.")).toHaveCount(0);
  await bar(page).getByRole("link", { name: "Home" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Porch ${RUN}` })).toBeVisible();
});

test("a homeowner in a private channel finds it, and a closed one can only be read", async ({ page }) => {
  const owner = await createIdentity({ role: "owner", displayName: "Jon Owner" });
  const made = await (await signInAs(owner)).rpc("create_channel", { p_name: `Plans ${RUN}`, p_people: [homeowner.id] });
  expect(made.error).toBeNull();
  const channel = made.data ?? "";
  await writeMessage(owner, { conversation: channel }, "Just between us.");
  await signIn(page, homeowner);
  await page.goto("/portal/messages");
  await page.getByRole("link", { name: new RegExp(`^Plans ${RUN}`) }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Plans ${RUN}` })).toBeVisible();
  await expect(page.getByText("Private · you, Jon")).toBeVisible();
  await expect(log(page)).toContainText("Just between us.");
  const closed = await (await signInAs(owner)).rpc("close_channel", { p_conversation: channel });
  expect(closed.error).toBeNull();
  await expect(page.getByText("This channel is closed. You can still read it, but nobody can write in it.")).toBeVisible(NEWS);
  await expect(page.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
});

test("someone with no project has nobody to write to yet", async ({ page }) => {
  const alone = await createIdentity({ role: "homeowner", displayName: "Lee Alone" });
  await signIn(page, alone);
  await expect(page.getByRole("link", { name: "Message the office" })).toHaveCount(0);
  await bar(page).getByRole("link", { name: /Messages/ }).click();
  await expect(page.getByText("Once the office adds your project, you can write to them here.")).toBeVisible();
  expect(await adminClient().from("conversations").select("id").eq("person_id", alone.id).then((r) => r.data)).toEqual([]);
});

const topOf = async (what: Locator) => (await what.boundingBox())?.y ?? 0;
/** Waits until it has not moved for half a second. */
const standsStill = async (what: Locator) => {
  await expect
    .poll(async () => {
      const was = await topOf(what);
      await what.page().waitForTimeout(500);
      return Math.abs((await topOf(what)) - was);
    })
    .toBe(0);
};

test("the page opens at the newest message before its code runs, and a tap as it wakes up isn't lost", async ({ page }) => {
  const owner = await createIdentity({ role: "owner", displayName: "Jon Owner" });
  const made = await (await signInAs(owner)).rpc("create_channel", { p_name: `Early ${RUN}`, p_people: [homeowner.id] });
  expect(made.error).toBeNull();
  // React says so in the console when the page the server sent isn't the one the browser draws.
  const mismatches: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("hydrat")) mismatches.push(message.text());
  });
  await signIn(page, homeowner);
  const held: { go: () => void } = { go: () => undefined };
  const hold = async () => {
    const wait = new Promise<void>((resolve) => { held.go = resolve; });
    await page.unroute("**/*");
    await page.route("**/*", async (route) => {
      if (route.request().resourceType() === "script") await wait;
      await route.continue();
    });
  };
  // Nothing said yet: it opens at the top, and a finger that is down while the page wakes up still opens the channel.
  await hold();
  await page.goto("/portal/messages", { waitUntil: "commit" });
  const card = page.getByRole("link", { name: new RegExp(`^Early ${RUN}`) });
  await expect(card).toBeVisible();
  // As the server sends it, the picker already knows what can go.
  await expect(page.getByLabel("Photos or PDFs")).toHaveAttribute("accept", /application\/pdf/);
  // Its words can be there a moment before the page's styles, which put them thousands of pixels down.
  await expect(card).toBeInViewport();
  await standsStill(card);
  const box = await card.boundingBox();
  await page.mouse.move((box?.x ?? 0) + 40, (box?.y ?? 0) + 30);
  await page.mouse.down();
  held.go();
  await expect(page.getByRole("button", { name: "Photo or PDF" })).toBeEnabled({ timeout: 15_000 });
  // Long enough for anything the page does on waking up.
  await page.waitForTimeout(500);
  await page.mouse.up();
  await expect(page.getByRole("heading", { level: 1, name: `Early ${RUN}` })).toBeVisible();
  // With a long conversation it is at the newest message from the start, and stays there as the page wakes up.
  for (let i = 1; i <= 20; i++) await writeMessage(office, { kind: "homeowner", job }, `Line ${String(i)} of what we did today.`);
  await hold();
  await page.goto("/portal/messages", { waitUntil: "commit" });
  const newest = log(page).getByText("Line 20 of");
  await expect(newest).toBeInViewport();
  // The fonts and the logo arriving is the browser's own change: measured once the page has stood still for half a second.
  // Not document.fonts.ready: Safari keeps that until the page has loaded, and its code is being held back here.
  await standsStill(newest);
  const before = await topOf(newest);
  held.go();
  await expect(page.getByRole("button", { name: "Photo or PDF" })).toBeEnabled({ timeout: 15_000 });
  await page.waitForTimeout(500);
  expect(Math.abs((await topOf(newest)) - before)).toBeLessThanOrEqual(2);
  expect(mismatches).toEqual([]);
});

test("a long conversation keeps its name and the way back in view", async ({ page }) => {
  const conversation = await writeMessage(sub, { kind: "company", job, company }, "First.");
  // Theirs to write: the office person here also writes the 20 above, and 30 a minute is the limit.
  for (let i = 2; i <= 12; i++) await writeMessage(sub, { conversation }, `Line ${String(i)}.\n\nAnd more.`);
  await signIn(page, sub);
  await page.goto(`/sub/messages/${conversation}`);
  await expect(log(page).getByText("Line 12.")).toBeInViewport();
  await expect(page.getByRole("heading", { level: 1, name: `Boiling Springs ${RUN}` })).toBeInViewport({ ratio: 1 });
  await page.getByRole("link", { name: "Back to Messages" }).click();
  await expect(page).toHaveURL(/\/sub\/messages$/);
});
