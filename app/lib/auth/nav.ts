import type { AppRole } from "./roles";

/** Which rail/tab icon a nav item shows. */
export type NavIconKey = "home" | "jobs" | "people" | "settings" | "notifications";

export type NavItem = { label: string; to: string; icon: NavIconKey; badge?: "new" };

const HOME: NavItem = { label: "Home", to: "/office", icon: "home" };
const JOBS: NavItem = { label: "Jobs", to: "/office/jobs", icon: "jobs" };
const PEOPLE: NavItem = { label: "People", to: "/office/people", icon: "people" };
const SETTINGS: NavItem = { label: "Settings", to: "/office/settings", icon: "settings" };

/** Phase 1 navigation per role. Later phases add their items here; nothing appears before its screen exists. */
export function navItemsFor(role: AppRole, flags: { hasUnread: boolean }): NavItem[] {
  const notifications: NavItem = flags.hasUnread
    ? { label: "Notifications", to: "/office/notifications", icon: "notifications", badge: "new" }
    : { label: "Notifications", to: "/office/notifications", icon: "notifications" };
  switch (role) {
    case "owner":
      return [HOME, JOBS, PEOPLE, SETTINGS, notifications];
    case "office":
      return [HOME, JOBS, PEOPLE, notifications];
    case "crew_lead":
    case "crew":
    case "sub":
    case "homeowner":
      return [HOME, notifications];
  }
}
