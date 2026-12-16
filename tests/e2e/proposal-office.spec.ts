// The office side of proposals (Phase 3B Task 8; spec 2026-12-15 §6, locked mockups Main and Panels): Send to
// homeowner with each price view and Copy link; the email held while homeowner messages are off, then Send email;
// Withdraw and Revive; Win with the accepted proposal and the job's Estimate card; Win agreed in person; the two
// proposal fields in Settings · Leads. Leads with their proposals are removed by disposeLeads (delete_customer, 0038).
import { expect, type Page, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { createAuthOnlyUser, createIdentity, disposeIdentities, signInAs, type TestIdentity } from "../integration/support/identities";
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
type LeadSettingsRow = { homeowner_messages_enabled: boolean; proposal_price_view: string; proposal_expiry_days: number };
let savedSettings: LeadSettingsRow | null = null;

async function leadSettings(): Promise<LeadSettingsRow> {
  const { data, error } = await adminClient()
    .from("company_lead_settings")
    .select("homeowner_messages_enabled, proposal_price_view, proposal_expiry_days")
    .single();
  if (error !== null) throw new Error(error.message);
  return data;
}

async function setLeadSettings(values: Partial<LeadSettingsRow>): Promise<void> {
  const { data, error } = await adminClient().from("company_lead_settings").update(values).eq("id", true).select("id");
  if (error !== null || data.length !== 1) throw new Error(`lead settings not changed: ${error?.message ?? "no row"}`);
}

test.beforeAll(async () => {
  await ensureCompanySettings();
  savedSettings = await leadSettings();
  // Homeowner messages stay off in these tests unless one switches them on for itself (and back off).
  await setLeadSettings({ homeowner_messages_enabled: false, proposal_price_view: "option_totals", proposal_expiry_days: 30 });
  office = await createIdentity({ role: "office", displayName: `Proposal Office ${RUN}` });
  owner = await createIdentity({ role: "owner", displayName: `Proposal Owner ${RUN}` });
  templateId = await createKitchenTemplateFixture(`Kitchen ${RUN}`);
});

test.afterAll(async () => {
  const failures: unknown[] = [];
  const steps = [
    async () => {
      if (savedSettings !== null) await setLeadSettings(savedSettings);
    },
    () => disposeLeads(owner),
    () => disposeTemplates(),
    () => disposeIdentities(),
  ];
  for (const step of steps) {
    try {
      await step();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, "proposal office cleanup");
});

/** A lead with a saved kitchen estimate (version 1) and a homeowner email; returns its id, version and the email. */
async function leadWithVersion(label: string) {
  const email = `t-${crypto.randomUUID()}@example.test`;
  const lead = await createLeadFixture({ name: `${label} ${RUN}`, ownerId: office.id, email });
  const estimateId = await estimateWithVersionFixture(office, lead.leadId, templateId);
  const version = await adminClient().from("estimate_versions").select("id").eq("estimate_id", estimateId).single();
  if (version.error !== null) throw new Error(version.error.message);
  return { leadId: lead.leadId, versionId: version.data.id, email };
}

const proposalCard = (page: Page) => page.getByRole("region", { name: "Proposal" });

/** Opens Send on the lead panel, picks the price view and sends. */
async function sendFromLead(page: Page, leadId: string, view: "One price per option" | "Every line with its price") {
  await page.goto(`/office/leads/${leadId}`);
  await page.getByRole("button", { name: "Send version 1 to homeowner" }).click();
  const form = page.getByRole("form", { name: "Send to homeowner" });
  await expect(form).toBeVisible();
  await form.getByRole("radio", { name: new RegExp(view) }).check();
  await form.getByLabel("Payment schedule").fill("Half at signing, half at completion.");
  await form.getByLabel("Approximate start and length").fill("Start in March · about 3 weeks");
  await form.getByRole("button", { name: "Send proposal" }).click();
  await expect(page).toHaveURL(new RegExp(`/office/leads/${leadId}\\?sent=[0-9a-f-]{36}$`), { timeout: 30_000 });
  await expect(page.getByRole("form", { name: "Send to homeowner" })).toHaveCount(0);
}

test("send with each price view and copy the link", async ({ page, context, browserName }) => {
  const { leadId } = await leadWithVersion("Send");
  await signIn(page, office);
  await page.goto(`/office/leads/${leadId}`);
  await page.getByRole("button", { name: "Send version 1 to homeowner" }).click();
  const form = page.getByRole("form", { name: "Send to homeowner" });
  // The company default is checked; Preview shows what the homeowner would see, without cost.
  await expect(form.getByRole("radio", { name: /One price per option/ })).toBeChecked();
  await expect(form.getByText("Homeowner emails are off, so the email is held until they're switched on. Copy link works now.")).toBeVisible();
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByRole("heading", { name: "Preview" })).toBeVisible();
  const preview = page.getByRole("region", { name: "Proposal preview" });
  await expect(preview).toContainText("Cabinets");
  await expect(preview).not.toContainText(/cost|markup|margin/i);
  await page.getByRole("button", { name: "Back to the form" }).click();
  await page.keyboard.press("Escape");

  await sendFromLead(page, leadId, "One price per option");
  await expect(proposalCard(page)).toContainText("Version 1 · One price per option");
  await expect(proposalCard(page)).toContainText("Held · homeowner emails are off");

  await sendFromLead(page, leadId, "Every line with its price");
  await expect(proposalCard(page)).toContainText("Version 1 · Every line with its price");
  const rows = await adminClient().from("proposals").select("status, price_view, link_key").eq("lead_id", leadId).order("created_at");
  if (rows.error !== null) throw new Error(rows.error.message);
  expect(rows.data.map((r) => [r.status, r.price_view])).toEqual([
    ["replaced", "option_totals"],
    ["open", "line_items"],
  ]);

  // Copy link: the proposal's address on the clipboard, or shown to copy by hand where the clipboard is refused.
  const key = rows.data[1]?.link_key ?? "";
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await proposalCard(page).getByRole("button", { name: "Copy link" }).click();
  const copied = proposalCard(page).getByRole("button", { name: "Link copied" });
  const manual = proposalCard(page).getByLabel("Proposal link");
  await expect(copied.or(manual)).toBeVisible();
  const expected = new RegExp(`/proposal/${key}$`);
  if (await manual.isVisible()) await expect(manual).toHaveValue(expected);
  else if (browserName === "chromium") expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(expected);
});

test("email held while messages are off, then Send email", async ({ page }) => {
  const { leadId } = await leadWithVersion("Held");
  await signIn(page, office);
  await sendFromLead(page, leadId, "One price per option");
  await expect(page.getByText("Proposal sent. The email is held until homeowner emails are on; Copy link works now.")).toBeVisible();
  await expect(proposalCard(page).getByRole("button", { name: /Send email/ })).toHaveCount(0);

  await setLeadSettings({ homeowner_messages_enabled: true });
  try {
    await page.reload();
    await expect(proposalCard(page)).toContainText("Held · send it now");
    await proposalCard(page).getByRole("button", { name: "Send email" }).click();
    await expect(proposalCard(page)).toContainText("Email on its way.");
    await expect(proposalCard(page)).toContainText("Sent");
    await expect(proposalCard(page).getByRole("button", { name: "Send email again" })).toBeVisible();
  } finally {
    await setLeadSettings({ homeowner_messages_enabled: false });
  }
});

test("withdraw and revive", async ({ page }) => {
  const { leadId, versionId, email } = await leadWithVersion("Withdraw");
  await signIn(page, office);
  await sendFromLead(page, leadId, "One price per option");
  await proposalCard(page).getByRole("button", { name: "Withdraw" }).click();
  await page.getByRole("button", { name: "Withdraw proposal" }).click();
  await expect(proposalCard(page)).toContainText("Withdrawn");
  await expect(proposalCard(page).getByRole("button", { name: "Copy link" })).toHaveCount(0);

  // A newer proposal, expired, comes back with a new expiry date.
  const sent = await sendProposalFixture(office, versionId, { email });
  const past = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
  const expired = await adminClient().from("proposals").update({ expires_on: past }).eq("id", sent.proposalId).select("id");
  if (expired.error !== null || expired.data.length !== 1) throw new Error("could not expire the proposal");
  await page.reload();
  await expect(proposalCard(page)).toContainText("Expired");
  const later = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  await proposalCard(page).getByLabel("New expiry date").fill(later);
  await proposalCard(page).getByRole("button", { name: "Revive" }).click();
  await expect(proposalCard(page)).toContainText("Proposal revived.");
  await expect(proposalCard(page).getByLabel("New expiry date")).toHaveCount(0);
});

test("win with the accepted proposal shows it on the job", async ({ page }) => {
  const { leadId, versionId } = await leadWithVersion("Accepted");
  const homeowner = await createAuthOnlyUser();
  const sent = await sendProposalFixture(office, versionId, { email: homeowner.email });
  // The homeowner opens the link and accepts Best cabinets in the portal.
  const session = await signInAs(homeowner);
  const redeemed = await session.rpc("redeem_proposal_link", { p_key: sent.key });
  if (redeemed.error !== null) throw new Error(redeemed.error.message);
  const view = await session.rpc("proposal_for_homeowner", { p_proposal: sent.proposalId });
  if (view.error !== null) throw new Error(view.error.message);
  const sections = (view.data as { sections: { id: string; name: string; options: { id: string; name: string }[] }[] }).sections;
  const cabinets = sections.find((s) => s.name === "Cabinets");
  const best = cabinets?.options.find((o) => o.name === "Best");
  if (cabinets === undefined || best === undefined) throw new Error("kitchen template sections missing");
  const accepted = await session.rpc("accept_proposal", {
    p_proposal: sent.proposalId,
    p_picks: { [cabinets.id]: best.id },
    p_total_cents: 1825000,
    p_typed_name: `Accepted ${RUN}`,
  });
  if (accepted.error !== null) throw new Error(accepted.error.message);

  await signIn(page, office);
  await page.goto(`/office/leads/${leadId}`);
  await expect(proposalCard(page)).toContainText("Accepted");
  await expect(proposalCard(page)).toContainText("Cabinets · Best");
  await expect(proposalCard(page)).toContainText("$18,250.00");
  await proposalCard(page).getByRole("button", { name: "Win lead" }).click();
  await expect(page.getByRole("dialog")).toContainText("Proposal version 1 as accepted · Cabinets · Best");
  await page.getByRole("dialog").getByRole("checkbox").uncheck();
  await page.getByRole("button", { name: "Win and open the job" }).click();
  await expect(page).toHaveURL(/\/office\/jobs\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const estimate = page.getByRole("region", { name: "Estimate" });
  await expect(estimate).toContainText("Version 1 · accepted");
  await expect(estimate).toContainText("Cabinets · Best");
  await expect(estimate).toContainText("$18,250.00");
});

test("win in person asks which version", async ({ page }) => {
  const { leadId } = await leadWithVersion("In person");
  await signIn(page, office);
  await sendFromLead(page, leadId, "One price per option");
  await page.getByRole("button", { name: "Win · make the job" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("group", { name: "Which proposal did they agree to?" })).toBeVisible();
  await expect(dialog.getByRole("radio", { name: /Version 1 · sent/ })).toBeChecked();
  await expect(dialog).toContainText("$13,400.00");
  await dialog.getByLabel("Cabinets").selectOption({ label: "Best · $16,800.00" });
  await expect(dialog).toContainText("$18,250.00");
  await expect(dialog).toContainText(`Recorded as accepted in person by Proposal Office ${RUN}`);
  await dialog.getByRole("checkbox").uncheck();
  await page.getByRole("button", { name: "Win and open the job" }).click();
  await expect(page).toHaveURL(/\/office\/jobs\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const estimate = page.getByRole("region", { name: "Estimate" });
  await expect(estimate).toContainText("agreed in person");
  await expect(estimate).toContainText("$18,250.00");
  const acceptance = await adminClient().from("proposal_acceptances").select("kind, total_cents, proposals!inner(lead_id)").eq("proposals.lead_id", leadId);
  if (acceptance.error !== null) throw new Error(acceptance.error.message);
  expect(acceptance.data.map((a) => [a.kind, a.total_cents])).toEqual([["in_person", 1825000]]);
});

test("settings save the default view and expiry days", async ({ page }) => {
  await signIn(page, owner);
  await page.goto("/office/settings/leads");
  await page.getByLabel("Show homeowners").selectOption({ label: "Every line with its price" });
  await page.getByLabel("Proposals expire after").fill("45");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  expect(await leadSettings()).toMatchObject({ proposal_price_view: "line_items", proposal_expiry_days: 45 });
  await page.reload();
  await expect(page.getByLabel("Show homeowners")).toHaveValue("line_items");
  await expect(page.getByLabel("Proposals expire after")).toHaveValue("45");

  // 181 days is refused in the browser (the field's 1 to 180 range), so nothing is saved.
  const days = page.getByLabel("Proposals expire after");
  await days.fill("181");
  await page.getByRole("button", { name: "Save" }).click();
  expect(await days.evaluate((el) => (el instanceof HTMLInputElement ? el.validity.rangeOverflow : null))).toBe(true);
  expect(await leadSettings()).toMatchObject({ proposal_expiry_days: 45 });
  await setLeadSettings({ proposal_price_view: "option_totals", proposal_expiry_days: 30 });
});
