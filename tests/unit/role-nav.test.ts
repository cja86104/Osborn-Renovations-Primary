import { describe, expect, it } from "vitest";
import { homePathFor } from "~/lib/auth/areas";
import { menuItemsFor, navItemsFor } from "~/lib/auth/nav";
import { APP_ROLES } from "~/lib/auth/roles";
import routeConfig from "~/routes";

const labels = (items: { label: string }[]) => items.map((i) => i.label);
const paths = (items: { to: string }[]) => items.map((i) => i.to);
type RouteEntry = { path?: string; children?: RouteEntry[] };

/** Every page path the app declares, built from the route config itself (not by searching its text). */
function declaredPaths(entries: RouteEntry[], parent = ""): Set<string> {
  const found = new Set<string>();
  for (const entry of entries) {
    const path = entry.path === undefined ? parent : `${parent}/${entry.path}`.replace(/\/+/g, "/");
    found.add(path === "" ? "/" : path);
    for (const child of declaredPaths(entry.children ?? [], path)) found.add(child);
  }
  return found;
}
const routePaths = declaredPaths(routeConfig);
const declared = (path: string) => routePaths.has(path);

describe("navItemsFor (rail and phone bar: one tile per delivered phase screen)", () => {
  it("owner and office: Job map, Messages, Money, Leads, New projects, Trade partners (9 Dec 2026 rail order; Messages second, 1 Jan 2027)", () => {
    for (const role of ["owner", "office"] as const) {
      const items = navItemsFor(role);
      expect(labels(items)).toEqual(["Job map", "Messages", "Money", "Leads", "New projects", "Trade partners"]);
      expect(paths(items)).toEqual(["/office", "/office/messages", "/office/money", "/office/leads", "/office/projects", "/office/trade-partners"]);
      expect(items.map((i) => i.icon)).toEqual(["job-map", "messages", "money", "leads", "projects", "trade-partners"]);
    }
  });
  it("owner and office: Leads says New while a lead notification is unread", () => {
    expect(navItemsFor("office", { hasUnread: true, hasUnreadLeads: true }).find((i) => i.label === "Leads")?.badge).toBe("new");
    expect(navItemsFor("office", { hasUnread: true, hasUnreadLeads: false }).find((i) => i.label === "Leads")?.badge).toBeUndefined();
  });
  it("homeowner: Home, Messages, Notifications in the portal (Messages 1 Jan 2027)", () => {
    expect(labels(navItemsFor("homeowner"))).toEqual(["Home", "Messages", "Notifications"]);
    expect(paths(navItemsFor("homeowner"))).toEqual(["/portal", "/portal/messages", "/portal/notifications"]);
  });
  it("sub: Home, Messages, Notifications in the trade partner portal", () => {
    expect(labels(navItemsFor("sub"))).toEqual(["Home", "Messages", "Notifications"]);
    expect(paths(navItemsFor("sub"))).toEqual(["/sub", "/sub/messages", "/sub/notifications"]);
  });
  it("crew lead and crew: Today, Messages, Notifications in the field", () => {
    for (const role of ["crew_lead", "crew"] as const) {
      expect(labels(navItemsFor(role))).toEqual(["Today", "Messages", "Notifications"]);
      expect(paths(navItemsFor(role))).toEqual(["/field", "/field/messages", "/field/notifications"]);
    }
  });
  it("the bar's Notifications tile says New when something is unread (crew, trade partners, homeowners)", () => {
    for (const role of ["homeowner", "sub", "crew_lead", "crew"] as const) {
      expect(navItemsFor(role, { hasUnread: true }).find((i) => i.label === "Notifications")?.badge).toBe("new");
      expect(navItemsFor(role, { hasUnread: false }).some((i) => i.badge !== undefined)).toBe(false);
    }
  });
  it("Messages says New for a message, and only then (Phase 6A)", () => {
    for (const role of APP_ROLES) {
      const badges = (flags: { hasUnread: boolean; hasUnreadMessages?: boolean }) => navItemsFor(role, flags).filter((i) => i.badge === "new").map((i) => i.label);
      expect(badges({ hasUnread: false, hasUnreadMessages: true })).toEqual(["Messages"]);
      // The office keeps Notifications on its home and in the menu.
      expect(badges({ hasUnread: true, hasUnreadMessages: false })).toEqual(role === "owner" || role === "office" ? [] : ["Notifications"]);
    }
  });
  it("owner and office keep Notifications on the home and in the menu, not the rail", () => {
    for (const role of ["owner", "office"] as const) {
      expect(labels(navItemsFor(role, { hasUnread: true }))).not.toContain("Notifications");
    }
  });
  it("the first item is always the role's home", () => {
    for (const role of APP_ROLES) expect(navItemsFor(role)[0]?.to).toBe(homePathFor(role));
  });
});

describe("menuItemsFor (account menu)", () => {
  it("owner: Notifications, People, Cost library, Account, Settings", () => {
    expect(labels(menuItemsFor("owner", { hasUnread: false }))).toEqual(["Notifications", "People", "Cost library", "Account", "Settings"]);
    expect(paths(menuItemsFor("owner", { hasUnread: false }))).toEqual([
      "/office/notifications",
      "/office/people",
      "/office/library",
      "/office/account",
      "/office/settings",
    ]);
    expect(menuItemsFor("owner", { hasUnread: false }).find((i) => i.label === "Cost library")?.icon).toBe("library");
  });
  it("office: Notifications, People, Cost library, Account (no Settings)", () => {
    expect(labels(menuItemsFor("office", { hasUnread: false }))).toEqual(["Notifications", "People", "Cost library", "Account"]);
    expect(menuItemsFor("office", { hasUnread: false }).find((i) => i.label === "People")?.to).toBe("/office/people");
  });
  it("field, trade partners and homeowners: Notifications and Account in their own area, no People or Settings", () => {
    for (const role of ["crew_lead", "crew", "sub", "homeowner"] as const) {
      const items = menuItemsFor(role, { hasUnread: false });
      expect(labels(items)).toEqual(["Notifications", "Account"]);
      expect(paths(items)).toEqual([`${homePathFor(role)}/notifications`, `${homePathFor(role)}/account`]);
    }
  });
  it("marks Notifications as new when there are unread notifications, nothing else", () => {
    const items = menuItemsFor("crew", { hasUnread: true });
    expect(items.find((i) => i.label === "Notifications")?.badge).toBe("new");
    expect(items.filter((i) => i.badge !== undefined)).toHaveLength(1);
    expect(menuItemsFor("crew", { hasUnread: false }).some((i) => i.badge !== undefined)).toBe(false);
  });
});

describe("every link has a screen", () => {
  it("each nav and menu path is a route in app/routes.ts", () => {
    for (const role of APP_ROLES) {
      for (const item of [...navItemsFor(role, { hasUnread: true }), ...menuItemsFor(role, { hasUnread: true })]) {
        expect(declared(item.to), `${role}: ${item.to}`).toBe(true);
      }
    }
  });
});

describe("area pages", () => {
  it("every area has its own notifications and account pages", () => {
    for (const area of ["/office", "/portal", "/sub", "/field"]) {
      expect(declared(area), area).toBe(true);
      expect(declared(`${area}/notifications`), area).toBe(true);
      expect(declared(`${area}/account`), area).toBe(true);
    }
  });
});
