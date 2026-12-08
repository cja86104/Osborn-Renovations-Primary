import { data, Outlet } from "react-router";
import { AppShell } from "~/components/shell/AppShell";
import { navItemsFor } from "~/lib/auth/nav";
import { roleLabel } from "~/lib/auth/roles";
import { requireUser } from "~/lib/auth/session.server";
import { getCompanyDisplayName } from "~/lib/company.server";
import { unreadCount } from "~/lib/notifications.server";
import type { Route } from "./+types/office";

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireUser(request);
  const [unread, companyName] = await Promise.all([unreadCount(session), getCompanyDisplayName(session.supabase)]);
  return data(
    {
      companyName,
      user: { displayName: session.user.displayName, roleLabel: roleLabel(session.user.role) },
      nav: navItemsFor(session.user.role, { hasUnread: unread > 0 }),
    },
    { headers: session.headers },
  );
}

export default function OfficeLayout({ loaderData }: Route.ComponentProps) {
  return (
    <AppShell companyName={loaderData.companyName} user={loaderData.user} nav={loaderData.nav}>
      <Outlet />
    </AppShell>
  );
}
