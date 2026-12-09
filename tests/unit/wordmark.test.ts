import { describe, expect, it } from "vitest";
import { brandFrom } from "~/lib/brand.server";
import { type Brand, wordmarkSource } from "~/lib/theme/wordmark";

const brand = (art: Partial<Pick<Brand, "logoLight" | "logoDark">>): Brand => ({
  name: "Osborn Renovations",
  timeZone: "America/New_York",
  phone: null,
  email: null,
  logoLight: null,
  logoDark: null,
  icon: null,
  signInImage: null,
  ...art,
});

describe("wordmarkSource", () => {
  it("dark surfaces use the logo made for dark backgrounds", () => {
    expect(wordmarkSource(brand({ logoDark: "https://x/dark.webp", logoLight: "https://x/light.webp" }), "dark")).toEqual({
      kind: "image",
      src: "https://x/dark.webp",
    });
  });
  it("dark surfaces never borrow the light logo: the name is set instead", () => {
    expect(wordmarkSource(brand({ logoLight: "https://x/light.webp" }), "dark")).toEqual({
      kind: "text",
      name: "Osborn Renovations",
    });
  });
  it("light surfaces use the light logo", () => {
    expect(wordmarkSource(brand({ logoLight: "https://x/light.webp" }), "light")).toEqual({
      kind: "image",
      src: "https://x/light.webp",
    });
  });
  it("light surfaces never borrow the dark logo", () => {
    expect(wordmarkSource(brand({ logoDark: "https://x/dark.webp" }), "light")).toEqual({
      kind: "text",
      name: "Osborn Renovations",
    });
  });
  it("no art at all: the company name", () => {
    expect(wordmarkSource(brand({}), "dark")).toEqual({ kind: "text", name: "Osborn Renovations" });
  });
});

describe("brandFrom", () => {
  const company = {
    legal_name: "Osborn Renovations LLC",
    dba: "Osborn Renovations",
    timezone: "America/New_York",
    phone: "717-555-0100",
    email: null,
    logo_path: "a/logo.webp",
    logo_dark_path: null,
    icon_path: "c/icon.webp",
    sign_in_image_path: null,
  };
  it("turns public paths into URLs and keeps missing art missing", () => {
    expect(brandFrom(company, (path) => `https://cdn.test/${path}`)).toEqual({
      name: "Osborn Renovations",
      timeZone: "America/New_York",
      phone: "717-555-0100",
      email: null,
      logoLight: "https://cdn.test/a/logo.webp",
      logoDark: null,
      icon: "https://cdn.test/c/icon.webp",
      signInImage: null,
    });
  });
  it("treats blank contact details as missing", () => {
    expect(brandFrom({ ...company, phone: "  ", email: "" }, (p) => p).phone).toBeNull();
    expect(brandFrom({ ...company, phone: "  ", email: "" }, (p) => p).email).toBeNull();
  });
});
