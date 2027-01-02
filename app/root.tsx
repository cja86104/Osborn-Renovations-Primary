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
import { NavigationProgress } from "./components/NavigationProgress";
import { Button } from "./components/ui/button";
import { Toaster } from "./components/ui/toast";
import { companyDisplayName, getCompanyPublic } from "./lib/company.server";
import { iconHref, iconVersion, shortNameFor } from "./lib/pwa/manifest";
import { isReadTimeout } from "./lib/supabase/read-timeout";
import { createSupabaseAnonClient } from "./lib/supabase/server.server";
import { brandCssVariables } from "./lib/theme/brand";
import { shouldRevalidateBrand } from "./lib/theme/brand-revalidate";
import { pageSurfaceFor } from "./lib/theme/page-surface";
import "./styles/app.css";

export type RootBrand = { primary: string; secondary: string };

/** What the installed app (home-screen icon and name) needs; iconVersion is null until an App icon is uploaded. */
export type RootApp = { shortName: string; iconVersion: string | null };

export type RootLoaderData = { brand: RootBrand | null; app: RootApp | null };

/** The installation's brand colors and app name from the public company projection; null before the company is set up. */
export async function loader(): Promise<RootLoaderData> {
  const company = await getCompanyPublic(createSupabaseAnonClient());
  if (company === null) return { brand: null, app: null };
  return {
    brand: { primary: company.brand_primary, secondary: company.brand_secondary },
    app: {
      shortName: shortNameFor(companyDisplayName(company)),
      iconVersion: company.icon_path === null ? null : iconVersion(company.icon_path),
    },
  };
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
        {data?.brand && <meta name="theme-color" content={data.brand.primary} />}
        {data?.app && (
          <>
            <link rel="manifest" href="/manifest.webmanifest" />
            <meta name="apple-mobile-web-app-title" content={data.app.shortName} />
            {data.app.iconVersion !== null && <link rel="apple-touch-icon" href={iconHref(180, data.app.iconVersion)} />}
          </>
        )}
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
  return (
    <>
      <NavigationProgress />
      <Outlet />
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "Something went wrong";
  let details = "Please try again. If it keeps happening, contact the office.";
  const { pathname, search } = useLocation();
  const unanswered = isReadTimeout(error);

  if (unanswered) {
    title = "This is taking too long";
    details = "No answer came back in time, so we stopped waiting. If you were saving something, check whether it saved before you do it again.";
  } else if (isRouteErrorResponse(error)) {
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
  const dark = pageSurfaceFor(pathname) === "dark";

  return (
    <main data-theme={dark ? "command" : undefined} className="min-h-dvh px-4 py-16">
      <div className="mx-auto max-w-2xl">
        <h1>{title}</h1>
        <p>{details}</p>
        {/* A plain link, so it asks for the whole page afresh and works before the page's code runs. */}
        {unanswered && (
          <Button asChild variant={dark ? "accent" : "primary"} className="mt-6">
            <a href={`${pathname}${search}`}>Try again</a>
          </Button>
        )}
        {stack !== undefined && (
          <pre className="mt-6 overflow-x-auto text-sm">
            <code>{stack}</code>
          </pre>
        )}
      </div>
    </main>
  );
}
