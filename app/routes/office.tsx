import { data, Outlet } from "react-router";
import { CommandShell } from "~/components/command/CommandShell";
import { FieldShell } from "~/components/field/FieldShell";
import { navItemsFor } from "~/lib/auth/nav";
import { roleLabel } from "~/lib/auth/roles";
import { requireUser } from "~/lib/auth/session.server";
import { companyDisplayName, getCompanyPublic } from "~/lib/company.server";
import { unreadCount } from "~/lib/notifications.server";
import { shellThemeFor } from "~/lib/theme/shell-theme";
import type { Route } from "./+types/office";

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireUser(request);
  const [unread, company] = await Promise.all([unreadCount(session), getCompanyPublic(session.supabase)]);
  return data(
    {
      theme: shellThemeFor(session.user.role),
      company: company === null ? null : { name: companyDisplayName(company), timeZone: company.timezone },
      user: { displayName: session.user.displayName, roleLabel: roleLabel(session.user.role) },
      nav: navItemsFor(session.user.role, { hasUnread: unread > 0 }),
    },
    { headers: session.headers },
  );
}

export default function OfficeLayout({ loaderData }: Route.ComponentProps) {
  const { theme, company, user, nav } = loaderData;
  if (theme === "command") {
    return (
      <CommandShell company={company} user={user} nav={nav}>
        <Outlet />
      </CommandShell>
    );
  }
  return (
    <FieldShell company={company} user={user} nav={nav}>
      <Outlet />
    </FieldShell>
  );
}
