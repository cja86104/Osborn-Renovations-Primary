import { data, Outlet } from "react-router";
import { PortalShell } from "~/components/portal/PortalShell";
import { requireArea } from "~/lib/auth/area-guard.server";
import { shellData } from "~/lib/shell.server";
import type { Route } from "./+types/portal";
import { revalidateAroundNotifications } from "~/lib/shell-revalidate";

/** The unread count behind the "New" tags reloads on the way to and from notifications. */
export const shouldRevalidate = revalidateAroundNotifications;

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "portal");
  return data(await shellData(session), { headers: session.headers });
}

export default function PortalLayout({ loaderData }: Route.ComponentProps) {
  const { brand, user, nav, menu } = loaderData;
  return (
    <PortalShell brand={brand} portal="homeowner" trade={null} user={user} nav={nav} menu={menu}>
      <Outlet />
    </PortalShell>
  );
}
