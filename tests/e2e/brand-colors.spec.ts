// The screens follow the brand colors in company settings (9 Dec 2026): the dark family's backgrounds come from
// the primary's shades and every gold line from the accent, so a contractor's own colors repaint the app.
import { expect, test } from "@playwright/test";
import { brandShades } from "~/lib/theme/brand";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { addMemberAsFixture, createIdentity, createJob, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import { signIn } from "./support/auth";

const FOREST = "#1B5E20";
const COPPER = "#B87333";
let saved: { brand_primary: string; brand_secondary: string } | null = null;
let owner: TestIdentity;
let crew: TestIdentity;

const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

test.beforeAll(async () => {
  await ensureCompanySettings();
  const { data, error } = await adminClient().from("company_settings").select("brand_primary, brand_secondary").single();
  if (error !== null) throw error;
  saved = data;
  const set = await adminClient().from("company_settings").update({ brand_primary: FOREST, brand_secondary: COPPER }).eq("id", true).select("id");
  if (set.error !== null || set.data.length !== 1) throw new Error(`set brand colors: ${set.error?.message ?? "no row"}`);
  owner = await createIdentity({ role: "owner", displayName: "Brand Owner" });
  crew = await createIdentity({ role: "crew", displayName: "Brand Crew" });
  await addMemberAsFixture(await createJob("Brand Colors Job"), crew.id);
});

test.afterAll(async () => {
  const failures: string[] = [];
  if (saved !== null) {
    const restore = await adminClient().from("company_settings").update(saved).eq("id", true).select("id");
    if (restore.error !== null || restore.data.length !== 1) failures.push(`restore brand colors: ${restore.error?.message ?? "no row"}`);
  }
  try {
    await disposeIdentities();
  } catch (error) {
    failures.push(`dispose identities: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (failures.length > 0) throw new Error(failures.join("; "));
});

test("the dark screens take their background from the primary and their gold lines from the accent", async ({ page }) => {
  await signIn(page, owner);
  await expect(page.locator('[data-theme="command"]')).toBeVisible();
  const colors = await page.evaluate(() => {
    const panel = document.querySelector("section.panel-cut");
    return {
      page: getComputedStyle(document.body).backgroundColor,
      panelBorder: panel === null ? "" : getComputedStyle(panel).borderTopColor,
    };
  });
  expect(colors.page).toBe(rgb(brandShades(FOREST).midnight));
  // The accent at 75%: copper's channels with transparency.
  expect(colors.panelBorder.replace(/\s/g, "")).toMatch(/^(rgba\(184,115,51,0\.75\)|color\(srgb0\.72\d*0\.45\d*0\.2\d*\/0\.75\))$/);
});

test("the crew screens take their text color from the primary", async ({ page }) => {
  await signIn(page, crew);
  const heading = page.getByRole("heading", { level: 1, name: "Today" });
  await expect(heading).toBeVisible();
  expect(await heading.evaluate((el) => getComputedStyle(el).color)).toBe(rgb(brandShades(FOREST).ink));
});
