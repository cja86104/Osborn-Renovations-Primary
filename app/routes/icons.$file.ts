import { z } from "zod";
import { getCompanyPublic } from "~/lib/company.server";
import { renderIcon } from "~/lib/pwa/icon.server";
import { parseIconFile } from "~/lib/pwa/manifest";
import { createSupabaseAnonClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/icons.$file";

const SOURCE_TIMEOUT_MS = 10_000;

/**
 * The installed app's icon at 180, 192 or 512 px, made from the published App icon. With no App icon uploaded there
 * is no icon (404): missing company data is hidden.
 */
export async function loader({ params }: Route.LoaderArgs) {
  const file = z.string().max(16).safeParse(params.file);
  const size = file.success ? parseIconFile(file.data) : null;
  if (size === null) return new Response("Not found", { status: 404 });
  const supabase = createSupabaseAnonClient();
  const company = await getCompanyPublic(supabase);
  if (company?.icon_path == null) return new Response("Not found", { status: 404 });
  const sourceUrl = supabase.storage.from("public-site").getPublicUrl(company.icon_path).data.publicUrl;
  const source = await fetch(sourceUrl, { signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS) });
  if (!source.ok) return new Response("Icon unavailable", { status: 502 });
  const png = await renderIcon(Buffer.from(await source.arrayBuffer()), size, company.brand_primary);
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" },
  });
}
