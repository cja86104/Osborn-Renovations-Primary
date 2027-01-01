import { Wordmark } from "~/components/brand/Wordmark";
import { AccountMenu } from "~/components/shell/AccountMenu";
import type { NavItem } from "~/lib/auth/nav";
import type { Brand } from "~/lib/theme/wordmark";
import { LiveClock } from "./LiveClock";

type TitleBarProps = {
  brand: Brand;
  user: { displayName: string; initials: string; roleLabel: string };
  menu: NavItem[];
};

/**
 * The Command Center title bar (locked mockup). Desktop: "Command Center" in the italic heading serif at the
 * left, the company wordmark centered, the 12-hour clock and the account circle at the right. Phone: wordmark
 * and title stacked in the middle; the account menu lives under More in the bottom bar.
 */
export function TitleBar({ brand, user, menu }: TitleBarProps) {
  return (
    <header className="sticky top-0 z-30 max-lg:group-has-data-conversation/shell:static border-b border-line-strong bg-(--cc-deep)/92 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur lg:top-3 lg:flex lg:h-(--titlebar-h) lg:items-center lg:border-b-0 lg:px-8 lg:py-0 lg:backdrop-blur-none lg:bg-[radial-gradient(ellipse_at_50%_0%,var(--cc-glow)_0%,var(--cc-deep)_55%,var(--color-paper)_100%)] lg:bg-fixed">
      <div className="flex w-full flex-wrap items-center justify-center gap-x-6 gap-y-1 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <p className="order-2 m-0 basis-full truncate text-center font-heading text-2xl leading-none text-ink italic lg:order-1 lg:basis-auto lg:text-left lg:text-[40px]">
          Command Center
        </p>
        <div className="order-1 flex min-w-0 max-w-full justify-center lg:order-2">
          <Wordmark brand={brand} surface="dark" size="lg" />
        </div>
        <div className="order-3 hidden items-center justify-end gap-4 lg:flex">
          <LiveClock timeZone={brand.timeZone} />
          <AccountMenu user={user} items={menu} theme="command" />
        </div>
      </div>
    </header>
  );
}
