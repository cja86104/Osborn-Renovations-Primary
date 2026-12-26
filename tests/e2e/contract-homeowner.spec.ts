// The homeowner's contract (Phase 4 Task 10; spec 2026-12-17 §8, locked mockups docs/design/2026-12-17-phase-4-mockups):
// open the emailed link, sign in by email link, initial the marked sections and sign, typed or drawn; a contract revised
// while it is open; the wrong account; Your contracts and the signed copy. Contracts go with their leads (disposeLeads).
import { expect, type Page, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import {
  countersignFixture,
  createContractTemplateFixture,
  disposeContractTemplate,
  sendContractFixture,
  wonJobFixture,
} from "../integration/support/contracts";
import { createAuthOnlyUser, createIdentity, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import { createKitchenTemplateFixture, disposeLeads, disposeTemplates } from "../integration/support/leads";
import { signIn } from "./support/auth";

const RUN = crypto.randomUUID().slice(0, 8);
let office: TestIdentity;
let owner: TestIdentity;
let templateId = "";

test.beforeAll(async () => {
  await ensureCompanySettings();
  office = await createIdentity({ role: "office", displayName: `Contract Office ${RUN}` });
  owner = await createIdentity({ role: "owner", displayName: `Contract Owner ${RUN}` });
  templateId = await createKitchenTemplateFixture(`Contract kitchen ${RUN}`);
  await createContractTemplateFixture(owner, RUN);
});

test.afterAll(async () => {
  const failures: unknown[] = [];
  for (const step of [() => disposeLeads(owner), () => disposeContractTemplate(), () => disposeTemplates(), () => disposeIdentities()]) {
    try {
      await step();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, "contract homeowner cleanup");
});

/** A won job's contract sent to one or two new homeowner logins. */
async function sentContract(label: string, names: string[]) {
  const homeowners = await Promise.all(names.map(async (name) => ({ name, login: await createAuthOnlyUser() })));
  const signers = homeowners.map((h) => ({ name: h.name, email: h.login.email }));
  const job = await wonJobFixture(office, templateId, `${label} ${RUN}`);
  return { homeowners, signers, job, sent: await sendContractFixture(office, job, signers) };
}

/** Opens a signing link signed in by the emailed link that page sends, landing on the contract. */
async function openToSign(page: Page, homeowner: TestIdentity, key: string): Promise<void> {
  await page.goto(`/sign/${key}`);
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  const link = await adminClient().auth.admin.generateLink({ type: "magiclink", email: homeowner.email });
  if (link.error !== null) throw new Error(link.error.message);
  const params = new URLSearchParams({ token_hash: link.data.properties.hashed_token, type: "magiclink", next: `/sign/${key}` });
  await page.goto(`/auth/callback?${params.toString()}`);
  await expect(page).toHaveURL(/\/portal\/contracts\/[0-9a-f-]{36}\?request=/, { timeout: 15_000 });
}

/** Every marked section's box: the fixture's one, and the warranty when the company has set one (0045). */
async function initialAll(page: Page, initials: string): Promise<void> {
  const boxes = page.getByLabel(/^Your initials/);
  await expect(boxes.first()).toBeEnabled();
  for (const box of await boxes.all()) {
    await box.fill(initials);
    await expect(box).toHaveValue(initials.toUpperCase());
  }
}
const agree = (page: Page) => page.getByRole("checkbox", { name: "I have read this contract and agree to it." });
const signButton = (page: Page) => page.getByRole("button", { name: "Sign the contract" });
const chooseDraw = (page: Page) => page.getByText("Draw", { exact: true }).click();

async function draw(page: Page): Promise<void> {
  const pad = page.locator("[data-signature-pad]");
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  if (box === null) throw new Error("no signature box");
  await page.mouse.move(box.x + 30, box.y + 90);
  await page.mouse.down();
  for (let i = 1; i <= 24; i++) await page.mouse.move(box.x + 30 + i * 8, box.y + 70 + Math.sin(i / 2) * 30);
  await page.mouse.up();
}

test("two homeowners sign, one typed and one drawn", async ({ page, browser }) => {
  const { homeowners, sent } = await sentContract("Two sign", ["Dana Miller", "Sam Miller"]);
  const [dana, sam] = homeowners;
  const [danaRequest, samRequest] = sent.requests;
  if (dana === undefined || sam === undefined || danaRequest === undefined || samRequest === undefined) throw new Error("fixture");
  await openToSign(page, dana.login, danaRequest.key);
  await expect(page.getByText("$13,400.00").first()).toBeVisible();
  await expect(page.getByText("Cabinets · Better").first()).toBeVisible();
  await expect(page.getByText("Cabinets set and level")).toBeVisible();
  await initialAll(page, "dm");
  await agree(page).check();
  await page.getByLabel("Your full name").fill("Dana Miller");
  await signButton(page).click();
  // The page shows it at once, wherever the person had scrolled to sign.
  await expect(page.getByRole("heading", { name: "You signed" })).toBeInViewport();
  await expect(page.getByRole("listitem").filter({ hasText: "Sam Miller" })).toContainText("Not yet");
  await expect(signButton(page)).toHaveCount(0);
  const contrast = await page
    .getByRole("listitem")
    .filter({ hasText: "Dana Miller" })
    .getByText("Signed", { exact: true })
    .evaluate((tag) => {
      const pixel = document.createElement("canvas").getContext("2d");
      if (pixel === null) throw new Error("no canvas");
      const luminance = (color: string) => {
        pixel.fillStyle = color;
        pixel.fillRect(0, 0, 1, 1);
        const [r = 0, g = 0, b = 0] = [...pixel.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const [text, fill] = [luminance(getComputedStyle(tag).color), luminance(getComputedStyle(tag).backgroundColor)];
      return (Math.max(text, fill) + 0.05) / (Math.min(text, fill) + 0.05);
    });
  expect(contrast).toBeGreaterThanOrEqual(4.5);

  const context = await browser.newContext();
  const second = await context.newPage();
  await openToSign(second, sam.login, samRequest.key);
  await initialAll(second, "sm");
  await agree(second).check();
  await chooseDraw(second);
  await draw(second);
  await signButton(second).click();
  await expect(second.getByRole("heading", { name: "You signed" })).toBeVisible();
  await expect(second.getByRole("listitem").filter({ hasText: "Dana Miller" })).toContainText("Signed");
  await context.close();

  const signatures = await adminClient().from("signatures").select("method, typed_name, drawing, initials").in("request_id", [danaRequest.id, samRequest.id]).order("signed_at");
  expect(signatures.data?.map((s) => [s.method, s.typed_name, s.drawing !== null])).toEqual([
    ["typed", "Dana Miller", false],
    ["drawn", "Sam Miller", true],
  ]);
});

test("draw needs a stroke", async ({ page }) => {
  const { homeowners, sent } = await sentContract("Draw", ["Dana Miller"]);
  if (homeowners[0] === undefined || sent.requests[0] === undefined) throw new Error("fixture");
  await openToSign(page, homeowners[0].login, sent.requests[0].key);
  await initialAll(page, "DM");
  await agree(page).check();
  await chooseDraw(page);
  await expect(signButton(page)).toBeDisabled();
  await page.locator("[data-signature-pad]").click();
  await expect(signButton(page)).toBeDisabled();
  await draw(page);
  await expect(signButton(page)).toBeEnabled();
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(signButton(page)).toBeDisabled();
});

test("sign is disabled until every initial, the tick and a name are in", async ({ page }) => {
  const { homeowners, sent } = await sentContract("Initials", ["Dana Miller"]);
  if (homeowners[0] === undefined || sent.requests[0] === undefined) throw new Error("fixture");
  await openToSign(page, homeowners[0].login, sent.requests[0].key);
  await agree(page).check();
  await page.getByLabel("Your full name").fill("Dana Miller");
  await expect(signButton(page)).toBeDisabled();
  await expect(page.getByText("Initial every marked section to sign.")).toBeVisible();
  const first = page.getByLabel(/^Your initials/).first();
  await first.fill("d1-m2abc");
  await expect(first).toHaveValue("DMAB");
  await initialAll(page, "DM");
  await expect(signButton(page)).toBeEnabled();
  await agree(page).uncheck();
  await expect(signButton(page)).toBeDisabled();
});

test("revise voids an open page", async ({ page }) => {
  const { homeowners, signers, job, sent } = await sentContract("Revise", ["Dana Miller"]);
  if (homeowners[0] === undefined || sent.requests[0] === undefined) throw new Error("fixture");
  await openToSign(page, homeowners[0].login, sent.requests[0].key);
  await initialAll(page, "DM");
  await agree(page).check();
  await page.getByLabel("Your full name").fill("Dana Miller");
  const revised = await sendContractFixture(office, job, signers);
  await signButton(page).click();
  await expect(page.getByRole("heading", { name: "This contract was replaced" })).toBeVisible();
  await expect(page.getByText("This contract was replaced or withdrawn, so it can't be signed.")).toBeInViewport();
  const signed = await adminClient().from("signatures").select("request_id").eq("request_id", sent.requests[0].id);
  expect(signed.data).toEqual([]);
  // The new version starts clean: nothing typed on the old one carries over.
  await page.getByRole("link", { name: "Open the new version" }).click();
  await expect(page).toHaveURL(new RegExp(`request=${revised.requests[0]?.id ?? "none"}`));
  await expect(page.getByText("Contract · revision 2")).toBeVisible();
  await expect(page.getByLabel(/^Your initials/).first()).toHaveValue("");
  await expect(signButton(page)).toBeDisabled();
});

test('wrong account sees "This link is for someone else"', async ({ page }) => {
  const { sent } = await sentContract("Wrong", ["Dana Miller"]);
  if (sent.requests[0] === undefined) throw new Error("fixture");
  const stranger = await createIdentity({ role: "homeowner", displayName: `Contract stranger ${RUN}` });
  await signIn(page, stranger);
  await page.goto(`/sign/${sent.requests[0].key}`);
  await expect(page.getByRole("heading", { name: "This link is for someone else" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out and continue" })).toBeVisible();
  // Nor can they reach it by its address.
  const direct = await page.goto(`/portal/contracts/${sent.contractId}?request=${sent.requests[0].id}`);
  expect(direct?.status()).toBe(404);
  const pdf = await page.request.get(`/portal/contracts/${sent.contractId}/pdf?copy=sent&request=${sent.requests[0].id}`);
  expect(pdf.status()).toBe(404);
});

test("executed contract downloads from Your contracts", async ({ page }) => {
  const { homeowners, sent } = await sentContract("Executed", ["Dana Miller"]);
  if (homeowners[0] === undefined || sent.requests[0] === undefined) throw new Error("fixture");
  await openToSign(page, homeowners[0].login, sent.requests[0].key);
  await page.goto("/portal");
  const panel = page.getByRole("region", { name: "Your contracts" });
  await expect(panel).toContainText("Sign now");
  await panel.getByRole("link").click();
  await initialAll(page, "DM");
  await agree(page).check();
  await page.getByLabel("Your full name").fill("Dana Miller");
  await signButton(page).click();
  await expect(page.getByRole("heading", { name: "You signed" })).toBeVisible();
  // The contract's address alone finds their own request on the current revision.
  await page.goto(`/portal/contracts/${sent.contractId}`);
  await expect(page.getByRole("heading", { name: "You signed" })).toBeVisible();
  await countersignFixture(owner, sent);
  await page.goto("/portal");
  await expect(panel).toContainText("Signed by everyone");
  await panel.getByRole("link").click();
  await expect(page.getByRole("heading", { name: "Your contract is signed by everyone" })).toBeVisible();
  const href = await page.getByRole("link", { name: "Download signed contract" }).getAttribute("href");
  const pdf = await page.request.get(href ?? "");
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
});
