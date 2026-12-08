import type { Database } from "~/lib/database.types";
import { type MapView, parseMapView } from "~/lib/map/map-view";
import type { AppSupabaseClient } from "~/lib/supabase/server.server";

export type CompanyPublic = Database["public"]["Views"]["company_public"]["Row"];

/** The company's public projection, or null before the first owner has set the company up. */
export async function getCompanyPublic(supabase: AppSupabaseClient): Promise<CompanyPublic | null> {
  const { data, error } = await supabase.from("company_public").select("*").maybeSingle();
  if (error !== null) throw error;
  return data;
}

/** DBA when set, otherwise the legal name. */
export function companyDisplayName(company: Pick<CompanyPublic, "legal_name" | "dba">): string {
  const dba = company.dba?.trim() ?? "";
  return dba !== "" ? dba : company.legal_name;
}

/** The company's display name from the public projection, or null before setup. */
export async function getCompanyDisplayName(supabase: AppSupabaseClient): Promise<string | null> {
  const company = await getCompanyPublic(supabase);
  return company === null ? null : companyDisplayName(company);
}

/** The owner-set office map view, or null when unset or when the signed-in user is not org staff (RLS hides the row). */
export async function getMapView(supabase: AppSupabaseClient): Promise<MapView | null> {
  const { data, error } = await supabase
    .from("company_settings")
    .select("map_center_lat, map_center_lng, map_zoom")
    .maybeSingle();
  if (error !== null) throw error;
  return data === null ? null : parseMapView(data);
}
