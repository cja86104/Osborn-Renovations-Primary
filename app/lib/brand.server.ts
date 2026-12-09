import { type CompanyPublic, companyDisplayName, getCompanyPublic } from "~/lib/company.server";
import type { AppSupabaseClient } from "~/lib/supabase/server.server";
import type { Brand } from "~/lib/theme/wordmark";

type BrandColumns = Pick<
  CompanyPublic,
  "legal_name" | "dba" | "timezone" | "phone" | "email" | "logo_path" | "logo_dark_path" | "icon_path" | "sign_in_image_path"
>;

const present = (value: string | null): string | null => (value === null || value.trim() === "" ? null : value.trim());

/** The brand from the public company projection; `publicUrl` turns a public-site object path into its URL. */
export function brandFrom(company: BrandColumns, publicUrl: (path: string) => string): Brand {
  const url = (path: string | null) => (path === null ? null : publicUrl(path));
  return {
    name: companyDisplayName(company),
    timeZone: company.timezone,
    phone: present(company.phone),
    email: present(company.email),
    logoLight: url(company.logo_path),
    logoDark: url(company.logo_dark_path),
    icon: url(company.icon_path),
    signInImage: url(company.sign_in_image_path),
  };
}

/** The installation's brand, readable signed in or not (0016 company_public); null before the company is set up. */
export async function getBrand(supabase: AppSupabaseClient): Promise<Brand | null> {
  const company = await getCompanyPublic(supabase);
  if (company === null) return null;
  return brandFrom(company, (path) => supabase.storage.from("public-site").getPublicUrl(path).data.publicUrl);
}
