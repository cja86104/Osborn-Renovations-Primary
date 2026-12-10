import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { removeFilesUploadedBy } from "../integration/support/files";
import { createIdentity, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import { signInThroughUi } from "./support/auth";

// The installed app (Phase 1 Task 12, revised 9 Dec 2026): name and colors from company settings, icons only from an
// uploaded App icon.

let owner: TestIdentity;
let savedIconFileId: string | null;

function check(step: string, result: { error: { message: string } | null }): void {
  if (result.error !== null) throw new Error(`${step}: ${result.error.message}`);
}

async function company(): Promise<{ name: string; primary: string }> {
  const row = await adminClient().from("company_public").select("legal_name, dba, brand_primary").single();
  check("read company", row);
  if (row.data === null) throw new Error("read company: no row");
  const dba = row.data.dba?.trim() ?? "";
  return { name: dba !== "" ? dba : row.data.legal_name, primary: row.data.brand_primary };
}

async function setIcon(fileId: string | null): Promise<void> {
  check("set App icon", await adminClient().from("company_settings").update({ icon_file_id: fileId }).eq("id", true));
}

test.beforeAll(async () => {
  await ensureCompanySettings();
  const row = await adminClient().from("company_settings").select("icon_file_id").single();
  check("read App icon", row);
  savedIconFileId = row.data?.icon_file_id ?? null;
  owner = await createIdentity({ role: "owner", displayName: "Install Owner" });
});

test.afterAll(async () => {
  const failures: string[] = [];
  const step = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  await step("restore App icon", () => setIcon(savedIconFileId));
  await step("remove files", () => removeFilesUploadedBy([owner.id]));
  await step("remove identities", () => disposeIdentities());
  if (failures.length > 0) throw new Error(`Cleanup failed:\n${failures.join("\n")}`);
});

test("the manifest names the app after the company and opens at /", async ({ request }) => {
  const { name, primary } = await company();
  const response = await request.get("/manifest.webmanifest");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/manifest+json");
  const manifest = (await response.json()) as Record<string, unknown>;
  expect(manifest).toMatchObject({ name, start_url: "/", scope: "/", display: "standalone", theme_color: primary });
});

test("with no App icon the app has no icon, but keeps its name and color", async ({ page, request }) => {
  await setIcon(null);
  const { primary } = await company();
  await page.goto("/auth/sign-in");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", primary);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(0);
  const manifest = (await (await request.get("/manifest.webmanifest")).json()) as Record<string, unknown>;
  expect(manifest).not.toHaveProperty("icons");
  expect((await request.get("/icons/192.png")).status()).toBe(404);
});

test("an uploaded App icon becomes the 180, 192 and 512 px home-screen icons", async ({ page, request }) => {
  const art = await sharp({ create: { width: 64, height: 64, channels: 4, background: "#C8A878" } }).png().toBuffer();
  await signInThroughUi(page, owner);
  await page.goto("/office/settings");
  await page.getByLabel("App icon", { exact: true }).setInputFiles({ name: "icon.png", mimeType: "image/png", buffer: art });
  await page.getByRole("button", { name: "Upload app icon" }).click();
  await expect(page.getByText("App icon saved.")).toBeVisible({ timeout: 15_000 });

  await page.goto("/office");
  const touchHref = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  expect(touchHref).toMatch(/^\/icons\/180\.png\?v=[0-9a-z]+$/);
  const manifest = (await (await request.get("/manifest.webmanifest")).json()) as { icons?: { src: string; sizes: string }[] };
  expect(manifest.icons?.map((icon) => icon.sizes)).toEqual(["192x192", "512x512"]);

  for (const [href, size] of [
    [touchHref ?? "", 180],
    [manifest.icons?.[0]?.src ?? "", 192],
    [manifest.icons?.[1]?.src ?? "", 512],
  ] as const) {
    const response = await request.get(href);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/png");
    const meta = await sharp(await response.body()).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["png", size, size]);
  }
  expect((await request.get("/icons/200.png")).status()).toBe(404);
});
