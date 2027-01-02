// What someone sees when a page can't be shown because Supabase never answered (Chris, 1 Jan 2027).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, it } from "vitest";
import { ErrorBoundary } from "~/root";

const screen = (error: unknown) => {
  const router = createMemoryRouter([{ path: "*", element: createElement(ErrorBoundary, { error, params: {} } as Parameters<typeof ErrorBoundary>[0]) }], { initialEntries: ["/office/money?show=paid"] });
  return renderToStaticMarkup(createElement(RouterProvider, { router }));
};

it("says no answer came, warns about a save, and offers the same address again", () => {
  const html = screen({ message: "AbortError: Supabase didn't answer in time", details: "", hint: "", code: "" });
  expect(html).toContain("This is taking too long");
  expect(html).toContain("check whether it saved");
  expect(html).toContain('href="/office/money?show=paid"');
  expect(html).not.toContain("Supabase");
});
it("leaves every other error as it was", () => {
  for (const error of [{ message: "permission denied", code: "42501" }, new Error("x"), null, "text"]) {
    expect(screen(error)).toContain("Something went wrong");
    expect(screen(error)).not.toContain("Try again</a>");
  }
});
