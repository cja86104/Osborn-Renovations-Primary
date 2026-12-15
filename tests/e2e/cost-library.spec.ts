// Cost library (Phase 3A, Task 8; spec 2026-12-14 §7, locked mockups docs/design/2026-12-14-phase-3a-mockups):
// owner and office keep cost codes, items and assemblies from a phone; archive hides an item and restore brings
// it back; crew, trade partners and homeowners have no Cost library and are sent to their own home.
// Library rows are only archived in the app, never deleted, so this run's rows (named with RUN) are removed with
// the admin client afterwards, assemblies first, then items, then codes.
import { expect, type Page, test } from "@playwright/test";
import { homePathFor } from "~/lib/auth/areas";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import {
  createIdentity,
  createSubCompany,
  disposeIdentities,
  type TestIdentity,
} from "../integration/support/identities";
import { signIn, signInThroughUi } from "./support/auth";

const RUN = Math.random().toString(36).slice(2, 8);
let office: TestIdentity;
let crewLead: TestIdentity;
let sub: TestIdentity;
let homeowner: TestIdentity;

test.beforeAll(async () => {
  await ensureCompanySettings();
  office = await createIdentity({
    role: "office",
    displayName: `Library Office ${RUN}`,
  });
  crewLead = await createIdentity({
    role: "crew_lead",
    displayName: `Library Lead ${RUN}`,
  });
  sub = await createIdentity({
    role: "sub",
    subCompanyId: await createSubCompany(`Library Tile ${RUN}`, "Tile"),
    displayName: `Library Sub ${RUN}`,
  });
  homeowner = await createIdentity({
    role: "homeowner",
    displayName: `Library Homeowner ${RUN}`,
  });
});

test.afterAll(async () => {
  const admin = adminClient();
  const failures: string[] = [];
  const assemblies = await admin
    .from("assemblies")
    .select("id")
    .ilike("name", `%${RUN}%`);
  if (assemblies.error !== null)
    failures.push(`find assemblies: ${assemblies.error.message}`);
  const assemblyIds = (assemblies.data ?? []).map((a) => a.id);
  if (assemblyIds.length > 0) {
    const parts = await admin
      .from("assembly_items")
      .delete()
      .in("assembly_id", assemblyIds);
    if (parts.error !== null)
      failures.push(`delete assembly items: ${parts.error.message}`);
    const gone = await admin
      .from("assemblies")
      .delete()
      .in("id", assemblyIds)
      .select("id");
    if (gone.error !== null || gone.data.length !== assemblyIds.length)
      failures.push("delete assemblies");
  }
  const items = await admin
    .from("cost_items")
    .delete()
    .ilike("name", `%${RUN}%`)
    .select("id");
  if (items.error !== null)
    failures.push(`delete items: ${items.error.message}`);
  const codes = await admin
    .from("cost_codes")
    .delete()
    .ilike("name", `%${RUN}%`)
    .select("id");
  if (codes.error !== null)
    failures.push(`delete codes: ${codes.error.message}`);
  try {
    await disposeIdentities();
  } catch (e) {
    failures.push(
      `dispose identities: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  if (failures.length > 0) throw new Error(failures.join("; "));
});

/**
 * Opens the Cost library from the account menu (desktop title bar) or More (phones, where the title bar's menu is
 * hidden), as people.spec.ts opens People.
 */
async function openLibrary(page: Page, phone: boolean): Promise<void> {
  if (phone) {
    await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Cost library" }).click();
  } else {
    await page.getByRole("banner").getByRole("button", { name: /account menu/i }).click();
    await page.getByRole("menuitem", { name: "Cost library" }).click();
  }
  await expect(
    page.getByRole("heading", { level: 1, name: "Cost library" }),
  ).toBeVisible();
}

test("office adds a cost code, an item and an assembly from a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInThroughUi(page, office);
  await openLibrary(page, true);

  await page.getByRole("link", { name: "Cost codes" }).click();
  await page.getByRole("button", { name: "Add cost code" }).click();
  await page.getByLabel("Code", { exact: true }).fill(`T-${RUN}`);
  await page.getByLabel("Name", { exact: true }).fill(`Tile ${RUN}`);
  await page
    .getByLabel("What goes in it (optional)")
    .fill("Tile, setting materials, tile labor");
  await page.getByRole("button", { name: "Save cost code" }).click();
  await expect(page.getByText(`T-${RUN} added.`)).toBeVisible();
  // The row says what goes in the code (0036), and it was stored as typed.
  await expect(
    page.getByRole("listitem").filter({ hasText: `T-${RUN} · Tile ${RUN}` }),
  ).toContainText("Tile, setting materials, tile labor");
  const stored = await adminClient()
    .from("cost_codes")
    .select("description")
    .eq("code", `T-${RUN}`)
    .single();
  expect(stored.data?.description).toBe("Tile, setting materials, tile labor");

  await page.getByRole("link", { name: "Items" }).click();
  await page.getByRole("button", { name: "Add item" }).click();
  await page.locator("label").filter({ hasText: /^Material$/ }).click();
  await page.getByLabel("Name", { exact: true }).fill(`Porcelain tile ${RUN}`);
  await page.getByLabel("Unit", { exact: true }).selectOption("sq_ft");
  await page.getByLabel("Unit cost").fill("4.25");
  await page.getByLabel("Markup %").fill("30");
  await page
    .getByLabel("Cost code")
    .selectOption({ label: `T-${RUN} · Tile ${RUN}` });
  await page.getByRole("button", { name: "Save item" }).click();
  const row = page
    .getByRole("listitem")
    .filter({ hasText: `Porcelain tile ${RUN}` });
  await expect(row).toContainText("$4.25");
  await expect(row).toContainText("per sq ft");
  await expect(row).toContainText("30%");

  await page.getByRole("link", { name: "Assemblies" }).click();
  await page.getByRole("button", { name: "Add assembly" }).click();
  await page.getByLabel("Name", { exact: true }).fill(`Shower walls ${RUN}`);
  await page.getByLabel("Sold by").selectOption("sq_ft");
  await page
    .getByLabel("Item 1", { exact: true })
    .selectOption({ label: `Porcelain tile ${RUN} · sq ft` });
  await page.getByLabel("Quantity per unit 1").fill("1.1");
  await page.getByRole("button", { name: "Save assembly" }).click();
  await expect(
    page.getByRole("listitem").filter({ hasText: `Shower walls ${RUN}` }),
  ).toContainText("1 item");
});

test("archive hides an item and restore brings it back", async ({
  page,
}, testInfo) => {
  await signInThroughUi(page, office);
  await openLibrary(page, testInfo.project.name === "iphone-webkit");
  await page.getByRole("link", { name: "Cost codes" }).click();
  await page.getByRole("button", { name: "Add cost code" }).click();
  await page.getByLabel("Code", { exact: true }).fill(`A-${RUN}`);
  await page.getByLabel("Name", { exact: true }).fill(`Archive ${RUN}`);
  await page.getByRole("button", { name: "Save cost code" }).click();
  // Wait for the save to land before leaving the tab, or the item form loads without the new code.
  await expect(page.getByText(`A-${RUN} added.`)).toBeVisible();
  await page.getByRole("link", { name: "Items" }).click();
  await page.getByRole("button", { name: "Add item" }).click();
  await page.locator("label").filter({ hasText: /^Equipment$/ }).click();
  await page.getByLabel("Name", { exact: true }).fill(`Tile saw ${RUN}`);
  await page.getByLabel("Unit", { exact: true }).selectOption("day");
  await page.getByLabel("Unit cost").fill("65");
  await page
    .getByLabel("Cost code")
    .selectOption({ label: `A-${RUN} · Archive ${RUN}` });
  await page.getByRole("button", { name: "Save item" }).click();

  const row = page.getByRole("listitem").filter({ hasText: `Tile saw ${RUN}` });
  await row.getByRole("button", { name: `Archive Tile saw ${RUN}` }).click();
  await expect(
    page.getByRole("listitem").filter({ hasText: `Tile saw ${RUN}` }),
  ).toHaveCount(0);
  await page.getByLabel("Show archived").check();
  const archived = page
    .getByRole("listitem")
    .filter({ hasText: `Tile saw ${RUN}` });
  await expect(archived).toContainText("Archived");
  await archived
    .getByRole("button", { name: `Restore Tile saw ${RUN}` })
    .click();
  await page.getByLabel("Show archived").uncheck();
  await expect(
    page.getByRole("listitem").filter({ hasText: `Tile saw ${RUN}` }),
  ).toBeVisible();
});

test("crew lead, trade partner and homeowner have no Cost library and are sent to their own home", async ({
  page,
}) => {
  for (const person of [crewLead, sub, homeowner]) {
    await page.context().clearCookies();
    await signIn(page, person);
    await page.getByRole("button", { name: /account menu/ }).click();
    await expect(
      page.getByRole("menuitem", { name: "Cost library" }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.goto("/office/library");
    await expect(page).toHaveURL(new RegExp(`${homePathFor(person.role)}$`));
  }
});

test("items filter by kind", async ({ page }, testInfo) => {
  await signInThroughUi(page, office);
  await openLibrary(page, testInfo.project.name === "iphone-webkit");
  await page.getByRole("link", { name: "Cost codes" }).click();
  await page.getByRole("button", { name: "Add cost code" }).click();
  await page.getByLabel("Code", { exact: true }).fill(`K-${RUN}`);
  await page.getByLabel("Name", { exact: true }).fill(`Kinds ${RUN}`);
  await page.getByRole("button", { name: "Save cost code" }).click();
  await expect(page.getByText(`K-${RUN} added.`)).toBeVisible();
  await page.getByRole("link", { name: "Items" }).click();
  for (const [kind, name] of [
    ["Material", `Grout ${RUN}`],
    ["Labor", `Tile setting ${RUN}`],
  ] as const) {
    await page.getByRole("button", { name: "Add item" }).click();
    await page.locator("label").filter({ hasText: new RegExp(`^${kind}$`) }).click();
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Unit cost").fill("10");
    await page.getByLabel("Cost code").selectOption({ label: `K-${RUN} · Kinds ${RUN}` });
    await page.getByRole("button", { name: "Save item" }).click();
    await expect(page.getByText(`${name} added.`)).toBeVisible();
  }
  await page.getByLabel("Search the library").fill(RUN);
  await page.getByLabel("Kind").selectOption("labor");
  await expect(page).toHaveURL(/kind=labor/);
  await expect(page.getByRole("listitem").filter({ hasText: `Tile setting ${RUN}` })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: `Grout ${RUN}` })).toHaveCount(0);
});

test("a template is renamed in the library, and deleting it asks first", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "one run is enough: the database decides");
  const body = [
    {
      name: "Scope",
      recommended_option_index: 0,
      options: [
        {
          name: "Standard",
          lines: [
            {
              kind: "item",
              item_kind: "material",
              description: "Grout",
              unit: "lump_sum",
              qty_milli: 1000,
              unit_cost_cents: 5000,
              markup_bps: 0,
              cost_code_id: null,
              special_order: false,
              special_order_note: null,
              source_item_id: null,
              source_assembly_id: null,
              assembly_group: null,
              archived_source: false,
            },
          ],
        },
      ],
    },
  ];
  const made = await adminClient()
    .from("estimate_templates")
    .insert({ name: `Shower ${RUN}`, body })
    .select("id")
    .single();
  if (made.error !== null) throw new Error(made.error.message);
  try {
    await signInThroughUi(page, office);
    await page.goto("/office/library?tab=templates");
    await page.getByRole("button", { name: `Edit Shower ${RUN}` }).click();
    await page.getByLabel("Template name").fill(`Walk-in shower ${RUN}`);
    await page.getByRole("button", { name: "Save template" }).click();
    await expect(page.getByText("Template saved.")).toBeVisible();
    const renamed = await adminClient()
      .from("estimate_templates")
      .select("name, body")
      .eq("id", made.data.id)
      .single();
    expect(renamed.data?.name).toBe(`Walk-in shower ${RUN}`);
    expect(JSON.stringify(renamed.data?.body)).toContain("Grout");

    // Someone else deletes it first: Delete says so above the list, and the list drops it.
    await page.getByRole("button", { name: `Delete Walk-in shower ${RUN}` }).click();
    await expect(page.getByRole("dialog")).toContainText("goes for good");
    const gone = await adminClient().from("estimate_templates").delete().eq("id", made.data.id).select("id");
    expect(gone.data).toHaveLength(1);
    await page.getByRole("button", { name: "Delete template" }).click();
    await expect(page.getByText("That one is gone. Reload the page.")).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: `Walk-in shower ${RUN}` })).toHaveCount(0);
  } finally {
    await adminClient().from("estimate_templates").delete().eq("id", made.data.id);
  }
});
