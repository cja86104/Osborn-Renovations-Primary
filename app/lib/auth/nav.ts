import { homePathFor } from "./areas";
import type { AppRole } from "./roles";

/** Which rail/tab icon a nav item shows. */
export type NavIconKey = "home" | "job-map" | "today" | "people" | "settings" | "notifications" | "account" | "more";

export type NavItem = { label: string; to: string; icon: NavIconKey; badge?: "new" };

/**
 * The rail (desktop) and bottom bar (phone) per role, matching the locked mockups. Each later phase adds its
 * tile here when its screen exists (Schedule 7, Money 5, Crew 7, Leads 2, Plans 7, Suppliers 10, Archive 12 for
 * the Command Center; Calendar 7, Photos 8, Files 6, Messages 6 for homeowners; and so on). Nothing appears
 * before its screen does.
 */
export function navItemsFor(role: AppRole): NavItem[] {
  switch (role) {
    case "owner":
    case "office":
      return [{ label: "Job map", to: "/office", icon: "job-map" }];
    case "homeowner":
      return [{ label: "Home", to: "/portal", icon: "home" }];
    case "sub":
      return [{ label: "Home", to: "/sub", icon: "home" }];
    case "crew_lead":
    case "crew":
      return [{ label: "Today", to: "/field", icon: "today" }];
  }
}

/** The account menu: notifications and account in the role's own area, plus company settings for the owner. */
export function menuItemsFor(role: AppRole, flags: { hasUnread: boolean }): NavItem[] {
  const home = homePathFor(role);
  const notifications: NavItem = { label: "Notifications", to: `${home}/notifications`, icon: "notifications" };
  const items: NavItem[] = [
    flags.hasUnread ? { ...notifications, badge: "new" } : notifications,
    { label: "Account", to: `${home}/account`, icon: "account" },
  ];
  if (role === "owner") items.push({ label: "Settings", to: "/office/settings", icon: "settings" });
  return items;
}
