import type { ReactNode } from "react";
import { NavLink } from "react-router";
import { Wordmark } from "~/components/brand/Wordmark";
import { NewBadge } from "~/components/command/IconRail";
import { LineIcon } from "~/components/shell/LineIcons";
import { AccountMenu } from "~/components/shell/AccountMenu";
import type { NavItem } from "~/lib/auth/nav";
import type { Brand } from "~/lib/theme/wordmark";
import { useUnreadMessages } from "~/lib/use-unread-messages";
import { cn } from "~/lib/utils";

type FieldShellProps = {
  brand: Brand;
  user: { displayName: string; initials: string; roleLabel: string };
  nav: NavItem[];
  menu: NavItem[];
  children: ReactNode;
};

/**
 * The daylight field layout for crew leads and crew (locked crew mockup): navy title bar with the wordmark and the
 * role in tan, paper workspace, a bottom bar of 60px tiles on phones and a slim side rail on wide screens.
 * Highest contrast, 48px minimum targets, no 3D.
 */
export function FieldShell({ brand, user, children, ...loaded }: FieldShellProps) {
  const { nav, menu } = useUnreadMessages(loaded.nav, loaded.menu);
  return (
    <div data-theme="daylight" className="group/shell flex min-h-dvh flex-col [--conversation-top:var(--fieldbar-h)] [--fieldbar-h:4.5rem]">
      <header className="sticky top-0 z-30 max-lg:group-has-data-conversation/shell:static flex items-center gap-3 bg-brand px-4 [--color-accent:var(--brand-accent-on-primary,#c9c9c9)] pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 text-brand-ink lg:h-(--fieldbar-h) lg:py-0">
        <div className="min-w-0 flex-1">
          <Wordmark brand={brand} surface="dark" size="md" className="text-brand-ink" />
        </div>
        <p className="hud m-0 shrink-0 border-l border-accent/60 pl-3 text-sm font-semibold text-accent">{user.roleLabel}</p>
        <AccountMenu user={user} items={menu} theme="daylight" className="size-12" />
      </header>

      <div className="flex flex-1">
        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line/25 bg-paper pb-[env(safe-area-inset-bottom)] text-ink lg:sticky lg:border-accent lg:bg-brand lg:text-brand-ink lg:[--color-accent:var(--brand-accent-on-primary,#c9c9c9)] lg:top-(--fieldbar-h) lg:z-auto lg:h-[calc(100dvh-var(--fieldbar-h))] lg:w-24 lg:flex-col lg:border-t-0 lg:border-r-[3px] lg:pt-6"
        >
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              // Messages stays lit in a conversation; Today is only Today.
              end={item.icon !== "messages"}
              className={({ isActive }) =>
                cn(
                  "relative flex min-h-[60px] flex-1 flex-col items-center justify-center gap-1 px-1 text-ink/75 lg:flex-none lg:py-3 lg:text-brand-ink/80",
                  isActive && "text-ink lg:text-brand-ink",
                )
              }
            >
              {({ isActive }) => (
                <>
                  <LineIcon icon={item.icon} className={cn("size-7", isActive && "text-accent")} />
                  {item.badge === "new" && <NewBadge />}
                  {/* Mockup: plain label with a tan underline on the current tab. On the cream phone bar the label
                      stays navy (tan text on cream is too faint for the field); on the navy rail it turns tan. */}
                  <span
                    className={cn(
                      "border-b-2 border-transparent pb-1 text-[15px] leading-none font-medium",
                      isActive && "border-accent font-semibold lg:text-accent",
                    )}
                  >
                    {item.label}
                  </span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
        {/* A conversation (data-fills) brings its own edges and fills what is left above the bar. */}
        <main className="mx-auto w-full max-w-md flex-1 px-4 pt-5 pb-32 has-data-fills:flex has-data-fills:flex-col has-data-fills:px-0 has-data-fills:pt-0 has-data-fills:pb-[calc(61px+env(safe-area-inset-bottom))] lg:pb-10 lg:has-data-fills:pb-0">{children}</main>
      </div>
    </div>
  );
}
