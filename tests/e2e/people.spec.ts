// People, invitations and staff (Task 11, spec 2026-12-09 §5.4; Phase 1 plan's Task 11 cases).
// Invitations made through the screen send a real email at once, so their addresses are Resend's test inbox
// (delivered+<label>@resend.dev), which keeps test sends off the domain's reputation. The emailed token is wiped
// once sent, so the acceptance step uses an invitation made with a known token (create_invitation, no email).
import { expect, type Page, test } from "@playwright/test";
import { createInvitationToken } from "~/lib/auth/tokens.server";
import { adminClient } from "../integration/support/clients";
import { ensureCompanySettings } from "../integration/support/company";
import {
  createAuthOnlyUser,
  createIdentity,
  createJob,
  createSubCompany,
  disposeIdentities,
  signInAs,
  type TestIdentity,
} from "../integration/support/identities";
import { signIn, signInThroughUi } from "./support/auth";

const RUN = Math.random().toString(36).slice(2, 8);
const testInbox = (label: string) => `delivered+osborn-${RUN}-${label}@resend.dev`;
let owner: TestIdentity;
let office: TestIdentity;
let crew: TestIdentity;
let job: string;
let otherJob: string;
let company: string;

test.beforeAll(async () => {
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner", displayName: `People Owner ${RUN}` });
  office = await createIdentity({ role: "office", displayName: `People Office ${RUN}` });
  crew = await createIdentity({ role: "crew", displayName: `People Crew ${RUN}` });
  job = await createJob(`People Kitchen ${RUN}`);
  otherJob = await createJob(`People Other ${RUN}`);
  company = await createSubCompany(`People Plumbing ${RUN}`, "Plumbing");
});

test.afterAll(async () => {
  const failures: string[] = [];
  for (const [name, run] of [
    // Emails sent to the test inbox are recorded against those addresses; remove this run's.
    [
      "remove this run's invitations",
      async () => {
        const { error } = await adminClient().from("invitations").delete().like("email", `delivered+osborn-${RUN}-%`);
        if (error !== null) throw new Error(error.message);
      },
    ],
    [
      "remove test-inbox emails",
      async () => {
        const { error } = await adminClient().from("outbound_operations").delete().like("recipient", `delivered+osborn-${RUN}-%`);
        if (error !== null) throw new Error(error.message);
      },
    ],
    ["dispose identities", () => disposeIdentities()],
  ] as const) {
    try {
      await run();
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failures.length > 0) throw new Error(failures.join("; "));
});

/** Opens People from the account menu (desktop) or More (phone). */
async function openPeople(page: Page, phone: boolean): Promise<void> {
  if (phone) {
    await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "People" }).click();
  } else {
    await page.getByRole("banner").getByRole("button", { name: /account menu/i }).click();
    await page.getByRole("menuitem", { name: "People" }).click();
  }
  await expect(page.getByRole("heading", { level: 1, name: "People" })).toBeVisible();
}

const main = (page: Page) => page.getByRole("main");

test("office's role menu has no owner or office option", async ({ page }, testInfo) => {
  await signInThroughUi(page, office);
  await openPeople(page, testInfo.project.name === "iphone-webkit");
  await page.getByRole("button", { name: "Invite someone" }).click();
  const roles = main(page).getByLabel("Role", { exact: true });
  await expect(roles.locator("option")).toHaveText(["Crew lead", "Crew", "Trade partner", "Homeowner"]);
});

test("inviting a sub without a sub company shows a field error", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/people?invite=1");
  await main(page).getByLabel("Email", { exact: true }).fill(testInbox("nocompany"));
  await main(page).getByLabel("Name", { exact: true }).fill("Ray Nocompany");
  await main(page).getByLabel("Role", { exact: true }).selectOption("sub");
  await main(page).getByLabel("Job", { exact: true }).selectOption({ label: `People Kitchen ${RUN}` });
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(main(page).getByText("Choose the trade partner company.")).toBeVisible();
  // What was typed is kept.
  await expect(main(page).getByLabel("Email", { exact: true })).toHaveValue(testInbox("nocompany"));
  const { data } = await adminClient().from("invitations").select("id").eq("email", testInbox("nocompany"));
  expect(data).toEqual([]);
});

test("an invitation shows in the list, then is gone after revoke", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/people?invite=1");
  await main(page).getByLabel("Email", { exact: true }).fill(testInbox("crew"));
  await main(page).getByLabel("Name", { exact: true }).fill("Cora Crew");
  await main(page).getByLabel("Role", { exact: true }).selectOption("crew");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(main(page).getByRole("status")).toHaveText(`Invitation sent to ${testInbox("crew")}.`);
  // The form closes once sent, so a second click can't send a duplicate.
  await expect(page.getByRole("button", { name: "Send invitation" })).toHaveCount(0);
  await page.goto("/office/people?tab=invitations");
  const row = main(page).getByRole("listitem").filter({ hasText: testInbox("crew") });
  await expect(row).toContainText("Cora Crew");
  await expect(row).toContainText("Sent");
  await row.getByRole("button", { name: `Revoke invitation for ${testInbox("crew")}` }).click();
  await expect(main(page).getByRole("status")).toHaveText("Invitation revoked.");
  await expect(main(page).getByRole("listitem").filter({ hasText: testInbox("crew") })).toHaveCount(0);
});

test("full invite path: the homeowner accepts and sees that job only", async ({ page, browser }) => {
  // Owner invites through the screen (the real form, the real email to the test inbox).
  await signInThroughUi(page, owner);
  await page.goto(`/office/people?invite=1&job=${job}`);
  await main(page).getByLabel("Email", { exact: true }).fill(testInbox("homeowner"));
  await main(page).getByLabel("Name", { exact: true }).fill("Erin Homeowner");
  await main(page).getByLabel("Role", { exact: true }).selectOption("homeowner");
  await expect(main(page).getByLabel("Job", { exact: true })).toHaveValue(job);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(main(page).getByRole("status")).toHaveText(`Invitation sent to ${testInbox("homeowner")}.`);
  const sent = await adminClient().from("invitations").select("job_id, intended_role").eq("email", testInbox("homeowner")).is("revoked_at", null).single();
  expect(sent.data).toEqual({ job_id: job, intended_role: "homeowner" });

  // Acceptance: the emailed token is wiped once sent, so the same invitation is reissued with a known token
  // (a new invitation for the same person and job replaces the open one, 0012).
  const { token, tokenHash } = createInvitationToken();
  const reissued = await (await signInAs(owner)).rpc("create_invitation", {
    p_email: testInbox("homeowner"),
    p_display_name: "Erin Homeowner",
    p_role: "homeowner",
    p_token_hash: tokenHash,
    p_expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    p_job: job,
  });
  expect(reissued.error).toBeNull();
  const invitee = await createAuthOnlyUser(testInbox("homeowner"));
  const link = await adminClient().auth.admin.generateLink({ type: "magiclink", email: invitee.email });
  if (link.error !== null) throw new Error(link.error.message);

  const context = await browser.newContext();
  try {
    const home = await context.newPage();
    const params = new URLSearchParams({ token_hash: link.data.properties.hashed_token, type: "magiclink", next: `/invite/${token}` });
    await home.goto(`/auth/callback?${params.toString()}`);
    await home.getByRole("button", { name: "Accept and continue" }).click();
    await expect(home).toHaveURL(/\/portal$/, { timeout: 15_000 });
    await expect(home.getByRole("heading", { level: 1, name: `People Kitchen ${RUN}` })).toBeVisible();
    await expect(home.getByText(`People Other ${RUN}`)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("office posting role=office directly gets an error and no invitation exists", async ({ page }) => {
  await signInThroughUi(page, office);
  await page.goto("/office/people?invite=1");
  await main(page).getByLabel("Email", { exact: true }).fill(testInbox("forged"));
  await main(page).getByLabel("Name", { exact: true }).fill("Forged Office");
  // A crafted form: add the option the screen never offers office.
  await main(page)
    .getByLabel("Role", { exact: true })
    .evaluate((select) => {
      const option = document.createElement("option");
      option.value = "office";
      option.textContent = "Office";
      select.append(option);
    });
  await main(page).getByLabel("Role", { exact: true }).selectOption("office");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(main(page).getByText("You can't invite someone with this role.")).toBeVisible();
  const { data } = await adminClient().from("invitations").select("id").eq("email", testInbox("forged"));
  expect(data).toEqual([]);
});

test("owner disables a crew member and they are signed out on their next request", async ({ page, browser }) => {
  const context = await browser.newContext();
  try {
    const crewPage = await context.newPage();
    await signIn(crewPage, crew);
    await signInThroughUi(page, owner);
    await page.goto("/office/people");
    await main(page).getByRole("button", { name: `Disable People Crew ${RUN}` }).click();
    await expect(main(page).getByRole("status")).toHaveText("Disabled.");
    await crewPage.reload();
    await expect(crewPage).toHaveURL(/\/auth\/sign-in/);
    await main(page).getByRole("button", { name: `Enable People Crew ${RUN}` }).click();
    await expect(main(page).getByRole("status")).toHaveText("Enabled.");
  } finally {
    await context.close();
  }
});

test("Invite from the job panel presets the job", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto(`/office/jobs/${otherJob}`);
  await page.getByRole("link", { name: "Invite", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/office/people\\?invite=1&job=${otherJob}$`));
  await main(page).getByLabel("Role", { exact: true }).selectOption("homeowner");
  await expect(main(page).getByLabel("Job", { exact: true })).toHaveValue(otherJob);
});

test("Invite person on a company card presets role and company", async ({ page }) => {
  await signInThroughUi(page, owner);
  await page.goto("/office/trade-partners");
  await page
    .locator("section", { has: page.getByRole("heading", { level: 2, name: `People Plumbing ${RUN}` }) })
    .getByRole("link", { name: "Invite person" })
    .click();
  await expect(main(page).getByLabel("Role", { exact: true })).toHaveValue("sub");
  await expect(main(page).getByLabel("Trade partner company")).toHaveValue(company);
});

test("office disables and re-enables a homeowner (set_user_status allows it)", async ({ page }) => {
  const homeowner = await createIdentity({ role: "homeowner", displayName: `People Homeowner ${RUN}` });
  await signInThroughUi(page, office);
  await page.goto("/office/people?tab=homeowners");
  await main(page).getByRole("button", { name: `Disable People Homeowner ${RUN}` }).click();
  await expect(main(page).getByRole("status")).toHaveText("Disabled.");
  const { data } = await adminClient().from("profiles").select("status").eq("id", homeowner.id).single();
  expect(data?.status).toBe("disabled");
  await main(page).getByRole("button", { name: `Enable People Homeowner ${RUN}` }).click();
  await expect(main(page).getByRole("status")).toHaveText("Enabled.");
});

test("a preset role office may not invite is dropped", async ({ page }) => {
  await signInThroughUi(page, office);
  await page.goto("/office/people?invite=1&role=office");
  await expect(main(page).getByLabel("Role", { exact: true })).toHaveValue("crew");
});

test("Invite on a complete job still presets that job", async ({ page }) => {
  const done = await createJob(`People Done ${RUN}`, { status: "complete" });
  await signInThroughUi(page, owner);
  await page.goto(`/office/people?invite=1&job=${done}`);
  await main(page).getByLabel("Role", { exact: true }).selectOption("homeowner");
  await expect(main(page).getByLabel("Job", { exact: true })).toHaveValue(done);
});
