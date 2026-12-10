import { data, Outlet } from "react-router";
import { PortalShell } from "~/components/portal/PortalShell";
import { requireArea } from "~/lib/auth/area-guard.server";
import type { RequiredSession } from "~/lib/auth/session.server";
import { shellData } from "~/lib/shell.server";
import type { Route } from "./+types/sub";
import { revalidateAroundNotifications } from "~/lib/shell-revalidate";

/** The trade of the signed-in person's company, or null when none is set (their own row; RLS allows it). */
async function companyTrade(session: RequiredSession): Promise<string | null> {
  if (session.user.subCompanyId === null) return null;
  const { data: company, error } = await session.supabase
    .from("sub_companies")
    .select("trade")
    .eq("id", session.user.subCompanyId)
    .maybeSingle();
  if (error !== null) throw error;
  const trade = company?.trade?.trim() ?? "";
  return trade === "" ? null : trade;
}

/** The unread count behind the "New" tags reloads on the way to and from notifications. */
export const shouldRevalidate = revalidateAroundNotifications;

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "sub");
  const [shell, trade] = await Promise.all([shellData(session), companyTrade(session)]);
  return data({ ...shell, trade }, { headers: session.headers });
}

export default function SubLayout({ loaderData }: Route.ComponentProps) {
  const { brand, trade, user, nav, menu } = loaderData;
  return (
    <PortalShell brand={brand} portal="trade_partner" trade={trade} user={user} nav={nav} menu={menu}>
      <Outlet />
    </PortalShell>
  );
}
