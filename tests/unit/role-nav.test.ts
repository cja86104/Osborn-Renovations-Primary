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
  it("owner and office: Job map, the Command Center home", () => {
    for (const role of ["owner", "office"] as const) {
      const items = navItemsFor(role);
      expect(labels(items)).toEqual(["Job map"]);
      expect(paths(items)).toEqual(["/office"]);
      expect(items[0]?.icon).toBe("job-map");
    }
  });
  it("homeowner: Home in the portal", () => {
    expect(labels(navItemsFor("homeowner"))).toEqual(["Home"]);
    expect(paths(navItemsFor("homeowner"))).toEqual(["/portal"]);
  });
  it("sub: Home in the trade partner portal", () => {
    expect(labels(navItemsFor("sub"))).toEqual(["Home"]);
    expect(paths(navItemsFor("sub"))).toEqual(["/sub"]);
  });
  it("crew lead and crew: Today in the field", () => {
    for (const role of ["crew_lead", "crew"] as const) {
      expect(labels(navItemsFor(role))).toEqual(["Today"]);
      expect(paths(navItemsFor(role))).toEqual(["/field"]);
    }
  });
  it("the first item is always the role's home", () => {
    for (const role of APP_ROLES) expect(navItemsFor(role)[0]?.to).toBe(homePathFor(role));
  });
});

describe("menuItemsFor (account menu)", () => {
  it("owner: Notifications, Account, Settings", () => {
    expect(labels(menuItemsFor("owner", { hasUnread: false }))).toEqual(["Notifications", "Account", "Settings"]);
    expect(paths(menuItemsFor("owner", { hasUnread: false }))).toEqual([
      "/office/notifications",
      "/office/account",
      "/office/settings",
    ]);
  });
  it("everyone else: Notifications and Account in their own area, no Settings", () => {
    for (const role of ["office", "crew_lead", "crew", "sub", "homeowner"] as const) {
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
      for (const item of [...navItemsFor(role), ...menuItemsFor(role, { hasUnread: true })]) {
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
