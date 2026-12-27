// The office side of contracts (Phase 4 Task 11; spec 2026-12-17 §7, locked mockups Main, PrepareDesktop and Panels):
// Prepare from an accepted proposal or what was agreed in person, a schedule that must add up, Send with emails held or
// on, each signer's link and Resend, the owner's countersign, withdraw, revise and cancel. Contracts go with their leads
// (disposeLeads).
import { expect, type Page, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import {
  createContractTemplateFixture,
  disposeContractTemplate,
  homeownerSignsFixture,
  sendContractFixture,
  wonJobFixture,
} from "../integration/support/contracts";
import { createAuthOnlyUser, createIdentity, createJob, disposeIdentities, signInAs, type TestIdentity } from "../integration/support/identities";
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
const PRICE = "$13,400.00"; // Cabinets · Better $11,950.00 and Demolition $1,450.00.
let office: TestIdentity;
let owner: TestIdentity;
let templateId = "";
let messagesWere: boolean | null = null;

async function setMessages(on: boolean): Promise<void> {
  const { data, error } = await adminClient().from("company_lead_settings").update({ homeowner_messages_enabled: on }).eq("id", true).select("id");
  if (error !== null || data.length !== 1) throw new Error(`lead settings not changed: ${error?.message ?? "no row"}`);
}

test.beforeAll(async () => {
  await ensureCompanySettings();
  const settings = await adminClient().from("company_lead_settings").select("homeowner_messages_enabled").single();
  if (settings.error !== null) throw new Error(settings.error.message);
  messagesWere = settings.data.homeowner_messages_enabled;
  // Homeowner messages stay off in these tests unless one switches them on for itself (and back off).
  await setMessages(false);
  office = await createIdentity({ role: "office", displayName: `Contract Office ${RUN}` });
  owner = await createIdentity({ role: "owner", displayName: `Contract Owner ${RUN}` });
  templateId = await createKitchenTemplateFixture(`Contract kitchen ${RUN}`);
  await createContractTemplateFixture(owner, RUN);
});

test.afterAll(async () => {
  const failures: unknown[] = [];
  const steps = [
    async () => {
      if (messagesWere !== null) await setMessages(messagesWere);
    },
    () => disposeLeads(owner),
    () => disposeContractTemplate(),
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
  if (failures.length > 0) throw new AggregateError(failures, "contract office cleanup");
});

const card = (page: Page) => page.getByRole("region", { name: "Contract", exact: true });
const save = (page: Page) => page.getByRole("button", { name: "Save draft" });
const send = (page: Page) => page.getByRole("button", { name: "Send for signing" });

/** A job won with a sent proposal agreed in person: Cabinets · Better. */
async function jobFromProposal(label: string): Promise<string> {
  const lead = await createLeadFixture({ name: `${label} ${RUN}`, ownerId: office.id, email: `t-${crypto.randomUUID()}@example.test` });
  const estimateId = await estimateWithVersionFixture(office, lead.leadId, templateId);
  const admin = adminClient();
  const version = await admin.from("estimate_versions").select("id").eq("estimate_id", estimateId).single();
  if (version.error !== null) throw new Error(version.error.message);
  const sent = await sendProposalFixture(office, version.data.id, { email: `t-${crypto.randomUUID()}@example.test` });
  const cabinets = await admin.from("estimate_version_sections").select("id").eq("version_id", version.data.id).eq("name", "Cabinets").single();
  if (cabinets.error !== null) throw new Error(cabinets.error.message);
  const better = await admin.from("estimate_version_options").select("id").eq("section_id", cabinets.data.id).eq("name", "Better").single();
  if (better.error !== null) throw new Error(better.error.message);
  const won = await (await signInAs(office)).rpc("win_lead", {
    p_lead: lead.leadId,
    p_job_name: `${label} ${RUN}`,
    p_in_person: { proposal: sent.proposalId, picks: { [cabinets.data.id]: better.data.id } },
  });
  if (won.error !== null) throw new Error(won.error.message);
  return won.data;
}

/** A contract out for signing, sent as the office does, to new homeowner logins. */
async function outForSigning(label: string, names: string[]) {
  const homeowners = await Promise.all(names.map(async (name) => ({ name, login: await createAuthOnlyUser() })));
  const job = await wonJobFixture(office, templateId, `${label} ${RUN}`);
  const sent = await sendContractFixture(office, job, homeowners.map((h) => ({ name: h.name, email: h.login.email })));
  const signAs = async (i: number) => {
    const [h, r] = [homeowners[i], sent.requests[i]];
    if (h === undefined || r === undefined) throw new Error("fixture");
    await homeownerSignsFixture(h.login, h.name, r.key);
  };
  return { jobId: job.jobId, sent, homeowners, signAs };
}

test("prepare with a schedule that adds up and send", async ({ page }) => {
  const jobId = await jobFromProposal("Prepare");
  await signIn(page, office);
  await page.goto(`/office/jobs/${jobId}`);
  await card(page).getByRole("link", { name: "Prepare contract" }).click();
  await expect(page.getByRole("heading", { name: "Prepare contract" })).toBeVisible();
  await expect(page.getByText("Version 1 · Cabinets · Better")).toBeVisible();
  await expect(page.getByLabel("Signer 1 name")).toHaveValue(`Prepare ${RUN}`);
  await expect(page.getByLabel("Payment 1 name")).toBeEnabled();

  for (const n of [2, 3]) {
    await page.getByRole("button", { name: "Add payment" }).click();
    await expect(page.getByLabel(`Payment ${String(n)} name`)).toBeVisible();
  }
  const rows = [
    ["Deposit", "33.33%"],
    ["Cabinets installed", "33.33%"],
    ["Completion", "33.34%"],
  ] as const;
  for (const [i, [name, amount]] of rows.entries()) {
    const n = String(i + 1);
    await page.getByLabel(`Payment ${n} name`).fill(name);
    await page.getByLabel(`Payment ${n} amount`).fill(amount);
  }
  await page.getByLabel("Payment 2 due", { exact: true }).selectOption({ label: "At a stage" });
  await page.getByLabel("Payment 2 stage").fill("Cabinets set and level");
  await page.getByLabel("Payment 3 due", { exact: true }).selectOption({ label: "On a date" });
  await page.getByLabel("Payment 3 due date").fill("2027-03-26");
  await expect(page.getByLabel("Payment 1 amount")).toHaveValue("$4,466.22");
  await expect(page.getByLabel("Payment 3 amount")).toHaveValue("$4,467.56");
  await expect(page.getByText(`${PRICE} of ${PRICE}`)).toBeVisible();
  // Wide screens draw the payments as a table: name, due, then amount, on one line.
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    const lefts = await Promise.all(["Payment 2 name", "Payment 2 due", "Payment 2 stage", "Payment 2 amount"].map(async (l) => (await page.getByLabel(l, { exact: l.endsWith("due") }).boundingBox())?.x ?? 0));
    expect(lefts).toEqual([...lefts].sort((a, b) => a - b));
  }
  await page.getByLabel("Start", { exact: true }).fill("2027-02-08");
  await page.getByLabel("Finish", { exact: true }).fill("2027-03-26");
  await page.getByRole("button", { name: "Add a homeowner" }).click();
  await page.getByLabel("Signer 2 name").fill("Sam Miller");
  await page.getByLabel("Signer 2 email").fill(`t-${crypto.randomUUID()}@example.test`);

  // Leaving with changes asks first; a saved draft comes back as it was.
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: `Prepare ${RUN}` }).click();
  await expect(page.getByRole("heading", { name: "Leave without saving?" })).toBeVisible();
  await page.getByRole("button", { name: "Stay" }).click();
  await save(page).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  // The page the server drew is the one the browser takes over, field for field.
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  // Twice: anything counted up on the server matches a fresh browser only the first time.
  for (let load = 0; load < 2; load++) {
    await page.reload();
    await expect(page.getByLabel("Payment 2 stage")).toBeEnabled();
  }
  expect(errors).toEqual([]);
  await expect(page.getByLabel("Payment 2 stage")).toHaveValue("Cabinets set and level");
  await expect(page.getByLabel("Signer 2 name")).toHaveValue("Sam Miller");

  await send(page).click();
  await expect(page).toHaveURL(new RegExp(`/office/jobs/${jobId}\\?contract=sent$`), { timeout: 30_000 });
  await expect(card(page)).toContainText("Contract sent.");
  await expect(card(page)).toContainText("Revision 1");
  await expect(card(page)).toContainText(PRICE);
  await expect(card(page).getByText("Not opened")).toHaveCount(2);
  const href = await card(page).getByRole("link", { name: "View PDF" }).getAttribute("href");
  const pdf = await page.request.get(href ?? "");
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
});

test("send refused while the schedule is a cent off, on a job agreed in person", async ({ page }) => {
  const job = await wonJobFixture(office, templateId, `Cent ${RUN}`);
  await signIn(page, office);
  await page.goto(`/office/jobs/${job.jobId}/contract`);
  await page.getByLabel("Cabinets").selectOption({ label: "Better · $11,950.00" });
  await expect(page.getByText(PRICE).first()).toBeVisible();
  await page.getByLabel("Payment 1 name").fill("Everything");
  await page.getByLabel("Payment 1 amount").fill("13399.99");
  await page.getByLabel("Payment 1 name").focus();
  await expect(page.getByText("$0.01 left to schedule").first()).toBeVisible();
  await expect(send(page)).toBeDisabled();
  await page.getByLabel("Payment 1 amount").fill("13400.01");
  await expect(page.getByText("$0.01 over the price").first()).toBeVisible();
  await expect(send(page)).toBeDisabled();
  await page.getByLabel("Payment 1 amount").fill("13400");
  await expect(send(page)).toBeEnabled();
  // What only the database checks comes back in words, with the form as typed.
  await page.getByLabel("Signer 1 email").fill("");
  await send(page).click();
  await expect(page.getByRole("alert")).toContainText("Each homeowner who signs needs a name and an email.");
  await expect(page.getByLabel("Payment 1 name")).toHaveValue("Everything");
});

test("emails held, then Send emails; Copy link per signer; Resend only one", async ({ page }) => {
  const { jobId, sent, homeowners } = await outForSigning("Held", ["Dana Miller", "Sam Miller"]);
  const emailsTo = async (email: string | undefined) => {
    const { data, error } = await adminClient().from("outbound_operations").select("id, operation_key").eq("recipient", email ?? "").eq("template", "contract_signing");
    if (error !== null) throw new Error(error.message);
    return data.length;
  };
  // The address is read where the browser refuses the clipboard, as an installed phone app can.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("refused")) } });
  });
  await signIn(page, office);
  await page.goto(`/office/jobs/${jobId}`);
  await expect(card(page)).toContainText("Emails held");
  await expect(card(page).getByRole("button", { name: "Send emails" })).toHaveCount(0);
  await card(page).getByRole("button", { name: "Copy Sam Miller's link" }).click();
  await expect(card(page).getByLabel("Sam Miller's signing link")).toHaveValue(new RegExp(`/sign/${sent.requests[1]?.key ?? "none"}$`));

  await setMessages(true);
  try {
    await page.reload();
    await card(page).getByRole("button", { name: "Send emails" }).click();
    await expect(card(page)).toContainText("2 emails on their way.");
    expect([await emailsTo(homeowners[0]?.login.email), await emailsTo(homeowners[1]?.login.email)]).toEqual([1, 1]);
    // Those went out; Resend emails Sam alone.
    const out = await adminClient().from("outbound_operations").update({ status: "sent" }).in("recipient", homeowners.map((h) => h.login.email)).select("id");
    if (out.error !== null) throw new Error(out.error.message);
    await card(page).getByRole("button", { name: "Resend Sam Miller's email" }).click();
    await expect(card(page)).toContainText("Email on its way.");
    expect([await emailsTo(homeowners[0]?.login.email), await emailsTo(homeowners[1]?.login.email)]).toEqual([1, 2]);
  } finally {
    await setMessages(false);
  }
});

test("owner countersigns and the card shows Executed with deliveries", async ({ page }) => {
  const { jobId, sent, signAs } = await outForSigning("Execute", ["Dana Miller", "Sam Miller"]);
  await signIn(page, owner);
  await signAs(0);
  // Not the owner's turn yet: the page goes back to the job.
  await page.goto(`/office/jobs/${jobId}/countersign`);
  await expect(page).toHaveURL(new RegExp(`/office/jobs/${jobId}$`));
  await expect(card(page).getByRole("listitem").filter({ hasText: "Dana Miller" })).toContainText("Signed");
  await expect(card(page).getByRole("link", { name: "Review and countersign" })).toHaveCount(0);
  await signAs(1);
  await page.reload();
  await expect(card(page)).toContainText("Your turn");
  await expect(card(page)).toContainText("Dana Miller and Sam Miller have signed revision 1.");
  await card(page).getByRole("link", { name: "Review and countersign" }).click();
  await expect(page.getByRole("heading", { name: `Sign as Contract Owner ${RUN}` })).toBeVisible();
  // Homeowners initial; the owner only signs.
  await expect(page.getByLabel(/^Your initials/)).toHaveCount(0);
  const agree = page.getByRole("checkbox", { name: "I have read this contract and agree to it." });
  await expect(agree).toBeEnabled();
  await agree.check();
  await page.getByLabel("Your full name").fill(`Contract Owner ${RUN}`);
  await page.getByRole("button", { name: "Countersign the contract" }).click();
  await expect(page).toHaveURL(new RegExp(`/office/jobs/${jobId}\\?contract=signed$`), { timeout: 30_000 });
  await expect(card(page)).toContainText("Executed");
  await expect(card(page)).toContainText(`· Contract Owner ${RUN}`);
  await expect(card(page)).toContainText(PRICE);
  for (const name of ["Dana Miller", "Sam Miller"]) await expect(card(page).getByRole("listitem").filter({ hasText: name })).toContainText("Held");
  const href = await card(page).getByRole("link", { name: "Signed PDF" }).getAttribute("href");
  const pdf = await page.request.get(href ?? "");
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  const signature = await adminClient().from("signatures").select("typed_name, method").eq("request_id", sent.ownerRequestId).single();
  expect(signature.data).toEqual({ typed_name: `Contract Owner ${RUN}`, method: "typed" });
  // An executed contract can't be prepared again.
  await page.goto(`/office/jobs/${jobId}/contract`);
  await expect(page).toHaveURL(new RegExp(`/office/jobs/${jobId}$`));
});

test("office can't countersign or cancel", async ({ page }) => {
  const { jobId, signAs } = await outForSigning("Office", ["Dana Miller"]);
  await signAs(0);
  await signIn(page, office);
  await page.goto(`/office/jobs/${jobId}`);
  await expect(card(page)).toContainText("Waiting for an owner to countersign.");
  await expect(card(page).getByRole("link", { name: "Review and countersign" })).toHaveCount(0);
  await page.goto(`/office/jobs/${jobId}/countersign`);
  await expect(page).toHaveURL(new RegExp(`/office/jobs/${jobId}$`));
  await expect(card(page).getByRole("button", { name: "Cancel contract" })).toHaveCount(0);
});

test("withdraw, then prepare again", async ({ page }) => {
  const { jobId, sent } = await outForSigning("Withdraw", ["Dana Miller"]);
  await signIn(page, office);
  await page.goto(`/office/jobs/${jobId}`);
  await card(page).getByRole("button", { name: "Withdraw" }).click();
  await page.getByLabel("Reason").fill("They want a different counter");
  await page.getByRole("button", { name: "Withdraw contract" }).click();
  await expect(card(page)).toContainText("They want a different counter");
  const old = await adminClient().from("signing_requests").select("status").eq("id", sent.requests[0]?.id ?? "").single();
  expect(old.data?.status).toBe("voided");
  await card(page).getByRole("link", { name: "Prepare it again" }).click();
  await expect(page.getByLabel("Payment 1 name")).toHaveValue("Deposit");
  await expect(send(page)).toBeEnabled();
  await send(page).click();
  await expect(page).toHaveURL(new RegExp(`/office/jobs/${jobId}\\?contract=sent`), { timeout: 30_000 });
  await expect(card(page)).toContainText("Revision 2");
});

test("cancel records who, why and the settlement", async ({ page }) => {
  const { jobId, sent, signAs } = await outForSigning("Cancel", ["Dana Miller"]);
  await signAs(0);
  await signIn(page, owner);
  await page.goto(`/office/jobs/${jobId}/countersign`);
  const agree = page.getByRole("checkbox", { name: "I have read this contract and agree to it." });
  await expect(agree).toBeEnabled();
  await agree.check();
  await page.getByLabel("Your full name").fill("John Osborn");
  await page.getByRole("button", { name: "Countersign the contract" }).click();
  await expect(card(page)).toContainText("Executed", { timeout: 30_000 });
  await card(page).getByRole("button", { name: "Cancel contract" }).click();
  // The page's own news ("You countersigned the contract.") stays on the page.
  await expect(page.getByRole("dialog").getByRole("status")).toHaveCount(0);
  await page.getByLabel("Agreed by").fill("Dana Miller, by phone");
  await page.getByLabel("Reason").fill("Selling the house");
  await page.getByLabel("Settlement (optional)").fill("Deposit kept for cabinets already ordered");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel contract" }).click();
  for (const text of ["Cancelled", "Dana Miller, by phone", "Selling the house", "Deposit kept for cabinets already ordered"]) await expect(card(page)).toContainText(text);
  await expect(card(page).getByRole("link", { name: "Signed PDF" })).toBeVisible();
  await expect(card(page).getByRole("button", { name: "Cancel contract" })).toHaveCount(0);
  const open = await (await signInAs(owner)).rpc("contract_billing_open", { p_job: jobId });
  expect(open.data).toBe(false);
  const stored = await adminClient().from("contracts").select("status, cancelled_by").eq("id", sent.contractId).single();
  expect(stored.data).toEqual({ status: "cancelled", cancelled_by: owner.id });
});

test("a hand-made job has no Contract card", async ({ page }) => {
  const jobId = await createJob(`Hand made ${RUN}`);
  await signIn(page, office);
  await page.goto(`/office/jobs/${jobId}`);
  await expect(page.getByRole("heading", { name: `Hand made ${RUN}` })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  const response = await page.goto(`/office/jobs/${jobId}/contract`);
  expect(response?.status()).toBe(404);
  // A job that doesn't exist is still "not found": its contract is asked for alongside the job.
  const missing = await page.goto(`/office/jobs/${crypto.randomUUID()}`);
  expect(missing?.status()).toBe(404);
});
