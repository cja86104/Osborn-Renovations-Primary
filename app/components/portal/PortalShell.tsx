import type { ReactNode } from "react";
import { Wordmark } from "~/components/brand/Wordmark";
import { IconRail } from "~/components/command/IconRail";
import { AccountMenu } from "~/components/shell/AccountMenu";
import type { NavItem } from "~/lib/auth/nav";
import type { Brand } from "~/lib/theme/wordmark";

type PortalShellProps = {
  brand: Brand;
  /** "Homeowner portal" (italic heading serif) or "Trade partner portal" (HUD caps under the wordmark). */
  portal: "homeowner" | "trade_partner";
  /** The sub company's trade, shown at the right of the trade partner title bar when set. */
  trade: string | null;
  user: { displayName: string; initials: string; roleLabel: string };
  nav: NavItem[];
  menu: NavItem[];
  children: ReactNode;
};

/** The dark portal layout for homeowners and trade partners (locked mockups): title bar, rail or bottom bar, stage. */
export function PortalShell({ brand, portal, trade, user, nav, menu, children }: PortalShellProps) {
  return (
    <div
      data-theme="command"
      className="min-h-dvh [--titlebar-h:6.5rem] bg-[radial-gradient(ellipse_at_50%_20%,#13305a_0%,#0a1830_55%,#081426_100%)] bg-fixed"
    >
      <header className="sticky top-0 z-30 border-b border-line-strong bg-(--cc-deep)/92 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur lg:flex lg:h-(--titlebar-h) lg:items-center lg:px-8 lg:py-0">
        <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Wordmark brand={brand} surface="dark" size="md" />
            {portal === "trade_partner" && (
              <p className="hud m-0 truncate text-[11px] tracking-[0.3em] text-ink">Trade partner portal</p>
            )}
          </div>
          {portal === "homeowner" && (
            <p className="order-last m-0 basis-full text-center font-heading text-lg text-ink italic sm:order-none sm:basis-auto sm:border-r sm:border-line-strong sm:pr-5 sm:text-2xl">
              Homeowner portal
            </p>
          )}
          {portal === "trade_partner" && trade !== null && (
            <p className="hud m-0 border-r border-line-strong pr-5 text-sm text-ink">{trade}</p>
          )}
          <AccountMenu user={user} items={menu} theme="command" />
        </div>
      </header>
      <div className="lg:flex">
        <IconRail nav={nav} />
        <main className="mx-auto w-full max-w-[1400px] min-w-0 flex-1 px-4 pt-5 pb-28 sm:px-6 lg:px-8 lg:pt-6 lg:pb-10">
          {children}
        </main>
      </div>
    </div>
  );
}
