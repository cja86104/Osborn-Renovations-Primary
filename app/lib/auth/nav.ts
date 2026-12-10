import { homePathFor } from "./areas";
import type { AppRole } from "./roles";

/** Which rail/tab icon a nav item shows. */
export type NavIconKey = "home" | "job-map" | "today" | "people" | "settings" | "notifications" | "account" | "more" | "projects" | "trade-partners";

export type NavItem = { label: string; to: string; icon: NavIconKey; badge?: "new" };

/**
 * The rail (desktop) and bottom bar (phone) per role, matching the locked mockups. Each later phase adds its
 * tile here when its screen exists. Command Center order (9 Dec 2026): Job map 1, Schedule 7, Money 5, Crew 7,
 * Leads 2, New projects 1 (Plans inside it from Phase 7), Suppliers 10, Trade partners 1; Archive is off the rail.
 * Homeowners: Calendar 7, Photos 8, Files 6, Messages 6; and so on. Nothing appears before its screen does.
 */
export function navItemsFor(role: AppRole): NavItem[] {
  switch (role) {
    case "owner":
    case "office":
      return [
        { label: "Job map", to: "/office", icon: "job-map" },
        { label: "New projects", to: "/office/projects", icon: "projects" },
        { label: "Trade partners", to: "/office/trade-partners", icon: "trade-partners" },
      ];
    case "homeowner":
      return [{ label: "Home", to: "/portal", icon: "home" }];
    case "sub":
      return [{ label: "Home", to: "/sub", icon: "home" }];
    case "crew_lead":
    case "crew":
      return [{ label: "Today", to: "/field", icon: "today" }];
  }
}

/** The account menu: notifications and account in the role's own area, People for owner and office, Settings for the owner. */
export function menuItemsFor(role: AppRole, flags: { hasUnread: boolean }): NavItem[] {
  const home = homePathFor(role);
  const notifications: NavItem = { label: "Notifications", to: `${home}/notifications`, icon: "notifications" };
  const items: NavItem[] = [flags.hasUnread ? { ...notifications, badge: "new" } : notifications];
  // People (staff, homeowners, invitations) sits in the menu for owner and office (spec 2026-12-09 §5.4).
  if (role === "owner" || role === "office") items.push({ label: "People", to: "/office/people", icon: "people" });
  items.push({ label: "Account", to: `${home}/account`, icon: "account" });
  if (role === "owner") items.push({ label: "Settings", to: "/office/settings", icon: "settings" });
  return items;
}
