import type { AppRole } from "./roles";

export type NavItem = { label: string; to: string; badge?: "new" };

const HOME: NavItem = { label: "Home", to: "/office" };
const JOBS: NavItem = { label: "Jobs", to: "/office/jobs" };
const PEOPLE: NavItem = { label: "People", to: "/office/people" };
const SETTINGS: NavItem = { label: "Settings", to: "/office/settings" };

/** Phase 1 navigation per role. Later phases add their items here; nothing appears before its screen exists. */
export function navItemsFor(role: AppRole, flags: { hasUnread: boolean }): NavItem[] {
  const notifications: NavItem = flags.hasUnread
    ? { label: "Notifications", to: "/office/notifications", badge: "new" }
    : { label: "Notifications", to: "/office/notifications" };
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
