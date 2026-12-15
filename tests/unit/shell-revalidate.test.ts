import { describe, expect, it } from "vitest";
import { revalidateAroundNotifications } from "~/lib/shell-revalidate";

const at = (path: string) => new URL(path, "https://app.example.test");

describe("revalidateAroundNotifications", () => {
  it("refreshes the shell when leaving the notifications page, so the bar's New tag clears", () => {
    expect(revalidateAroundNotifications({ currentUrl: at("/field/notifications"), nextUrl: at("/field"), defaultShouldRevalidate: false })).toBe(true);
  });
  it("refreshes the shell when opening the notifications page", () => {
    expect(revalidateAroundNotifications({ currentUrl: at("/sub"), nextUrl: at("/sub/notifications"), defaultShouldRevalidate: false })).toBe(true);
  });
  it("otherwise keeps the router's own choice", () => {
    expect(revalidateAroundNotifications({ currentUrl: at("/portal"), nextUrl: at("/portal/account"), defaultShouldRevalidate: false })).toBe(false);
    expect(revalidateAroundNotifications({ currentUrl: at("/portal"), nextUrl: at("/portal/account"), defaultShouldRevalidate: true })).toBe(true);
  });
  it("doesn't reload the shell after an action that only reads (the estimate builder's Add from library)", () => {
    const formData = new FormData();
    formData.set("intent", "add-lines");
    const url = at("/office/leads/x/estimate");
    expect(revalidateAroundNotifications({ currentUrl: url, nextUrl: url, defaultShouldRevalidate: true, formData })).toBe(false);
  });
});
