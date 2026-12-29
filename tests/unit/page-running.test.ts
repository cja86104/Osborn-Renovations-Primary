import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { NewLeadForm } from "~/components/leads/NewLeadForm";
import { Button } from "~/components/ui/button";
import { Dialog, DialogTrigger } from "~/components/ui/dialog";
import { DropdownMenu, DropdownMenuTrigger } from "~/components/ui/dropdown-menu";
import { PasswordInput } from "~/components/ui/password-input";
import { Sheet, SheetTrigger } from "~/components/ui/sheet";
import { TapButton } from "~/components/ui/tap-button";

// What the server sends, before any of the page's code has run: a tap on these would do nothing (28 Dec 2026: New job).
const OFF = /<button[^>]* disabled=""/;

describe("the page as the server sends it", () => {
  it.each([
    ["a button that only acts through the page's code", h(Button, null, "New job")],
    ["one with a type of its own", h(Button, { type: "button" }, "New job")],
    ["one already waiting for a save", h(Button, { disabled: true }, "New job")],
    ["a plain button", h(TapButton, null, "Show")],
    ["a button that opens a pop-up", h(Dialog, null, h(DialogTrigger, { asChild: true }, h(Button, null, "Void")))],
    ["a button that opens a sheet", h(Sheet, null, h(SheetTrigger, null, "More"))],
    ["a button that opens a menu", h(DropdownMenu, null, h(DropdownMenuTrigger, null, "JO"))],
    ["show password", h(PasswordInput, { id: "password" })],
  ])("keeps %s off", (_, element) => {
    expect(renderToStaticMarkup(element)).toMatch(OFF);
  });

  it("leaves on what the browser can do by itself: posting a form and following a link", () => {
    expect(renderToStaticMarkup(h(Button, { type: "submit" }, "Save"))).not.toContain("disabled=");
    expect(renderToStaticMarkup(h(Button, { asChild: true }, h("a", { href: "/office" }, "Home")))).not.toContain("disabled=");
  });

  it("lets New lead keep how they heard: one choice is on and all can be made", () => {
    const element = h(NewLeadForm, { owners: [{ id: "o1", name: "John" }], me: "o1", defaultDue: "2026-12-30T09:00", error: null, busy: false });
    const html = renderToStaticMarkup(h(RouterProvider, { router: createMemoryRouter([{ path: "/", element }]) }));
    const sources = [...html.matchAll(/<input[^>]* name="source"[^>]*>/g)].map((m) => m[0]);
    expect(sources.filter((s) => s.includes('checked=""')).map((s) => /value="(\w+)"/.exec(s)?.[1])).toEqual(["referral"]);
    expect(sources.join("")).not.toContain("disabled=");
    // Its answers come from a lookup the page makes, so nothing can be typed until it runs.
    expect(html).toMatch(/<input[^>]* id="referrer"[^>]* disabled=""|<input[^>]* disabled=""[^>]* id="referrer"/);
  });
});
