import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient } from "./support/clients";
import { ensureCompanySettings, setTestMapView } from "./support/company";
import { getTestEnv } from "./support/env";
import { createIdentity, disposeIdentities, signInAs, type TestIdentity } from "./support/identities";
import type { MapView } from "~/lib/map/map-view";

let owner: TestIdentity;
let office: TestIdentity;
let crew: TestIdentity;
// The installation's own map view, put back afterwards: Osborn Testing is shared with the Vercel deployment.
let savedView: MapView | null = null;

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  const saved = await readView();
  if (saved.map_center_lat !== null && saved.map_center_lng !== null && saved.map_zoom !== null) {
    savedView = { lat: saved.map_center_lat, lng: saved.map_center_lng, zoom: saved.map_zoom };
  }
  await setTestMapView(null);
  owner = await createIdentity({ role: "owner" });
  office = await createIdentity({ role: "office" });
  crew = await createIdentity({ role: "crew" });
});

afterAll(async () => {
  // Every step runs even if one fails, and all failures are reported.
  const failures: string[] = [];
  for (const [name, run] of [
    ["restore map view", () => setTestMapView(savedView)],
    ["dispose identities", () => disposeIdentities()],
  ] as const) {
    try {
      await run();
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failures.length > 0) throw new Error(`Cleanup failed:\n${failures.join("\n")}`);
});

async function readView() {
  const { data, error } = await adminClient()
    .from("company_settings")
    .select("map_center_lat, map_center_lng, map_zoom")
    .single();
  if (error !== null) throw error;
  return data;
}

describe("company map view", () => {
  it("lets the owner set all three values", async () => {
    const client = await signInAs(owner);
    const { error } = await client
      .from("company_settings")
      .update({ map_center_lat: 40.2015, map_center_lng: -77.1889, map_zoom: 11 })
      .eq("id", true);
    expect(error).toBeNull();
    expect(await readView()).toEqual({ map_center_lat: 40.2015, map_center_lng: -77.1889, map_zoom: 11 });
  });

  it("refuses a partly set view", async () => {
    await setTestMapView(null);
    const client = await signInAs(owner);
    const { error } = await client.from("company_settings").update({ map_center_lat: 40.2015 }).eq("id", true);
    expect(error?.code).toBe("23514");
  });

  it("does not let office change the view", async () => {
    await setTestMapView({ lat: 40.2015, lng: -77.1889, zoom: 11 });
    const client = await signInAs(office);
    await client.from("company_settings").update({ map_zoom: 14 }).eq("id", true);
    expect((await readView()).map_zoom).toBe(11);
  });

  it("does not let crew read company settings", async () => {
    const client = await signInAs(crew);
    const { data, error } = await client.from("company_settings").select("map_center_lat").maybeSingle();
    expect(error).toBeNull();
    expect(data).toBeNull();
  });

  it("audits the owner's change including the zoom", async () => {
    await setTestMapView(null);
    const client = await signInAs(owner);
    const updated = await client
      .from("company_settings")
      .update({ map_center_lat: 40.25, map_center_lng: -77.2, map_zoom: 12 })
      .eq("id", true);
    expect(updated.error).toBeNull();
    const { data, error } = await client
      .from("audit_log")
      .select("actor_id, after")
      .eq("table_name", "company_settings")
      .eq("action", "update")
      .order("id", { ascending: false })
      .limit(1);
    expect(error).toBeNull();
    expect(data?.[0]?.actor_id).toBe(owner.id);
    expect(data?.[0]?.after).toMatchObject({ map_zoom: 12 });
  });
});
