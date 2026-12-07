import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertNoOwner, BootstrapError, createOwnerAndCompany } from "../../scripts/lib/bootstrap";
import { adminClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { getTestEnv } from "./support/env";
import { createIdentity, disposeIdentities } from "./support/identities";

type SettingsRow = { legal_name: string; timezone: string; brand_primary: string; brand_secondary: string };
let snapshot: SettingsRow;
const createdUsers: string[] = [];

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  const { data, error } = await adminClient()
    .from("company_settings")
    .select("legal_name, timezone, brand_primary, brand_secondary")
    .single();
  if (error !== null) throw new Error(error.message);
  snapshot = data;
});

afterAll(async () => {
  const admin = adminClient();
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
  await admin.from("company_settings").update(snapshot).eq("id", true);
  await disposeIdentities();
});

const input = (overrides: Partial<Parameters<typeof createOwnerAndCompany>[1]> = {}) => ({
  email: `b-${crypto.randomUUID()}@example.test`,
  displayName: "Bootstrap Owner",
  legalName: "Bootstrap Test Co",
  timezone: "America/Los_Angeles",
  brandPrimary: "#123456",
  brandSecondary: "#ABCDEF",
  ...overrides,
});

describe("bootstrap", () => {
  it("refuses when an owner already exists", async () => {
    await createIdentity({ role: "owner" });
    await expect(assertNoOwner(adminClient())).rejects.toThrow(/owner already exists/i);
  });

  it("creates the owner, their contact and the company settings in one run", async () => {
    const admin = adminClient();
    const values = input();
    const { userId } = await createOwnerAndCompany(admin, values);
    createdUsers.push(userId);

    const auth = await admin.auth.admin.getUserById(userId);
    expect(auth.data.user?.email).toBe(values.email);
    expect(auth.data.user?.email_confirmed_at).toBeTruthy();
    const profile = await admin.from("profiles").select("role, status, display_name").eq("id", userId).single();
    expect(profile.data).toEqual({ role: "owner", status: "active", display_name: "Bootstrap Owner" });
    const contact = await admin.from("profile_contacts").select("email").eq("profile_id", userId).single();
    expect(contact.data?.email).toBe(values.email);
    const settings = await admin.from("company_settings").select("legal_name, timezone, brand_primary").single();
    expect(settings.data).toEqual({ legal_name: "Bootstrap Test Co", timezone: "America/Los_Angeles", brand_primary: "#123456" });
    const financial = await admin.from("company_financial_settings").select("id");
    expect(financial.data).toHaveLength(1);
  });

  it("deletes the new login again when the company step fails", async () => {
    const admin = adminClient();
    let caught: unknown;
    try {
      await createOwnerAndCompany(admin, input({ timezone: "Not/AZone" }));
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(BootstrapError);
    const rolledBack = (caught as BootstrapError).rolledBackUserId;
    expect(rolledBack).not.toBeNull();
    const lookup = await admin.auth.admin.getUserById(rolledBack ?? "");
    expect(lookup.data.user).toBeNull();
  });
});
