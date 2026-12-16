// The homeowner's proposal (Phase 3B Task 7; spec 2026-12-15 §5, locked mockups docs/design/2026-12-15-phase-3b-mockups):
// open the emailed link, sign in by email link, pick options and accept; the itemized view; decline; ask a question;
// an expired proposal; the wrong account; Your proposals on the portal home. Leads with their proposals are removed by
// disposeLeads (delete_customer, 0038); the homeowners' logins by disposeIdentities.
import { expect, type Page, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { createAuthOnlyUser, createIdentity, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import {
  createKitchenTemplateFixture,
  createLeadFixture,
  disposeLeads,
  disposeTemplates,
  estimateWithVersionFixture,
  sendProposalFixture,
} from "../integration/support/leads";
import { signIn } from "./support/auth";

const RUN = crypto.randomUUID().slice(0, 8);
let office: TestIdentity;
let owner: TestIdentity;
let templateId = "";

test.beforeAll(async () => {
  await ensureCompanySettings();
  office = await createIdentity({ role: "office", displayName: `Proposal Office ${RUN}` });
  owner = await createIdentity({ role: "owner", displayName: `Proposal Owner ${RUN}` });
  templateId = await createKitchenTemplateFixture(`Kitchen ${RUN}`);
});

test.afterAll(async () => {
  const failures: unknown[] = [];
  for (const step of [() => disposeLeads(owner), () => disposeTemplates(), () => disposeIdentities()]) {
    try {
      await step();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, "proposal homeowner cleanup");
});

/** A lead with a kitchen estimate sent to a new homeowner login; returns the login and the proposal. */
async function sentProposal(label: string, priceView: "option_totals" | "line_items" = "option_totals") {
  const homeowner = await createAuthOnlyUser();
  const lead = await createLeadFixture({ name: `${label} ${RUN}`, ownerId: office.id, email: homeowner.email });
  const estimateId = await estimateWithVersionFixture(office, lead.leadId, templateId);
  const version = await adminClient().from("estimate_versions").select("id").eq("estimate_id", estimateId).single();
  if (version.error !== null) throw new Error(version.error.message);
  const sent = await sendProposalFixture(office, version.data.id, { email: homeowner.email, priceView });
  return { homeowner, ...sent };
}

/** Opens the proposal's link signed in by the emailed sign-in link that page sends, landing on the proposal. */
async function openAsHomeowner(page: Page, homeowner: TestIdentity, key: string): Promise<void> {
  await page.goto(`/proposal/${key}`);
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  const link = await adminClient().auth.admin.generateLink({ type: "magiclink", email: homeowner.email });
  if (link.error !== null) throw new Error(link.error.message);
  const params = new URLSearchParams({ token_hash: link.data.properties.hashed_token, type: "magiclink", next: `/proposal/${key}` });
  await page.goto(`/auth/callback?${params.toString()}`);
  await expect(page).toHaveURL(/\/portal\/proposals\/[0-9a-f-]{36}$/, { timeout: 15_000 });
}

test("homeowner opens, picks and accepts", async ({ page }) => {
  const { homeowner, key } = await sentProposal("Accept");
  await openAsHomeowner(page, homeowner, key);
  const total = page.getByRole("complementary", { name: "Your total" });
  await expect(total).toContainText("$13,400.00");
  const best = page.getByRole("radio", { name: /Best/ });
  await best.check();
  // The choice must hold: a reload or reset of the page would put the recommended option back.
  await expect(best).toBeChecked();
  await expect(total).toContainText("$18,250.00");
  await expect(best).toBeChecked();
  await total.getByRole("button", { name: "Accept…" }).click();
  await expect(page.getByRole("heading", { name: "Accept the proposal" })).toBeVisible();
  const accept = page.getByRole("button", { name: "Accept proposal" });
  await expect(accept).toBeDisabled();
  await page.getByRole("checkbox", { name: /I accept this proposal/ }).check();
  await page.getByLabel("Type your full name").fill(`Accept ${RUN}`);
  await accept.click();
  await expect(page.getByRole("heading", { name: "Accepted" })).toBeVisible();
  await expect(page.getByText("$18,250.00").first()).toBeVisible();
});

test("every-line view shows lines and no cost", async ({ page }) => {
  const { homeowner, key } = await sentProposal("Lines", "line_items");
  await openAsHomeowner(page, homeowner, key);
  await expect(page.getByText("Shaker cabinets, maple")).toBeVisible();
  await expect(page.getByText("Demolition and haul-away")).toBeVisible();
  const text = (await page.locator("main").innerText()).toLowerCase();
  for (const word of ["cost", "markup", "margin", "overhead"]) expect(text, word).not.toContain(word);
});

test("decline with a reason", async ({ page }) => {
  const { homeowner, key } = await sentProposal("Decline");
  await openAsHomeowner(page, homeowner, key);
  await page.getByRole("complementary", { name: "Your total" }).getByRole("button", { name: "Decline" }).click();
  await page.getByLabel(/Reason/).fill("Went another way");
  await page.getByRole("button", { name: "Decline proposal" }).click();
  await expect(page.getByText("You declined this proposal. You can still ask us a question.")).toBeVisible();
});

test("ask a question", async ({ page }) => {
  const { homeowner, key } = await sentProposal("Ask");
  await openAsHomeowner(page, homeowner, key);
  await page.getByRole("complementary", { name: "Your total" }).getByRole("button", { name: "Ask a question" }).click();
  await page.getByLabel("What would you like to ask?").fill("Could you start in March?");
  await page.getByRole("button", { name: "Send question" }).click();
  await expect(page.getByText("Your question was sent. The office will be in touch.")).toBeVisible();
});

test("expired proposal can't be accepted", async ({ page }) => {
  const { homeowner, key, proposalId } = await sentProposal("Expired");
  const yesterday = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
  const expired = await adminClient().from("proposals").update({ expires_on: yesterday }).eq("id", proposalId).select("id");
  if (expired.error !== null || expired.data.length !== 1) throw new Error("could not expire the proposal");
  await openAsHomeowner(page, homeowner, key);
  await expect(page.getByText("This proposal has expired. Ask us to renew it.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept…" })).toHaveCount(0);
});

test("wrong account can't open a proposal", async ({ page }) => {
  const { key, proposalId } = await sentProposal("Wrong");
  const stranger = await createIdentity({ role: "homeowner", displayName: `Stranger ${RUN}` });
  await signIn(page, stranger);
  await page.goto(`/proposal/${key}`);
  await expect(page.getByRole("heading", { name: "Different account" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out and continue" })).toBeVisible();
  // Nothing was redeemed: the stranger is not a recipient and holds no grant on the PDF.
  const recipients = await adminClient().from("proposal_recipients").select("user_id").eq("proposal_id", proposalId).eq("user_id", stranger.id);
  expect(recipients.data ?? []).toHaveLength(0);
  const row = await adminClient().from("proposals").select("pdf_file_id").eq("id", proposalId).single();
  const grants = await adminClient().from("file_grants").select("user_id").eq("file_id", row.data?.pdf_file_id ?? "").eq("user_id", stranger.id);
  expect(grants.data ?? []).toHaveLength(0);
});

test("portal home lists Your proposals for a homeowner with no job", async ({ page }) => {
  const { homeowner, key } = await sentProposal("Home");
  await openAsHomeowner(page, homeowner, key);
  await page.goto("/portal");
  const panel = page.getByRole("region", { name: "Your proposals" }).or(page.locator("section", { has: page.getByRole("heading", { name: "Your proposals" }) }));
  await expect(panel).toContainText("Needs you");
  await panel.getByRole("link", { name: /Review and choose/ }).click();
  await expect(page).toHaveURL(/\/portal\/proposals\//);
});
