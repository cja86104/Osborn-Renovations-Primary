import { expect, test } from "@playwright/test";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import {
  addMemberAsFixture,
  createIdentity,
  createJob,
  disposeIdentities,
  setCrewNotes,
  type TestIdentity,
} from "../integration/support/identities";
import { signIn } from "./support/auth";

let oneJob: TestIdentity;
let twoJobs: TestIdentity;
let noJobs: TestIdentity;
let phone: string | null = null;

test.beforeAll(async () => {
  await ensureCompanySettings();
  const { data } = await adminClient().from("company_settings").select("phone").single();
  phone = data?.phone ?? null;
  await adminClient().from("company_settings").update({ phone: "717-555-0142" }).eq("id", true);
  oneJob = await createIdentity({ role: "homeowner", displayName: "Hana Home" });
  twoJobs = await createIdentity({ role: "homeowner", displayName: "Tom Two" });
  noJobs = await createIdentity({ role: "homeowner", displayName: "Nina None" });
  const kitchen = await createJob("Portal Kitchen Renovation", { work_details: "New cabinets and counters\nKeep the old floor" });
  await setCrewNotes(kitchen, "Lockbox 4417");
  await addMemberAsFixture(kitchen, oneJob.id);
  await addMemberAsFixture(await createJob("Portal Older Deck"), twoJobs.id);
  await addMemberAsFixture(await createJob("Portal Newer Bath"), twoJobs.id);
});

test.afterAll(async () => {
  await adminClient().from("company_settings").update({ phone }).eq("id", true);
  await disposeIdentities();
});

test("the homeowner sees their job as the heading, its status, and how to reach the office", async ({ page }) => {
  await signIn(page, oneJob);
  await expect(page.getByRole("heading", { level: 1, name: "Portal Kitchen Renovation" })).toBeVisible();
  await expect(page.getByText("Pre-construction").first()).toBeVisible();
  const contact = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: "Contact the office" }) });
  await expect(contact.getByRole("link", { name: /717-555-0142/ })).toHaveAttribute("href", "tel:7175550142");
  expect(await page.locator("main").innerText()).not.toMatch(/\bnull\b|\bundefined\b/);
});

// Spec 2026-12-13: the homeowner reads the work details, never the crew notes.
test("the homeowner sees the work details and not the crew notes", async ({ page }) => {
  await signIn(page, oneJob);
  const details = page.locator("section.panel-cut", { has: page.locator("h2", { hasText: "Work details" }) });
  await expect(details).toContainText("New cabinets and counters");
  await expect(page.locator("main")).not.toContainText("Lockbox 4417");
  await expect(page.locator("main")).not.toContainText("Crew notes");
});

test("a homeowner with a job but no work details sees no Work details panel", async ({ page }) => {
  await signIn(page, twoJobs);
  await expect(page.getByRole("heading", { level: 1, name: "Portal Newer Bath" })).toBeVisible();
  await expect(page.locator("section.panel-cut h2", { hasText: "Work details" })).toHaveCount(0);
});

test("a homeowner on two jobs opens the newest and can switch", async ({ page }) => {
  await signIn(page, twoJobs);
  await expect(page.getByRole("heading", { level: 1, name: "Portal Newer Bath" })).toBeVisible();
  await page.getByLabel("Your projects").selectOption({ label: "Portal Older Deck" });
  await expect(page.getByRole("heading", { level: 1, name: "Portal Older Deck" })).toBeVisible();
  await expect(page).toHaveURL(/\?job=/);
});

test("a project chosen before the page runs in the browser still opens", async ({ page }) => {
  await signIn(page, twoJobs);
  // The page as the server sends it, with its code held back until the choice is made.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() === "script") await held;
    await route.continue();
  });
  await page.goto("/portal", { waitUntil: "commit" });
  await expect(page.getByRole("heading", { level: 1, name: "Portal Newer Bath" })).toBeVisible();
  await page.getByLabel("Your projects").selectOption({ label: "Portal Older Deck" });
  release();
  await expect(page.getByRole("heading", { level: 1, name: "Portal Older Deck" })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\?job=/);
});

test("a homeowner with no job yet gets a welcome and the office contact", async ({ page }) => {
  await signIn(page, noJobs);
  await expect(page.getByRole("heading", { level: 1, name: "Welcome" })).toBeVisible();
  await expect(page.getByText("The office will add your project here.")).toBeVisible();
  await expect(page.getByRole("link", { name: /717-555-0142/ })).toBeVisible();
});
