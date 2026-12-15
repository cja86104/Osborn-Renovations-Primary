// Estimate builder (Phase 3A, Task 9; spec 2026-12-14 §7, locked mockups docs/design/2026-12-14-phase-3a-mockups):
// a three-option kitchen built from assemblies on a phone or a desktop, versions that never change, the reload
// message after someone else saved, the iPhone fit, a won lead's read-only estimate, and templates.
// Library rows this run makes (named with RUN) are removed with the admin client; leads with estimates are removed
// by disposeLeads through delete_customer (0035), templates by name.
import { expect, type Page, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import {
  createIdentity,
  disposeIdentities,
  signInAs,
  type TestIdentity,
} from "../integration/support/identities";
import {
  createLeadFixture,
  disposeLeads,
} from "../integration/support/leads";
import { signInThroughUi } from "./support/auth";

const RUN = crypto.randomUUID().slice(0, 8);
let office: TestIdentity;
let owner: TestIdentity;
let codeId = "";
let doorsId = "";
let installId = "";
let assemblyId = "";

test.beforeAll(async () => {
  await ensureCompanySettings();
  office = await createIdentity({
    role: "office",
    displayName: `Builder Office ${RUN}`,
  });
  owner = await createIdentity({
    role: "owner",
    displayName: `Builder Owner ${RUN}`,
  });
  const admin = adminClient();
  const code = await admin
    .from("cost_codes")
    .insert({ code: `K-${RUN}`, name: `Kitchen ${RUN}` })
    .select("id")
    .single();
  if (code.error !== null) throw new Error(code.error.message);
  codeId = code.data.id;
  const items = await admin
    .from("cost_items")
    .insert([
      {
        kind: "material",
        name: `Cabinet box ${RUN}`,
        unit: "linear_ft",
        unit_cost_cents: 24500,
        markup_bps: 2500,
        cost_code_id: codeId,
      },
      {
        kind: "labor",
        name: `Cabinet install ${RUN}`,
        unit: "linear_ft",
        unit_cost_cents: 4650,
        markup_bps: 2500,
        cost_code_id: codeId,
      },
    ])
    .select("id, name");
  if (items.error !== null) throw new Error(items.error.message);
  doorsId = items.data.find((i) => i.name.startsWith("Cabinet box"))?.id ?? "";
  installId =
    items.data.find((i) => i.name.startsWith("Cabinet install"))?.id ?? "";
  const assembly = await admin
    .from("assemblies")
    .insert({ name: `Base cabinet run ${RUN}`, unit: "linear_ft" })
    .select("id")
    .single();
  if (assembly.error !== null) throw new Error(assembly.error.message);
  assemblyId = assembly.data.id;
  const parts = await admin.from("assembly_items").insert([
    {
      assembly_id: assemblyId,
      cost_item_id: doorsId,
      qty_per_unit_milli: 1000,
      sort: 0,
    },
    {
      assembly_id: assemblyId,
      cost_item_id: installId,
      qty_per_unit_milli: 1000,
      sort: 1,
    },
  ]);
  if (parts.error !== null) throw new Error(parts.error.message);
});

test.afterAll(async () => {
  const admin = adminClient();
  const failures: string[] = [];
  try {
    await disposeLeads(owner);
  } catch (e) {
    failures.push(e instanceof Error ? e.message : String(e));
  }
  const templates = await admin
    .from("estimate_templates")
    .delete()
    .ilike("name", `%${RUN}%`);
  if (templates.error !== null)
    failures.push(`templates: ${templates.error.message}`);
  const parts = await admin
    .from("assembly_items")
    .delete()
    .eq("assembly_id", assemblyId);
  if (parts.error !== null)
    failures.push(`assembly items: ${parts.error.message}`);
  const assembly = await admin.from("assemblies").delete().eq("id", assemblyId);
  if (assembly.error !== null)
    failures.push(`assembly: ${assembly.error.message}`);
  const items = await admin
    .from("cost_items")
    .delete()
    .ilike("name", `%${RUN}%`);
  if (items.error !== null) failures.push(`items: ${items.error.message}`);
  const code = await admin.from("cost_codes").delete().eq("id", codeId);
  if (code.error !== null) failures.push(`code: ${code.error.message}`);
  try {
    await disposeIdentities();
  } catch (e) {
    failures.push(e instanceof Error ? e.message : String(e));
  }
  if (failures.length > 0) throw new Error(failures.join("; "));
});

/** A lead with an estimate started by the office person; returns the lead's id. */
async function leadWithEstimate(
  name: string,
  templateId?: string,
): Promise<string> {
  const { leadId } = await createLeadFixture({
    name: `${name} ${RUN}`,
    ownerId: office.id,
    description: `Kitchen remodel ${RUN}`,
  });
  const session = await signInAs(office);
  const started = await session.rpc("start_estimate", {
    p_lead: leadId,
    p_template: templateId,
  });
  if (started.error !== null) throw new Error(started.error.message);
  return leadId;
}

async function openBuilder(page: Page, leadId: string): Promise<void> {
  await signInThroughUi(page, office);
  await page.goto(`/office/leads/${leadId}/estimate`);
  await expect(
    page.getByRole("heading", { level: 1, name: `Kitchen remodel ${RUN}` }),
  ).toBeVisible();
}

/** Phones keep Versions and Save as template in a sheet; desktops show Versions beside the totals. */
const isPhone = (projectName: string) => projectName === "iphone-webkit";

/** Save draft or Save version: in the totals bar on a phone, in the page header on a desktop (one is visible). */
async function save(page: Page, button: "Save draft" | "Save version"): Promise<void> {
  await page.getByRole("button", { name: button, exact: true }).click();
}

/** Opens a section's settings (options, recommended, name, remove) behind its ⋯ button. */
async function sectionSettings(page: Page, section: string): Promise<void> {
  await page.getByRole("button", { name: `${section} settings` }).click();
}

async function addSection(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "Add section" }).click();
  await page.getByLabel("Section name").fill(name);
  await page.getByLabel("Section name").blur();
  await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
}

async function addAssembly(page: Page, quantity: string): Promise<void> {
  await page.getByRole("button", { name: "Add from library" }).first().click();
  const sheet = page.getByRole("dialog");
  await sheet
    .getByLabel("Search items and assemblies")
    .fill(`Base cabinet run ${RUN}`);
  await sheet
    .getByRole("button", { name: new RegExp(`Base cabinet run ${RUN}`) })
    .click();
  await sheet.getByLabel("Quantity").fill(quantity);
  await sheet.getByRole("button", { name: "Add 2 lines" }).click();
  await expect(sheet).toBeHidden();
}

test("office builds a three-option kitchen estimate from assemblies", async ({
  page,
}, testInfo) => {
  const leadId = await leadWithEstimate("Three Options");
  await openBuilder(page, leadId);
  await addSection(page, "Cabinets");
  await addAssembly(page, "30");
  // 30 linear ft × $245.00 at 25% = $9,187.50; 30 × $46.50 at 25% = $1,743.75.
  // Each line is drawn twice (phone sentence, desktop row); one copy is visible.
  await expect(page.getByText(`Cabinet box ${RUN}`).filter({ visible: true })).toBeVisible();
  await expect(page.getByText("$9,187.50").filter({ visible: true }).first()).toBeVisible();
  await sectionSettings(page, "Cabinets");
  await page.getByRole("button", { name: "Add option" }).click();
  await page.getByRole("button", { name: "Add option" }).click();
  await expect(page.getByRole("tab", { name: /Best/ })).toBeVisible();
  await page.getByRole("tab", { name: /Better/ }).click();
  await page.getByRole("button", { name: "Make Better recommended" }).click();
  await expect(
    page.getByRole("tab", { name: /Better.*recommended/ }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Add allowance" }).click();
  await page.getByLabel("Description").fill("Hardware allowance");
  await page.getByLabel("Amount").fill("290");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Add credit" }).click();
  await page
    .getByLabel("What the credit is for")
    .fill("Homeowner keeps the existing range");
  await page.getByLabel("Amount").fill("350");
  await page.getByRole("button", { name: "Done" }).click();
  // The credit line carries its Credit tag (one visible: the phone sentence or the desktop row).
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: "Homeowner keeps the existing range" })
      .getByText("Credit", { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();

  const totals = page.getByRole("region", { name: "Estimate totals" });
  // Better: 9,187.50 + 1,743.75 + 290.00 − 350.00 = 10,871.25.
  await expect(totals).toContainText("$10,871.25");
  await save(page, "Save version");
  await expect(page.getByText("Version 1 saved.")).toBeVisible();
  if (isPhone(testInfo.project.name))
    await expect(page.getByRole("button", { name: /v1, open versions/ })).toBeVisible();
  else
    await expect(page.getByRole("region", { name: "Versions" })).toContainText("Version 1");
});

test("a library price change leaves version 1 unchanged", async ({ page }) => {
  const leadId = await leadWithEstimate("Price Change");
  await openBuilder(page, leadId);
  await addSection(page, "Cabinets");
  await addAssembly(page, "10");
  await save(page, "Save version");
  await expect(page.getByText("Version 1 saved.")).toBeVisible();

  const changed = await adminClient()
    .from("cost_items")
    .update({ unit_cost_cents: 30000 })
    .eq("id", doorsId)
    .select("id");
  if (changed.error !== null || changed.data.length !== 1)
    throw new Error("could not change the library price");
  try {
    const version = await adminClient()
      .from("estimate_versions")
      .select("id, estimates!inner(lead_id)")
      .eq("estimates.lead_id", leadId)
      .single();
    if (version.error !== null) throw new Error(version.error.message);
    await page.goto(
      `/office/leads/${leadId}/estimate?version=${version.data.id}`,
    );
    await expect(page.getByText("Version 1 · read-only").filter({ visible: true })).toBeVisible();
    // 10 × $245.00 at 25% = $3,062.50, as saved; the new $300.00 price never reaches it.
    await expect(page.getByText("$3,062.50").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("$300.00")).toHaveCount(0);
  } finally {
    await adminClient()
      .from("cost_items")
      .update({ unit_cost_cents: 24500 })
      .eq("id", doorsId);
  }
});

test("version 2 then reopen version 1 read-only and start again from it", async ({
  page,
}, testInfo) => {
  const leadId = await leadWithEstimate("Versions");
  await openBuilder(page, leadId);
  await addSection(page, "Demolition");
  await page.getByRole("button", { name: "Add line" }).click();
  await page.getByLabel("Description").fill("Tear-out and haul-away");
  await page.getByLabel("Unit cost").fill("1440");
  await page.getByRole("button", { name: "Done" }).click();
  await save(page, "Save version");
  await expect(page.getByText("Version 1 saved.")).toBeVisible();

  await page.getByLabel("Estimate title").fill(`Second pass ${RUN}`);
  await save(page, "Save version");
  await expect(page.getByText("Version 2 saved.")).toBeVisible();

  const versions = isPhone(testInfo.project.name)
    ? page.getByRole("dialog")
    : page.getByRole("region", { name: "Versions" });
  if (isPhone(testInfo.project.name))
    await page.getByRole("button", { name: /v2, open versions/ }).click();
  await versions
    .getByRole("listitem")
    .filter({ hasText: "Version 1" })
    .getByRole("link", { name: "Open" })
    .click();
  await expect(page.getByText("Version 1 · read-only").filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save version" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Start again from this" }).click();
  await expect(page.getByText("All changes saved").filter({ visible: true })).toBeVisible();
  await expect(page.getByLabel("Estimate title")).not.toHaveValue(
    `Second pass ${RUN}`,
  );
});

test("a stale save shows the reload message", async ({ page }) => {
  const leadId = await leadWithEstimate("Stale");
  await openBuilder(page, leadId);
  // Someone else saves the draft after this page loaded it.
  const session = await signInAs(office);
  const estimate = await adminClient()
    .from("estimates")
    .select("id, title, draft_saved_at")
    .eq("lead_id", leadId)
    .single();
  if (estimate.error !== null) throw new Error(estimate.error.message);
  const saved = await session.rpc("save_estimate_draft", {
    p_estimate: estimate.data.id,
    p_expected: estimate.data.draft_saved_at,
    p_title: `Changed elsewhere ${RUN}`,
    p_sections: [],
  });
  if (saved.error !== null) throw new Error(saved.error.message);

  await page.getByLabel("Estimate title").fill(`Changed here ${RUN}`);
  await save(page, "Save draft");
  await expect(page.getByRole("alert")).toContainText(
    "Someone else changed this estimate. Reload to see it.",
  );
  await expect(page.getByRole("link", { name: "Reload" })).toBeVisible();
});

test("builder fits an iPhone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const leadId = await leadWithEstimate("Fit");
  await openBuilder(page, leadId);
  await addSection(page, "Cabinets");
  await addAssembly(page, "30");
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    view: window.innerWidth,
  }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.view);
  await expect(
    page.getByRole("region", { name: "Estimate totals" }),
  ).toBeInViewport();
  await expect(
    page
      .getByRole("region", { name: "Estimate totals" })
      .getByRole("button", { name: "Save version" }),
  ).toBeInViewport();
});

test("won lead's estimate is read-only", async ({ page }) => {
  const leadId = await leadWithEstimate("Won");
  const session = await signInAs(office);
  const won = await session.rpc("win_lead", {
    p_lead: leadId,
    p_job_name: `Won kitchen ${RUN}`,
  });
  if (won.error !== null) throw new Error(won.error.message);
  await openBuilder(page, leadId);
  await expect(page.getByText("Read-only", { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save draft" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add section" })).toHaveCount(
    0,
  );
});

test("Save as template, then start another lead's estimate from it at today's library prices", async ({
  page,
}, testInfo) => {
  const leadId = await leadWithEstimate("Template Source");
  await openBuilder(page, leadId);
  await addSection(page, "Cabinets");
  await addAssembly(page, "10");
  await save(page, "Save draft");
  await expect(page.getByText("Draft saved.")).toBeVisible();

  // Phone: in the Versions sheet. Desktop: the header's Save as template.
  await page
    .getByRole("button", { name: isPhone(testInfo.project.name) ? /open versions/ : "Save as template" })
    .click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText(
    "Templates are shared company records: leave out names and addresses.",
  );
  await sheet.getByLabel("Template name").fill(`Kitchen mid-range ${RUN}`);
  await sheet.getByRole("button", { name: "Save template" }).click();
  await expect(sheet).toContainText("Template saved.");
  await page.keyboard.press("Escape");

  const template = await adminClient()
    .from("estimate_templates")
    .select("id")
    .eq("name", `Kitchen mid-range ${RUN}`)
    .single();
  if (template.error !== null) throw new Error(template.error.message);
  const changed = await adminClient()
    .from("cost_items")
    .update({ unit_cost_cents: 26000 })
    .eq("id", doorsId)
    .select("id");
  if (changed.error !== null || changed.data.length !== 1)
    throw new Error("could not change the library price");
  try {
    const second = await leadWithEstimate("Template Use", template.data.id);
    await page.goto(`/office/leads/${second}/estimate`);
    // 10 × today's $260.00 at 25% = $3,250.00.
    await expect(page.getByText("$3,250.00").filter({ visible: true }).first()).toBeVisible();
  } finally {
    await adminClient()
      .from("cost_items")
      .update({ unit_cost_cents: 24500 })
      .eq("id", doorsId);
  }

  await page.goto("/office/library?tab=templates");
  const row = page
    .getByRole("listitem")
    .filter({ hasText: `Kitchen mid-range ${RUN}` });
  await expect(row).toBeVisible();
  await row
    .getByRole("button", { name: `Delete Kitchen mid-range ${RUN}` })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete template" }).click();
  await expect(page.getByText("Template deleted.")).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({ hasText: `Kitchen mid-range ${RUN}` }),
  ).toHaveCount(0);
});

// ───────────────────────── Final review fixes (I-1 to I-4, I-9) ─────────────────────────

test("a Save version refused after the draft saved keeps the page on the saved draft (I-1)", async ({ page }) => {
  const leadId = await leadWithEstimate("Refused Version");
  await openBuilder(page, leadId);
  // A section with no line: the draft saves, the version is refused.
  await addSection(page, "Empty");
  await save(page, "Save version");
  await expect(page.getByRole("alert")).toContainText("Draft saved, but no version: Add a line before saving a version.");
  await expect(page.getByRole("button", { name: "Save draft", exact: true })).toBeDisabled();
  // The next save goes through: the page has the stamp the database has (no "Someone else changed…").
  await page.getByLabel("Estimate title").fill(`After refusal ${RUN}`);
  await save(page, "Save draft");
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("unsaved changes keep versions closed until the draft is saved (I-2)", async ({ page }, testInfo) => {
  const leadId = await leadWithEstimate("Dirty Versions");
  await openBuilder(page, leadId);
  await addSection(page, "Demolition");
  await page.getByRole("button", { name: "Add line" }).click();
  await page.getByLabel("Description").fill("Tear-out");
  await page.getByLabel("Unit cost").fill("100");
  await page.getByRole("button", { name: "Done" }).click();
  await save(page, "Save version");
  await expect(page.getByText("Version 1 saved.")).toBeVisible();
  await page.getByLabel("Estimate title").fill(`Unsaved ${RUN}`);
  if (isPhone(testInfo.project.name)) await page.getByRole("button", { name: /open versions/ }).click();
  const versions = isPhone(testInfo.project.name) ? page.getByRole("dialog") : page.getByRole("region", { name: "Versions" });
  await expect(versions.getByRole("link", { name: "Open" })).toHaveCount(0);
  await expect(versions).toContainText("Save the draft first");
  await expect(page.getByLabel("Estimate title")).toHaveValue(`Unsaved ${RUN}`);
});

test("Save waits while a line is open, so a half-typed line is never left out (I-3)", async ({ page }) => {
  const leadId = await leadWithEstimate("Open Editor");
  await openBuilder(page, leadId);
  await addSection(page, "Demolition");
  await page.getByRole("button", { name: "Add line" }).click();
  await page.getByLabel("Description").fill("Tear-out");
  await expect(page.getByRole("button", { name: "Save version", exact: true })).toBeDisabled();
  await expect(page.getByText("Finish the line or section name you're editing (Done or Cancel) to save.")).toBeVisible();
  await page.getByLabel("Unit cost").fill("100");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "Save version", exact: true })).toBeEnabled();
});

test("Start again from a version says when someone else saved the draft (I-4), and a version saves as a template (I-9)", async ({
  page,
}) => {
  const leadId = await leadWithEstimate("Version View");
  await openBuilder(page, leadId);
  await addSection(page, "Demolition");
  await page.getByRole("button", { name: "Add line" }).click();
  await page.getByLabel("Description").fill("Tear-out");
  await page.getByLabel("Unit cost").fill("100");
  await page.getByRole("button", { name: "Done" }).click();
  await save(page, "Save version");
  await expect(page.getByText("Version 1 saved.")).toBeVisible();
  const version = await adminClient()
    .from("estimate_versions")
    .select("id, estimate_id, estimates!inner(lead_id)")
    .eq("estimates.lead_id", leadId)
    .single();
  if (version.error !== null) throw new Error(version.error.message);
  await page.goto(`/office/leads/${leadId}/estimate?version=${version.data.id}`);
  await expect(page.getByText("Version 1 · read-only").filter({ visible: true })).toBeVisible();

  // Someone else saves the draft; Start again is refused and says so.
  const estimate = await adminClient().from("estimates").select("draft_saved_at").eq("id", version.data.estimate_id).single();
  if (estimate.error !== null) throw new Error(estimate.error.message);
  const elsewhere = await (await signInAs(office)).rpc("save_estimate_draft", {
    p_estimate: version.data.estimate_id,
    p_expected: estimate.data.draft_saved_at,
    p_title: `Changed elsewhere ${RUN}`,
    p_sections: [],
  });
  if (elsewhere.error !== null) throw new Error(elsewhere.error.message);
  await page.getByRole("button", { name: "Start again from this" }).click();
  await expect(page.getByRole("alert")).toContainText("Someone else changed this estimate. Reload to see it.");

  // Save this version as a template.
  await page.getByRole("button", { name: "Save as template" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Template name").fill(`From a version ${RUN}`);
  await dialog.getByRole("button", { name: "Save template" }).click();
  await expect(dialog).toContainText("Template saved.");
  await page.keyboard.press("Escape");
});
