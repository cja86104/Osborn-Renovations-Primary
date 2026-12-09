import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  type ShouldRevalidateFunctionArgs,
  useLocation,
  useRouteLoaderData,
} from "react-router";

import type { Route } from "./+types/root";
import { Toaster } from "./components/ui/toast";
import { getCompanyPublic } from "./lib/company.server";
import { createSupabaseAnonClient } from "./lib/supabase/server.server";
import { brandCssVariables } from "./lib/theme/brand";
import { shouldRevalidateBrand } from "./lib/theme/brand-revalidate";
import { pageSurfaceFor } from "./lib/theme/page-surface";
import "./styles/app.css";

export type RootBrand = { primary: string; secondary: string };

export type RootLoaderData = { brand: RootBrand | null };

/** The installation's brand colors from the public company projection; null before the company is set up. */
export async function loader(): Promise<RootLoaderData> {
  const company = await getCompanyPublic(createSupabaseAnonClient());
  return { brand: company === null ? null : { primary: company.brand_primary, secondary: company.brand_secondary } };
}

export function shouldRevalidate({ formMethod, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs): boolean {
  return shouldRevalidateBrand({ formMethod, defaultShouldRevalidate });
}

export function Layout({ children }: { children: React.ReactNode }) {
  const data = useRouteLoaderData<RootLoaderData>("root");
  const brandCss = data?.brand ? brandCssVariables(data.brand) : null;
  const surface = pageSurfaceFor(useLocation().pathname);
  return (
    <html lang="en" data-page-surface={surface}>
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
  // On a dark area's address the page behind is dark (pageSurfaceFor), so the message takes the dark theme's text.
  const dark = pageSurfaceFor(useLocation().pathname) === "dark";

  return (
    <main data-theme={dark ? "command" : undefined} className="min-h-dvh px-4 py-16">
      <div className="mx-auto max-w-2xl">
        <h1>{title}</h1>
        <p>{details}</p>
        {stack !== undefined && (
          <pre className="mt-6 overflow-x-auto text-sm">
            <code>{stack}</code>
          </pre>
        )}
      </div>
    </main>
  );
}
