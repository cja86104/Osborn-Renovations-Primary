import { expect, type Page, test } from "@playwright/test";
import { brandShades } from "~/lib/theme/brand";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import { createIdentity, createJob, disposeIdentities, type TestIdentity } from "../integration/support/identities";
import { signInThroughUi } from "./support/auth";
import { tokenColor } from "./support/style";

let owner: TestIdentity;
let crew: TestIdentity;
let originalDba: string | null = null;

test.beforeAll(async () => {
  await ensureCompanySettings();
  const { data } = await adminClient().from("company_settings").select("dba").single();
  originalDba = data?.dba ?? null;
  owner = await createIdentity({ role: "owner", displayName: "Olivia Owner" });
  crew = await createIdentity({ role: "crew", displayName: "Carl Crew" });
});

test.afterAll(async () => {
  await adminClient().from("company_settings").update({ dba: originalDba }).eq("id", true);
  await disposeIdentities();
});

test("owner gets the Command Center look", async ({ page }) => {
  await signInThroughUi(page, owner);
  await expect(page.locator('[data-theme="command"]')).toBeVisible();
});

test("the title bar clock shows the time without a hydration error", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "iphone-webkit", "desktop title bar; phones use More and show no clock (mockup)");
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") consoleErrors.push(msg.text());
  });
  await signInThroughUi(page, owner);
  await expect(page.getByRole("banner").locator("time").first()).toHaveText(/^\d{1,2}:\d{2}\s?(AM|PM)$/, { timeout: 3_000 });
  expect(consoleErrors.filter((t) => /hydrat|didn't match|did not match|#418|#419|#425/i.test(t))).toEqual([]);
});

test("a long company name never makes the phone title bar scroll sideways", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
  const set = await adminClient()
    .from("company_settings")
    .update({ dba: "Osborn Renovations and Restoration Contractors of Cumberland County Pennsylvania" })
    .eq("id", true);
  if (set.error !== null) throw new Error(`set dba: ${set.error.message}`);
  let failure: Error | null = null;
  try {
    await checkLongNameTitleBar(page);
  } catch (error) {
    failure = error instanceof Error ? error : new Error(String(error));
  }
  // Put the name back even when a check above failed (tests share Osborn Testing), then report everything.
  const restore = await adminClient().from("company_settings").update({ dba: originalDba }).eq("id", true).select("id");
  if (restore.error !== null || restore.data.length !== 1) {
    throw new Error(`restore dba: ${restore.error?.message ?? "no row"}`, { cause: failure ?? undefined });
  }
  if (failure !== null) throw failure;
});

async function checkLongNameTitleBar(page: Page): Promise<void> {
  await signInThroughUi(page, owner);
  const banner = page.getByRole("banner");
  await expect(banner).toBeVisible();
  const overflow = await banner.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(pageOverflow).toBeLessThanOrEqual(0);
  // With an uploaded logo the wordmark is the image and the name never shows; otherwise the long name is cut.
  if ((await banner.locator("img[data-wordmark]").count()) === 0) {
    const wordmark = banner.getByText("Osborn Renovations and Restoration Contractors of Cumberland County Pennsylvania");
    const cut = await wordmark.evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(cut).toBe(true);
  }
}

test("crew get the daylight look", async ({ page }) => {
  await signInThroughUi(page, crew);
  await expect(page.locator('[data-theme="daylight"]')).toBeVisible();
});

test("the page carries the company's brand colors", async ({ page }) => {
  const { data } = await adminClient().from("company_settings").select("brand_primary, brand_secondary").single();
  await signInThroughUi(page, owner);
  const vars = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return {
      primary: style.getPropertyValue("--brand-primary").trim(),
      secondary: style.getPropertyValue("--brand-secondary").trim(),
    };
  });
  expect(vars).toEqual({ primary: data?.brand_primary, secondary: data?.brand_secondary });
});

test("crew navigation targets are at least 48px tall on a phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
  await signInThroughUi(page, crew);
  const links = page.getByRole("navigation", { name: "Main" }).getByRole("link");
  await expect(links).toHaveCount(3); // Today, Messages, Notifications
  for (const link of await links.all()) {
    const box = await link.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
  }
});

test("the crew sign-out button is at least 48px tall on a phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
  await signInThroughUi(page, crew);
  await page.goto("/office/account");
  const box = await page.getByRole("button", { name: "Sign out" }).last().boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
});

test("the owner's notifications sit in a Command Center panel", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/notifications");
  await expect(page.locator("section.panel-cut h1")).toHaveText(/notifications/i);
  await expect(page.getByRole("heading", { name: /^notifications$/i })).toHaveCount(1);
});

test("the owner can sign out from the account menu", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "iphone-webkit", "desktop title bar; phones use More and show no clock (mockup)");
  await signInThroughUi(page, owner);
  await page.getByRole("banner").getByRole("button", { name: /account menu/i }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/auth\/sign-in/);
});

test("the Command Center title bar matches the mockup: title, wordmark, 12-hour clock", async ({ page }, testInfo) => {
  await signInThroughUi(page, owner);
  const banner = page.getByRole("banner");
  await expect(banner.getByText("Command Center", { exact: true })).toBeVisible();
  if (testInfo.project.name !== "iphone-webkit") await expect(banner.locator("time").first()).toHaveText(/(AM|PM)$/);
});

test("the owner's account menu holds Notifications, Account, Settings and Sign out", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "iphone-webkit", "desktop title bar; phones use More and show no clock (mockup)");
  await signInThroughUi(page, owner);
  await page.getByRole("banner").getByRole("button", { name: /account menu/i }).click();
  for (const name of ["Notifications", "Account", "Settings", "Sign out"]) {
    await expect(page.getByRole("menuitem", { name })).toBeVisible();
  }
});

test("office has no Settings in the account menu", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "iphone-webkit", "desktop title bar; phones use More and show no clock (mockup)");
  const office = await createIdentity({ role: "office", displayName: "Menu Office" });
  await signInThroughUi(page, office);
  await page.getByRole("banner").getByRole("button", { name: /account menu/i }).click();
  await expect(page.getByRole("menuitem", { name: "Notifications" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Settings" })).toHaveCount(0);
});

test("crew can sign out from the title bar's account menu", async ({ page }) => {
  await signInThroughUi(page, crew);
  const button = page.getByRole("banner").getByRole("button", { name: /account menu/i });
  const box = await button.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  await button.click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/auth\/sign-in/);
});

test("the owner home shows the mockup's Phase 1 panels with real data", async ({ page }) => {
  await createJob("Panel Test Job");
  await signInThroughUi(page, owner);
  for (const title of ["Notifications", "Recent Jobs", "Job Status"]) {
    await expect(page.locator("section.panel-cut h2", { hasText: new RegExp(`^${title}$`) })).toBeVisible();
  }
  // Today and Team come with their real content in Phases 7–8; nothing stands in for them now.
  for (const title of ["Today", "Team"]) {
    await expect(page.locator("section.panel-cut h2", { hasText: new RegExp(`^${title}$`, "i") })).toHaveCount(0);
  }
  const recent = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: /^Recent Jobs$/ }) });
  await expect(recent.getByRole("listitem").filter({ hasText: "Panel Test Job" })).toContainText("Pre-construction");
  const status = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: /^Job Status$/ }) });
  await expect(status.getByRole("listitem").filter({ hasText: /^Pre-construction\s*[1-9]\d*$/ })).toHaveCount(1);
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/\bnull\b|\bundefined\b|\bNaN\b/);
});

test("on a phone the Command Center bar has Home, New projects and More; there is no Job map, and More holds Settings", async ({ page }, testInfo) => {
  // Chris, 10 Dec 2026: on a phone Job map only reopened the home page, so it is gone from the bar and from More.
  test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
  await signInThroughUi(page, owner);
  const bar = page.getByRole("navigation", { name: "Main" });
  await expect(bar.getByRole("link")).toHaveText(["Home", "New projects"]);
  await bar.getByRole("button", { name: "More" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("link", { name: "Job map" })).toHaveCount(0);
  await expect(sheet.getByRole("link", { name: "New projects" })).toHaveCount(0);
  await expect(sheet.getByRole("link", { name: "Settings" })).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Sign out" })).toBeVisible();
});

test("the owner can reach their account from More on a phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
  await signInThroughUi(page, owner);
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "More" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Account" }).click();
  await expect(page).toHaveURL(/\/office\/account$/);
  // The sheet closes with the page change instead of covering the new page.
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the desktop rail stays below the title bar when the page scrolls", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "desktop layout only");
  await signInThroughUi(page, owner);
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  const banner = await page.getByRole("banner").boundingBox();
  const home = await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Job map" }).boundingBox();
  expect(home?.y ?? 0).toBeGreaterThanOrEqual((banner?.y ?? 0) + (banner?.height ?? 0) - 1);
});


test("the Notifications panel's View all link is a full-size tap target", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
  await signInThroughUi(page, owner);
  const box = await page.getByRole("link", { name: "View all" }).boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
});

test("focus rings inside cut-corner panels sit inside the panel", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "keyboard focus on desktop");
  await signInThroughUi(page, owner);
  const link = page.getByRole("link", { name: "View all" });
  // Sign-in ended with a mouse click; a key press puts the page in keyboard mode, as a keyboard user's would be.
  await page.keyboard.press("Tab");
  await link.focus();
  await expect(link).toBeFocused();
  expect(await link.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
  const offset = await link.evaluate((el) => getComputedStyle(el).outlineOffset);
  expect(offset).toBe("-3px");
});

test("daylight text fields have 2px outlines in the brand's dark ink", async ({ page }) => {
  const { data } = await adminClient().from("company_settings").select("brand_primary").single();
  const ink = brandShades(data?.brand_primary ?? "#16191D").ink;
  await signInThroughUi(page, crew);
  await page.goto("/office/account");
  const field = page.getByLabel("Your name");
  const style = await field.evaluate((el) => {
    const s = getComputedStyle(el);
    return { width: s.borderTopWidth, color: s.borderTopColor };
  });
  expect(style).toEqual({ width: "2px", color: `rgb(${[1, 3, 5].map((i) => Number.parseInt(ink.slice(i, i + 2), 16)).join(", ")})` });
});

test("the page behind the dark shell is dark too (iOS overscroll)", async ({ page }) => {
  await signInThroughUi(page, owner);
  // The address changes a moment before the Command Center renders; read the colors once it has.
  await expect(page.locator('[data-theme="command"]')).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-page-surface", "dark");
  const colors = await page.evaluate(() => ({
    html: getComputedStyle(document.documentElement).backgroundColor,
    body: getComputedStyle(document.body).backgroundColor,
  }));
  // The page takes the darkest shade of the installation's primary brand color (brandShades).
  const { data } = await adminClient().from("company_settings").select("brand_primary").single();
  const midnight = brandShades(data?.brand_primary ?? "#16191D").midnight;
  const rgb = `rgb(${[1, 3, 5].map((i) => Number.parseInt(midnight.slice(i, i + 2), 16)).join(", ")})`;
  expect(colors).toEqual({ html: rgb, body: rgb });
});

// Mockup fidelity pass (9 Dec 2026): the gold frame, the rail's active tile and the phone bar's labels.
test("the Command Center sits in a gold frame on desktop", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "desktop layout only");
  await signInThroughUi(page, owner);
  const frame = page.locator("[data-shell-frame]");
  await expect(frame).toBeVisible();
  const border = await frame.evaluate((el) => getComputedStyle(el).borderTopColor);
  expect(border).toBe(await tokenColor(frame, "--color-line-strong"));
  const box = await frame.boundingBox();
  const viewport = page.viewportSize();
  expect(box?.x ?? 0).toBeGreaterThanOrEqual(8);
  expect(box?.y ?? 0).toBeGreaterThanOrEqual(8);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual((viewport?.width ?? 0) - 8);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual((viewport?.height ?? 0) - 8);
});

test("on a short window the stage scrolls inside the frame and the account circle stays visible", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "desktop layout only");
  await page.setViewportSize({ width: 1280, height: 720 });
  await signInThroughUi(page, owner);
  const frame = page.locator("[data-shell-frame]");
  await expect(frame).toBeVisible();
  const box = await frame.boundingBox();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(720);
  await expect(page.getByRole("banner").getByRole("button", { name: /account menu/i })).toBeInViewport();
});

test("the active rail tile is a gold-outlined box and rail links show a focus ring", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "desktop layout only");
  await signInThroughUi(page, owner);
  const rail = page.getByRole("navigation", { name: "Main" });
  const active = rail.getByRole("link", { name: "Job map" });
  const border = await active.evaluate((el) => getComputedStyle(el).borderTopColor);
  expect(border).toBe(await tokenColor(rail, "--color-line-strong"));
  // Browsers show the focus ring for keyboard use: press Tab once so the focus below counts as keyboard focus.
  await page.keyboard.press("Tab");
  await active.focus();
  expect(await active.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");
});

test("the phone bar labels are in the interface font, not HUD capitals", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-webkit", "phone layout only");
  await signInThroughUi(page, owner);
  const label = page.getByRole("navigation", { name: "Main" }).getByText("Home", { exact: true });
  const style = await label.evaluate((el) => ({ transform: getComputedStyle(el).textTransform, font: getComputedStyle(el).fontFamily }));
  expect(style.transform).toBe("none");
  expect(style.font).toMatch(/^"?Hanken Grotesk/);
});

// Final review (9 Dec 2026): the framed desktop shell keeps the browser's own scrolling.
test("on desktop a new page opens at the top and Back returns to where you were", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "desktop layout only");
  await page.setViewportSize({ width: 1280, height: 720 });
  await signInThroughUi(page, owner);
  await page.goto("/office/settings");
  await expect(page.getByRole("heading", { name: "Brand art" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)).toBe(true);
  await page.mouse.move(640, 500);
  await page.mouse.wheel(0, 1500);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  const scrolled = await page.evaluate(() => window.scrollY);
  await page.getByRole("banner").getByRole("button", { name: /account menu/i }).click();
  await page.getByRole("menuitem", { name: /Notifications/ }).click();
  await expect(page).toHaveURL(/\/office\/notifications$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/office\/settings$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolled);
});

test("a missing page under the Command Center is readable", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/no-such-page");
  const heading = page.getByRole("heading", { level: 1, name: "Page not found" });
  await expect(heading).toBeVisible();
  const colors = await heading.evaluate((el) => ({ text: getComputedStyle(el).color, page: getComputedStyle(document.body).backgroundColor }));
  const lum = (rgb: string) => {
    const [r = 0, g = 0, b = 0] = (rgb.match(/\d+(\.\d+)?/g) ?? []).map(Number).map((v) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [lum(colors.text), lum(colors.page)].sort((a, b) => b - a);
  expect(((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05)).toBeGreaterThanOrEqual(7);
});
