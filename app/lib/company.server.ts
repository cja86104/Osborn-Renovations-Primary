import type { Database } from "~/lib/database.types";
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
