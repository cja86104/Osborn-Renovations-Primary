import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LineIcon } from "~/components/shell/LineIcons";
import type { NavIconKey } from "~/lib/auth/nav";

const KEYS: NavIconKey[] = ["home", "job-map", "today", "people", "settings", "notifications", "account", "more"];

describe("LineIcon", () => {
  it.each(KEYS)("draws %s as a flat 24px line icon in the current text color", (icon) => {
    const svg = renderToStaticMarkup(createElement(LineIcon, { icon }));
    expect(svg).toContain('viewBox="0 0 24 24"');
    expect(svg).toContain('stroke="currentColor"');
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).not.toContain("plinth");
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
