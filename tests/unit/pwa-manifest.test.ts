import { describe, expect, it } from "vitest";
import { buildManifest, iconHref, iconVersion, parseIconFile, shortNameFor } from "~/lib/pwa/manifest";

describe("shortNameFor", () => {
  it("keeps a name that fits the 12-character home-screen label", () => {
    expect(shortNameFor("Acme Co")).toBe("Acme Co");
    expect(shortNameFor("  Acme  ")).toBe("Acme");
  });

  it("uses the first word of a longer name", () => {
    expect(shortNameFor("Osborn Renovations")).toBe("Osborn");
    expect(shortNameFor("Acme Builders")).toBe("Acme");
  });
});

describe("iconVersion", () => {
  it("is a short, stable, URL-safe tag that changes with the icon path", () => {
    const a = iconVersion("company/icon/1.webp");
    expect(a).toMatch(/^[0-9a-z]+$/);
    expect(iconVersion("company/icon/1.webp")).toBe(a);
    expect(iconVersion("company/icon/2.webp")).not.toBe(a);
  });
});

describe("iconHref", () => {
  it("points at the icon route with the version", () => {
    expect(iconHref(180, "abc")).toBe("/icons/180.png?v=abc");
  });
});

describe("parseIconFile", () => {
  it("accepts only the served sizes as PNG files", () => {
    expect(parseIconFile("180.png")).toBe(180);
    expect(parseIconFile("192.png")).toBe(192);
    expect(parseIconFile("512.png")).toBe(512);
    expect(parseIconFile("200.png")).toBeNull();
    expect(parseIconFile("192.png.png")).toBeNull();
    expect(parseIconFile("192")).toBeNull();
    expect(parseIconFile("")).toBeNull();
  });
});

describe("buildManifest", () => {
  it("names the app after the company, opens at / and has no icons until one is uploaded", () => {
    expect(buildManifest({ name: "Osborn Renovations", primary: "#0F2340", iconVersion: null })).toEqual({
      name: "Osborn Renovations",
      short_name: "Osborn",
      start_url: "/",
      scope: "/",
      display: "standalone",
      background_color: "#0F2340",
      theme_color: "#0F2340",
    });
  });

  it("lists the 192 and 512 PNG icons when an App icon is set", () => {
    expect(buildManifest({ name: "Acme Co", primary: "#112233", iconVersion: "v1" }).icons).toEqual([
      { src: "/icons/192.png?v=v1", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/512.png?v=v1", sizes: "512x512", type: "image/png", purpose: "any" },
    ]);
  });
});
