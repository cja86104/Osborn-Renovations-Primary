import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, anonClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { getTestEnv } from "./support/env";
import { createIdentity, createSubCompany, disposeIdentities, signInAs, type TestIdentity } from "./support/identities";

let owner: TestIdentity;
let office: TestIdentity;
let office2: TestIdentity;
let crew: TestIdentity;
let homeowner: TestIdentity;
let subA: TestIdentity;
let subCompanyA: string;
let subCompanyB: string;
let laborRateId: string;

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner" });
  office = await createIdentity({ role: "office" });
  office2 = await createIdentity({ role: "office" });
  crew = await createIdentity({ role: "crew" });
  homeowner = await createIdentity({ role: "homeowner" });
  subCompanyA = await createSubCompany("Test Plumbing Co", "Plumbing");
  subCompanyB = await createSubCompany("Test Electric Co", "Electrical");
  subA = await createIdentity({ role: "sub", subCompanyId: subCompanyA });
  const day = 1 + Math.floor(Math.random() * 27);
  const { data, error } = await adminClient()
    .from("labor_rates")
    .insert({ role: "crew", rate_cents_per_hour: 3100, effective_from: `1901-02-${String(day).padStart(2, "0")}` })
    .select("id")
    .single();
  if (error !== null) throw new Error(error.message);
  laborRateId = data.id;
});

afterAll(async () => {
  await adminClient().from("labor_rates").delete().eq("id", laborRateId);
  await disposeIdentities();
});

describe("pricing data stays with owner and office", () => {
  it("office can read company_financial_settings (control)", async () => {
    const client = await signInAs(office);
    const { data, error } = await client.from("company_financial_settings").select("default_markup_bps");
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("crew cannot read company_financial_settings", async () => {
    const client = await signInAs(crew);
    const { data } = await client.from("company_financial_settings").select("default_markup_bps");
    expect(data ?? []).toHaveLength(0);
  });

  it("crew cannot read labor_rates", async () => {
    const client = await signInAs(crew);
    const { data } = await client.from("labor_rates").select("rate_cents_per_hour");
    expect(data ?? []).toHaveLength(0);
  });
});

describe("company settings", () => {
  it("homeowner reads company_public", async () => {
    const client = await signInAs(homeowner);
    const { data, error } = await client.from("company_public").select("legal_name, timezone");
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("anonymous visitors read company_public", async () => {
    const { data, error } = await anonClient().from("company_public").select("legal_name");
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("homeowner cannot read the full company_settings row", async () => {
    const client = await signInAs(homeowner);
    const { data } = await client.from("company_settings").select("contract_boilerplate");
    expect(data ?? []).toHaveLength(0);
  });

  it("office cannot update company settings", async () => {
    const client = await signInAs(office);
    const before = await adminClient().from("company_settings").select("dba").single();
    await client.from("company_settings").update({ dba: "Changed by office" }).eq("id", true);
    const after = await adminClient().from("company_settings").select("dba").single();
    expect(after.data?.dba).toBe(before.data?.dba);
  });
});

describe("roles", () => {
  it("office cannot change a role", async () => {
    const client = await signInAs(office);
    const { error } = await client.rpc("set_user_role", { p_user: crew.id, p_role: "crew_lead" });
    expect(error?.code).toBe("42501");
  });

  it("owner can change a staff role", async () => {
    const client = await signInAs(owner);
    const { error } = await client.rpc("set_user_role", { p_user: crew.id, p_role: "crew_lead" });
    expect(error).toBeNull();
    const { data } = await adminClient().from("profiles").select("role").eq("id", crew.id).single();
    expect(data?.role).toBe("crew_lead");
    await client.rpc("set_user_role", { p_user: crew.id, p_role: "crew" });
  });

  it("a user cannot change their own role by updating profiles", async () => {
    const client = await signInAs(crew);
    const { error } = await client.from("profiles").update({ role: "owner" }).eq("id", crew.id);
    expect(error).not.toBeNull();
    const { data } = await adminClient().from("profiles").select("role").eq("id", crew.id).single();
    expect(data?.role).toBe("crew");
  });

  it("nobody can insert into profiles directly", async () => {
    const client = await signInAs(owner);
    const { error } = await client
      .from("profiles")
      .insert({ id: crypto.randomUUID(), role: "owner", display_name: "Intruder" });
    expect(error).not.toBeNull();
  });
});

describe("account status", () => {
  it("office can disable and re-enable crew", async () => {
    const client = await signInAs(office);
    expect((await client.rpc("set_user_status", { p_user: crew.id, p_status: "disabled" })).error).toBeNull();
    expect((await client.rpc("set_user_status", { p_user: crew.id, p_status: "active" })).error).toBeNull();
  });

  it("office cannot disable another office user", async () => {
    const client = await signInAs(office);
    const { error } = await client.rpc("set_user_status", { p_user: office2.id, p_status: "disabled" });
    expect(error?.code).toBe("42501");
  });

  it("a disabled user loses access on their next request", async () => {
    const crewClient = await signInAs(crew);
    const before = await crewClient.from("profiles").select("id").eq("id", crew.id);
    expect(before.data).toHaveLength(1);

    const ownerClient = await signInAs(owner);
    expect((await ownerClient.rpc("set_user_status", { p_user: crew.id, p_status: "disabled" })).error).toBeNull();
    try {
      const after = await crewClient.from("profiles").select("id").eq("id", crew.id);
      expect(after.data ?? []).toHaveLength(0);
      const staff = await crewClient.from("profiles").select("id").eq("id", owner.id);
      expect(staff.data ?? []).toHaveLength(0);
    } finally {
      await ownerClient.rpc("set_user_status", { p_user: crew.id, p_status: "active" });
    }
  });
});

describe("sub companies", () => {
  it("a sub sees their own company and not another", async () => {
    const client = await signInAs(subA);
    const { data, error } = await client.from("sub_companies").select("id");
    expect(error).toBeNull();
    const ids = (data ?? []).map((row) => row.id);
    expect(ids).toContain(subCompanyA);
    expect(ids).not.toContain(subCompanyB);
  });
});
