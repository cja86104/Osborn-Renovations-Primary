import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useRouteLoaderData,
} from "react-router";

import type { Route } from "./+types/root";
import { Toaster } from "./components/ui/toast";
import { brandCssVariables } from "./lib/theme/brand";
import "./styles/app.css";

export type RootBrand = { primary: string; secondary: string };

export type RootLoaderData = { brand: RootBrand | null };

/** Company brand colors are wired in Phase 1 Task 10 (company settings); until then no brand is emitted. */
export function loader(): RootLoaderData {
  return { brand: null };
}

export function Layout({ children }: { children: React.ReactNode }) {
  const data = useRouteLoaderData<RootLoaderData>("root");
  const brandCss = data?.brand ? brandCssVariables(data.brand) : null;
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <Meta />
        <Links />
        {brandCss !== null && <style>{brandCss}</style>}
      </head>
      <body>
        {children}
        <Toaster />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "Something went wrong";
  let details = "Please try again. If it keeps happening, contact the office.";

  if (isRouteErrorResponse(error)) {
    if (error.status === 404) {
      title = "Page not found";
      details = "The page you were looking for doesn't exist.";
    } else if (error.status === 403) {
      title = "Not available";
      details = "You don't have access to this page.";
    }
  }

  const stack = import.meta.env.DEV && error instanceof Error ? error.stack : undefined;

  return (
    <main className="mx-auto max-w-2xl px-4 py-16">
      <h1>{title}</h1>
      <p>{details}</p>
      {stack !== undefined && (
        <pre className="mt-6 overflow-x-auto text-sm">
          <code>{stack}</code>
        </pre>
      )}
    </main>
  );
}
