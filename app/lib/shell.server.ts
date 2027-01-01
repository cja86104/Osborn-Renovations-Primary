import { data } from "react-router";
import { menuItemsFor, navItemsFor } from "~/lib/auth/nav";
import { roleLabel } from "~/lib/auth/roles";
import type { RequiredSession } from "~/lib/auth/session.server";
import { getBrand } from "~/lib/brand.server";
import { initialsOf } from "~/lib/initials";
import { unreadFlags } from "~/lib/notifications.server";

/** What every area layout needs for its shell: brand, signed-in user, rail items and account menu items. */
export async function shellData(session: RequiredSession) {
  const [unread, brand] = await Promise.all([unreadFlags(session), getBrand(session.supabase)]);
  // Bootstrapping the first owner creates the company row; a signed-in app without one is a broken installation.
  if (brand === null) throw data("The company isn't set up yet.", { status: 503, headers: session.headers });
  return {
    brand,
    user: {
      displayName: session.user.displayName,
      initials: initialsOf(session.user.displayName),
      roleLabel: roleLabel(session.user.role),
    },
    nav: navItemsFor(session.user.role, { hasUnread: unread.any, hasUnreadLeads: unread.leads, hasUnreadMessages: unread.messages }),
    menu: menuItemsFor(session.user.role, { hasUnread: unread.any }),
  };
}
