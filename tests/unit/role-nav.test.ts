import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { navItemsFor } from "~/lib/auth/nav";
import { APP_ROLES } from "~/lib/auth/roles";

const labels = (items: { label: string }[]) => items.map((i) => i.label);

describe("navItemsFor", () => {
  it("owner: home, settings, notifications (Jobs and People arrive with their screens)", () => {
    expect(labels(navItemsFor("owner", { hasUnread: false }))).toEqual(["Home", "Settings", "Notifications"]);
  });
  it("office: home, notifications (no settings)", () => {
    expect(labels(navItemsFor("office", { hasUnread: false }))).toEqual(["Home", "Notifications"]);
  });
  it("field, sub and homeowner users: home and notifications only", () => {
    for (const role of ["crew_lead", "crew", "sub", "homeowner"] as const) {
      expect(labels(navItemsFor(role, { hasUnread: false }))).toEqual(["Home", "Notifications"]);
    }
  });
  it("links point at the office routes", () => {
    expect(navItemsFor("owner", { hasUnread: false }).map((i) => i.to)).toEqual([
      "/office",
      "/office/settings",
      "/office/notifications",
    ]);
  });
  it("every link has a screen: each item's path is a route in app/routes.ts", () => {
    const routes = readFileSync(fileURLToPath(new URL("../../app/routes.ts", import.meta.url)), "utf8");
    for (const role of APP_ROLES) {
      for (const item of navItemsFor(role, { hasUnread: false })) {
        const segment = item.to.replace(/^\/office\/?/, "");
        const declared = segment === "" ? routes.includes('route("office"') : routes.includes(`route("${segment}"`);
        expect(declared, `${role}: ${item.to}`).toBe(true);
      }
    }
  });
  it("marks Notifications as new when there are unread notifications", () => {
    const items = navItemsFor("crew", { hasUnread: true });
    expect(items.find((i) => i.label === "Notifications")?.badge).toBe("new");
    expect(items.find((i) => i.label === "Home")?.badge).toBeUndefined();
  });
  it("has no badge when everything is read", () => {
    expect(navItemsFor("crew", { hasUnread: false }).some((i) => i.badge !== undefined)).toBe(false);
  });
  it("gives every item an icon for every role", () => {
    for (const role of APP_ROLES) {
      for (const item of navItemsFor(role, { hasUnread: true })) {
        expect(item.icon).toBeDefined();
      }
    }
  });
  it("owner icons follow the nav order", () => {
    expect(navItemsFor("owner", { hasUnread: false }).map((i) => i.icon)).toEqual(["home", "settings", "notifications"]);
  });
});
