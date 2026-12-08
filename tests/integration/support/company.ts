import type { MapView } from "~/lib/map/map-view";
import { adminClient } from "./clients";

/** Ensures the single company_settings and company_financial_settings rows exist in the test project. */
export async function ensureCompanySettings(): Promise<void> {
  const admin = adminClient();
  const settings = await admin.from("company_settings").select("id").maybeSingle();
  if (settings.error !== null) throw new Error(`ensureCompanySettings read: ${settings.error.message}`);
  if (settings.data === null) {
    const { error } = await admin.from("company_settings").insert({
      legal_name: "Test Company",
      timezone: "America/New_York",
      brand_primary: "#222222",
      brand_secondary: "#DDDDDD",
    });
    if (error !== null) throw new Error(`ensureCompanySettings insert: ${error.message}`);
  }
  const financial = await admin.from("company_financial_settings").select("id").maybeSingle();
  if (financial.error !== null) throw new Error(`ensureCompanySettings financial read: ${financial.error.message}`);
  if (financial.data === null) {
    const { error } = await admin.from("company_financial_settings").insert({ default_markup_bps: 2000 });
    if (error !== null) throw new Error(`ensureCompanySettings financial insert: ${error.message}`);
  }
}

/** Sets (or clears, with null) the single company row's map view in the test project. */
export async function setTestMapView(view: MapView | null): Promise<void> {
  const { error } = await adminClient()
    .from("company_settings")
    .update(
      view === null
        ? { map_center_lat: null, map_center_lng: null, map_zoom: null }
        : { map_center_lat: view.lat, map_center_lng: view.lng, map_zoom: view.zoom },
    )
    .eq("id", true);
  if (error !== null) throw new Error(`setTestMapView: ${error.message}`);
}
