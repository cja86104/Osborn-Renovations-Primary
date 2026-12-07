import type { AppSupabaseClient } from "~/lib/supabase/server.server";

/** The company's display name from the public projection (DBA when set), or null before setup. */
export async function getCompanyDisplayName(supabase: AppSupabaseClient): Promise<string | null> {
  const { data, error } = await supabase.from("company_public").select("legal_name, dba").maybeSingle();
  if (error !== null) throw error;
  if (data === null) return null;
  const dba = data.dba?.trim() ?? "";
  return dba !== "" ? dba : data.legal_name;
}
