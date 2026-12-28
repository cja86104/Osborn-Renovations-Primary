// The Money screen (Phase 5A Task 8; spec 2026-12-27 §5, locked mockups Money and MoneyPhone): the rail tile, each
// filter, each row's job, and who may open it. Osborn Testing holds other invoices too, so only this run's are checked.
import { expect, type Page, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { countersignFixture, createContractTemplateFixture, disposeContractTemplate, homeownerSignsFixture, sendContractFixture, sendInvoiceFixture, wonJobFixture } from "../integration/support/contracts";
import { createAuthOnlyUser, createIdentity, createSubCompany, disposeIdentities, signInAs, type TestIdentity } from "../integration/support/identities";
import { createKitchenTemplateFixture, disposeLeads, disposeTemplates } from "../integration/support/leads";
import { signIn } from "./support/auth";

const RUN = crypto.randomUUID().slice(0, 8);
let office: TestIdentity;
let owner: TestIdentity;
let messagesWere: boolean | null = null;
const jobs: Record<"review" | "open" | "processing" | "paid", { name: string; id: string }> = {
  review: { name: `Money review ${RUN}`, id: "" },
  open: { name: `Money open ${RUN}`, id: "" },
  processing: { name: `Money moving ${RUN}`, id: "" },
  paid: { name: `Money paid ${RUN}`, id: "" },
};
type Kind = keyof typeof jobs;

async function setMessages(on: boolean): Promise<void> {
  const { data, error } = await adminClient().from("company_lead_settings").update({ homeowner_messages_enabled: on }).eq("id", true).select("id");
  if (error !== null || data.length !== 1) throw new Error(`lead settings not changed: ${error?.message ?? "no row"}`);
}
function must(what: string, error: { message: string } | null): void {
  if (error !== null) throw new Error(`${what}: ${error.message}`);
}

test.beforeAll(async () => {
  test.setTimeout(180_000);
  await ensureCompanySettings();
  const lead = await adminClient().from("company_lead_settings").select("homeowner_messages_enabled").single();
  if (lead.error !== null) throw new Error(lead.error.message);
  messagesWere = lead.data.homeowner_messages_enabled;
  await setMessages(false);
  office = await createIdentity({ role: "office", displayName: `Money Office ${RUN}` });
  owner = await createIdentity({ role: "owner", displayName: `Money Owner ${RUN}` });
  const templateId = await createKitchenTemplateFixture(`Money kitchen ${RUN}`);
  await createContractTemplateFixture(owner, RUN);
  const db = await signInAs(office);
  for (const kind of Object.keys(jobs) as Kind[]) {
    const homeowner = await createAuthOnlyUser();
    const sent = await sendContractFixture(office, await wonJobFixture(office, templateId, jobs[kind].name), [{ name: "Dana Miller", email: homeowner.email }]);
    await homeownerSignsFixture(homeowner, "Dana Miller", sent.requests[0]?.key ?? "");
    await countersignFixture(owner, sent);
    jobs[kind].id = sent.jobId;
    // The stage payment, $4,466.67: the live test site's cron can bill the signing one at any time.
    if (kind === "review") {
      must("bill", (await db.rpc("bill_payment", { p_contract: sent.contractId, p_sort: 1 })).error);
      continue;
    }
    const invoice = await sendInvoiceFixture(office, sent.contractId);
    if (kind === "processing") {
      const started = await (await signInAs(homeowner)).rpc("start_payment", { p_invoice: invoice, p_method: "bank" });
      must("start", started.error);
      const { payment } = started.data as { payment?: string };
      if (payment === undefined) throw new Error("the payment wasn't started");
      must("processing", (await adminClient().rpc("record_payment_state", { p_payment: payment, p_status: "processing", p_bank_check: false })).error);
    }
    if (kind === "paid") {
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
      must("check", (await db.rpc("record_offline_payment", { p_invoice: invoice, p_method: "check", p_amount_cents: 446667, p_received_on: today, p_reference: "7001" })).error);
    }
  }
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
  if (failures.length > 0) throw new AggregateError(failures, "money cleanup");
});

const phone = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024;
/** This run's stage invoice on a job: its row on a desktop, its list item on a phone. */
const row = (page: Page, kind: Kind) =>
  (phone(page) ? page.getByRole("list", { name: "Invoices" }).getByRole("listitem") : page.getByRole("table").getByRole("row")).filter({ hasText: jobs[kind].name }).filter({ hasText: "Cabinets installed" });

async function show(page: Page, label: "All" | "To review" | "Open" | "Processing" | "Paid"): Promise<void> {
  if (phone(page)) {
    const picker = page.getByRole("combobox", { name: "Show", exact: true });
    const option = picker.locator("option", { hasText: label === "All" ? /^All invoices/ : new RegExp(`^${label} \\(`) });
    await picker.selectOption((await option.getAttribute("value")) ?? "");
  } else {
    await page.getByRole("navigation", { name: "Show" }).getByRole("link", { name: label === "All" ? "All" : new RegExp(`^${label} \\d+$`), exact: label === "All" }).click();
  }
}

test("Money opens from the rail, or from More on a phone", async ({ page }) => {
  await signIn(page, owner);
  const bar = page.getByRole("navigation", { name: "Main" });
  if (phone(page)) {
    await bar.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Money" }).click();
  } else {
    await bar.getByRole("link", { name: "Money" }).click();
  }
  await expect(page).toHaveURL(/\/office\/money$/);
  await expect(page.getByRole("heading", { level: 1, name: "Money" })).toBeVisible();
  const totals = page.getByRole("region", { name: "Totals" });
  for (const name of ["Owed to you", "Overdue", "On its way", "To review"]) await expect(totals.getByText(name, { exact: true })).toBeVisible();
});

test("each filter and row opens the right thing", async ({ page }) => {
  await signIn(page, office);
  await page.goto("/office/money");
  await expect(row(page, "review")).toContainText("To review");
  await expect(row(page, "open")).toContainText("Due today");
  await expect(row(page, "open")).toContainText("$4,466.67");
  await expect(row(page, "open")).toContainText("Dana Miller");
  await expect(row(page, "processing")).toContainText("Processing");
  await expect(row(page, "paid")).toContainText(/Paid \w{3} \d+/);
  await expect(row(page, "paid")).toContainText("$0.00");
  for (const [label, kind, address] of [
    ["To review", "review", "review"],
    ["Open", "open", "open"],
    ["Processing", "processing", "processing"],
    ["Paid", "paid", "paid"],
  ] as const) {
    await show(page, label);
    await expect(page).toHaveURL(new RegExp(`show=${address}$`));
    await expect(row(page, kind)).toBeVisible();
    for (const other of (Object.keys(jobs) as Kind[]).filter((k) => k !== kind)) await expect(row(page, other)).toHaveCount(0);
  }
  // The filter is in the address, so a reload keeps it.
  await page.reload();
  await expect(row(page, "paid")).toBeVisible();
  await expect(row(page, "open")).toHaveCount(0);
  await show(page, "All");
  await expect(row(page, "open")).toBeVisible();
  await row(page, "open").getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/office/jobs/${jobs.open.id}$`));
  await expect(page.getByRole("region", { name: "Payments", exact: true })).toBeVisible();
});

test("nothing on the page scrolls sideways on a phone", async ({ page }) => {
  test.skip(!phone(page), "phone layout only");
  await signIn(page, office);
  await page.goto("/office/money");
  await expect(row(page, "open")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("crew and trade partners are sent home", async ({ browser }) => {
  const people = [
    [await createIdentity({ role: "crew", displayName: `Money Crew ${RUN}` }), /\/field$/],
    [await createIdentity({ role: "sub", displayName: `Money Plumber ${RUN}`, subCompanyId: await createSubCompany(`Money Plumbing ${RUN}`, "Plumbing") }), /\/sub$/],
  ] as const;
  for (const [person, home] of people) {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await signIn(page, person);
      await page.goto("/office/money");
      await expect(page).toHaveURL(home);
      await expect(page.getByRole("link", { name: "Money" })).toHaveCount(0);
    } finally {
      await context.close();
    }
  }
});
