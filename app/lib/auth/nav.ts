import { homePathFor } from "./areas";
import type { AppRole } from "./roles";

/** Which rail/tab icon a nav item shows. */
export type NavIconKey =
  | "home"
  | "job-map"
  | "today"
  | "people"
  | "settings"
  | "notifications"
  | "messages"
  | "account"
  | "more"
  | "projects"
  | "trade-partners"
  | "leads"
  | "money"
  | "site-visits"
  | "library";

export type NavItem = { label: string; to: string; icon: NavIconKey; badge?: "new" };

/**
 * The rail (desktop) and bottom bar (phone) per role, matching the locked mockups. Each later phase adds its
 * tile here when its screen exists. Command Center order (9 Dec 2026): Job map 1, Schedule 7, Money 5, Crew 7,
 * Leads 2, New projects 1 (Plans inside it from Phase 7), Suppliers 10, Trade partners 1; Archive is off the rail.
 * Homeowners: Calendar 7, Photos 8, Files 6, Messages 6; and so on. Nothing appears before its screen does.
 */
export function navItemsFor(role: AppRole, flags: { hasUnread: boolean; hasUnreadLeads?: boolean; hasUnreadMessages?: boolean } = { hasUnread: false }): NavItem[] {
  // Crew, trade partners and homeowners have no notifications panel to glance at in a bar, so the bar carries a
  // Notifications tile that says New when something is unread (Chris, 9 Dec 2026). It stays in the account menu too.
  const notificationsTile = (home: string): NavItem => ({
    label: "Notifications",
    to: `${home}/notifications`,
    icon: "notifications",
    ...(flags.hasUnread ? { badge: "new" as const } : {}),
  });
  // Messages (Phase 6A) says New while a message is unread.
  const messagesTile = (home: string): NavItem => ({
    label: "Messages",
    to: `${home}/messages`,
    icon: "messages",
    ...(flags.hasUnreadMessages === true ? { badge: "new" as const } : {}),
  });
  switch (role) {
    case "owner":
    case "office":
      return [
        { label: "Job map", to: "/office", icon: "job-map" },
        // Second (Chris, 1 Jan 2027; locked mockup Main).
        messagesTile("/office"),
        // Money (Phase 5A): every invoice across jobs.
        { label: "Money", to: "/office/money", icon: "money" },
        // Leads (Phase 2) says New while a lead notification is unread (spec 2026-12-10 §7.1).
        { label: "Leads", to: "/office/leads", icon: "leads", ...(flags.hasUnreadLeads === true ? { badge: "new" as const } : {}) },
        { label: "New projects", to: "/office/projects", icon: "projects" },
        { label: "Trade partners", to: "/office/trade-partners", icon: "trade-partners" },
      ];
    case "homeowner":
      return [{ label: "Home", to: "/portal", icon: "home" }, messagesTile("/portal"), notificationsTile("/portal")];
    case "sub":
      return [{ label: "Home", to: "/sub", icon: "home" }, messagesTile("/sub"), notificationsTile("/sub")];
    case "crew_lead":
    case "crew":
      return [{ label: "Today", to: "/field", icon: "today" }, messagesTile("/field"), notificationsTile("/field")];
  }
}

/** The account menu: notifications and account in the role's own area, People and Cost library for owner and office, Settings for the owner. */
export function menuItemsFor(role: AppRole, flags: { hasUnread: boolean }): NavItem[] {
  const home = homePathFor(role);
  const notifications: NavItem = { label: "Notifications", to: `${home}/notifications`, icon: "notifications" };
  const items: NavItem[] = [flags.hasUnread ? { ...notifications, badge: "new" } : notifications];
  // People (staff, homeowners, invitations) sits in the menu for owner and office (spec 2026-12-09 §5.4).
  if (role === "owner" || role === "office") items.push({ label: "People", to: "/office/people", icon: "people" });
  // The Cost library (Phase 3A) sits beside People for owner and office (Chris, 14 Dec 2026; locked mockup Panels).
  if (role === "owner" || role === "office") items.push({ label: "Cost library", to: "/office/library", icon: "library" });
  items.push({ label: "Account", to: `${home}/account`, icon: "account" });
  if (role === "owner") items.push({ label: "Settings", to: "/office/settings", icon: "settings" });
  return items;
}
