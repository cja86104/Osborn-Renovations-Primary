import { companyDisplayName, getCompanyPublic } from "~/lib/company.server";
import { buildManifest, iconVersion } from "~/lib/pwa/manifest";
import { createSupabaseAnonClient } from "~/lib/supabase/server.server";

/** The web app manifest, from the public company projection; 404 before the company is set up. */
export async function loader() {
  const company = await getCompanyPublic(createSupabaseAnonClient());
  if (company === null) return new Response("Not found", { status: 404 });
  const manifest = buildManifest({
    name: companyDisplayName(company),
    primary: company.brand_primary,
    iconVersion: company.icon_path === null ? null : iconVersion(company.icon_path),
  });
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-cache" },
  });
}
