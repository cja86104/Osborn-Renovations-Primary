import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { ContractTemplateEditor } from "~/components/settings/ContractTemplateEditor";

const SECTIONS = [
  { key: "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e", title: "Scope", text: "Scope text.", initial: false },
  { key: "1f1e2d3c-4b5a-4968-8778-695a4b3c2d1e", title: "Changes", text: "Changes text.", initial: true },
];
const render = () => {
  const element = createElement(ContractTemplateEditor, { sections: SECTIONS, nextNumber: 2, busy: false, error: null, ok: null });
  return renderToStaticMarkup(createElement(RouterProvider, { router: createMemoryRouter([{ path: "/", element }]) }));
};
const ids = (html: string) => [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);

// The browser run on iPhone WebKit (17 Dec) found two rows sharing one id after Add section: row numbers came from a
// counter shared by every render, so the server's numbers and a later row's could collide.
describe("the contract template editor", () => {
  it("names its rows the same way on every render, as the server and the browser must agree", () => {
    expect(ids(render())).toEqual(ids(render()));
  });

  // The second browser run (17 Dec) lost a title typed on iPhone WebKit before React took over the page: the first
  // re-render reset the box to the editor's empty state. Until it runs in the browser, nothing can be typed or tapped.
  it("keeps every field and button disabled until the page runs in the browser", () => {
    const html = render();
    expect(html).toMatch(/<fieldset[^>]* disabled=""/);
    expect(html).toContain("Section 1 title");
  });

  it("gives every field its own id", () => {
    const list = ids(render());
    expect(new Set(list).size).toBe(list.length);
    expect(list).toHaveLength(4);
  });
});
