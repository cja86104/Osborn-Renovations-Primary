import type { ReactNode } from "react";
import { useLocation } from "react-router";
import { Wordmark } from "~/components/brand/Wordmark";
import { IconRail } from "~/components/command/IconRail";
import { AccountMenu } from "~/components/shell/AccountMenu";
import { LineIcon } from "~/components/shell/LineIcons";
import { ShellFrame, SHELL_BACKGROUND } from "~/components/shell/ShellFrame";
import type { NavItem } from "~/lib/auth/nav";
import { normalizeId } from "~/lib/ids";
import type { Brand } from "~/lib/theme/wordmark";
import { useUnreadMessages } from "~/lib/use-unread-messages";
import { cn } from "~/lib/utils";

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

type TitleProps = { brand: Brand; user: PortalShellProps["user"]; menu: NavItem[] };

/**
 * Homeowner title bar (locked mockup). Desktop: wordmark at the left; "Homeowner portal" and the account circle
 * at the right, split by a gold rule. Phone: wordmark and account circle, "Homeowner portal" centred below.
 */
function HomeownerTitle({ brand, user, menu }: TitleProps) {
  return (
    <div className="flex w-full flex-wrap items-center gap-x-5 gap-y-2">
      {/* items-start keeps the logo at its own width at the left instead of stretching and centring it. */}
      <div className="flex min-w-0 flex-1 flex-col items-start">
        <Wordmark brand={brand} surface="dark" size="md" />
      </div>
      <p className="order-last m-0 basis-full text-center font-heading text-lg text-ink italic sm:order-none sm:basis-auto sm:border-r sm:border-line-strong sm:pr-5 sm:text-2xl">
        Homeowner portal
      </p>
      <AccountMenu user={user} items={menu} theme="command" />
    </div>
  );
}

/**
 * Trade partner title bar (locked mockup). Desktop: wordmark with "Trade partner portal" under it at the left; the
 * trade with its hard hat and the account circle at the right. Phone: wordmark and portal name centred, the trade
 * on its own row between gold rules, the account circle at the top right.
 */
function TradePartnerTitle({ brand, trade, user, menu }: TitleProps & { trade: string | null }) {
  return (
    <div className="relative flex w-full flex-col items-center gap-2 lg:flex-row lg:items-center lg:gap-5">
      <div className="flex max-w-full min-w-0 flex-col items-center gap-1.5 px-14 lg:flex-1 lg:items-start lg:px-0">
        <Wordmark brand={brand} surface="dark" size="md" />
        <p className="hud m-0 text-center text-[11px] tracking-[0.24em] text-ink lg:text-left lg:tracking-[0.3em]">Trade partner portal</p>
      </div>
      {trade !== null && (
        <p className="m-0 flex w-full items-center justify-center gap-2.5 border-y border-line py-2 text-[17px] text-ink lg:w-auto lg:border-y-0 lg:border-l lg:border-line-strong lg:py-0 lg:pl-5">
          <LineIcon icon="hardhat" className="text-ink-muted" />
          {trade}
        </p>
      )}
      <div className="absolute top-0 right-0 lg:static">
        <AccountMenu user={user} items={menu} theme="command" />
      </div>
    </div>
  );
}

const jobIn = (search: string) => normalizeId(new URLSearchParams(search).get("job") ?? "");

/** The dark portal layout for homeowners and trade partners (locked mockups): title bar, rail or bottom bar, stage. */
export function PortalShell({ brand, portal, trade, user, children, ...loaded }: PortalShellProps) {
  const { nav: tagged, menu } = useUnreadMessages(loaded.nav, loaded.menu);
  // A homeowner's Messages is about the project they have open, and Home goes back to it (Phase 6A).
  const job = jobIn(useLocation().search);
  const nav = portal === "homeowner" && job !== null ? tagged.map((item) => (item.icon === "home" || item.icon === "messages" ? { ...item, to: `${item.to}?job=${job}` } : item)) : tagged;
  return (
    <div data-theme="command" className={cn("group/shell flex min-h-dvh flex-col [--conversation-top:calc(var(--titlebar-h)+0.75rem)] [--titlebar-h:6.5rem] lg:p-3", SHELL_BACKGROUND)}>
      {/* Desktop: the mockup's square gold frame, over a page that scrolls normally. */}
      <ShellFrame cut={false} />
      <header className="sticky top-0 z-30 max-lg:group-has-data-conversation/shell:static border-b border-line-strong bg-(--cc-deep)/92 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur lg:top-3 lg:flex lg:h-(--titlebar-h) lg:items-center lg:px-8 lg:py-0 lg:backdrop-blur-none lg:bg-[radial-gradient(ellipse_at_50%_0%,var(--cc-glow)_0%,var(--cc-deep)_55%,var(--color-paper)_100%)] lg:bg-fixed">
          {portal === "homeowner" ? (
            <HomeownerTitle brand={brand} user={user} menu={menu} />
          ) : (
            <TradePartnerTitle brand={brand} trade={trade} user={user} menu={menu} />
          )}
      </header>
      <div className="flex flex-1 flex-col lg:flex-row">
        <IconRail nav={nav} variant="portal" />
        {/* A conversation (data-fills) brings its own edges and fills what is left above the bar. */}
        <main className="mx-auto w-full max-w-[1400px] min-w-0 flex-1 px-4 pt-5 pb-28 has-data-fills:flex has-data-fills:flex-col has-data-fills:px-0 has-data-fills:pt-0 has-data-fills:pb-[calc(61px+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:pt-6 lg:pb-8 lg:has-data-fills:pb-0">{children}</main>
      </div>
    </div>
  );
}
