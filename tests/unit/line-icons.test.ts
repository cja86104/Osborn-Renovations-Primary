import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RailIcon } from "~/components/command/RailIcons";
import { LineIcon } from "~/components/shell/LineIcons";
import type { NavIconKey } from "~/lib/auth/nav";

const KEYS: NavIconKey[] = ["home", "job-map", "today", "people", "settings", "notifications", "account", "more", "projects", "trade-partners", "money", "messages"];

describe("LineIcon", () => {
  it.each(KEYS)("draws %s as a flat 24px line icon in the current text color", (icon) => {
    const svg = renderToStaticMarkup(createElement(LineIcon, { icon }));
    expect(svg).toContain('viewBox="0 0 24 24"');
    expect(svg).toContain('stroke="currentColor"');
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).not.toContain("plinth");
    // A glyph is drawn, not an empty frame.
    expect(svg).toMatch(/<(path|circle|rect)\b/);
  });

  it.each(["eye", "eye-off"] as const)("draws the password %s icon in lines only", (icon) => {
    const svg = renderToStaticMarkup(createElement(LineIcon, { icon }));
    expect(svg).toContain('viewBox="0 0 24 24"');
    expect(svg).toMatch(/<(path|circle)\b/);
    expect(svg).not.toMatch(/fill="(?!none)/);
  });

  it("draws the trade's hard hat", () => {
    const svg = renderToStaticMarkup(createElement(LineIcon, { icon: "hardhat" }));
    expect(svg).toContain('viewBox="0 0 24 24"');
  });
});

describe("LineIcon fills", () => {
  it.each(KEYS)("%s draws lines only, so it reads on any bar color", (icon) => {
    const svg = renderToStaticMarkup(createElement(LineIcon, { icon }));
    expect(svg).not.toMatch(/fill="(?!none)/);
  });
});

describe("RailIcon", () => {
  it.each(["projects", "trade-partners", "money", "messages"] as const)("draws the %s tile on the plinth", (icon) => {
    const svg = renderToStaticMarkup(createElement(RailIcon, { icon }));
    expect(svg).toContain('viewBox="0 0 60 52"');
    // The plinth is two paths; the glyph stands on it.
    expect((svg.match(/<(path|circle|rect)\b/g) ?? []).length).toBeGreaterThan(2);
  });
});
