import type { ReactNode } from "react";
import { NavLink } from "react-router";
import { Wordmark } from "~/components/brand/Wordmark";
import { RailIcon } from "~/components/command/RailIcons";
import { AccountMenu } from "~/components/shell/AccountMenu";
import type { NavItem } from "~/lib/auth/nav";
import type { Brand } from "~/lib/theme/wordmark";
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
export function FieldShell({ brand, user, nav, menu, children }: FieldShellProps) {
  return (
    <div data-theme="daylight" className="flex min-h-dvh flex-col [--fieldbar-h:4.5rem]">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b-[3px] border-accent bg-brand px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 text-brand-ink lg:h-(--fieldbar-h) lg:py-0">
        <div className="min-w-0 flex-1">
          <Wordmark brand={brand} surface="dark" size="sm" className="text-brand-ink" />
        </div>
        <p className="hud m-0 shrink-0 border-l border-accent/60 pl-3 text-sm font-semibold text-accent">{user.roleLabel}</p>
        <AccountMenu user={user} items={menu} theme="daylight" className="size-12" />
      </header>

      <div className="flex flex-1">
        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-30 flex border-t-[3px] border-accent bg-brand pb-[env(safe-area-inset-bottom)] text-brand-ink lg:sticky lg:top-(--fieldbar-h) lg:z-auto lg:h-[calc(100dvh-var(--fieldbar-h))] lg:w-24 lg:flex-col lg:border-t-0 lg:border-r-[3px] lg:pt-6"
        >
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end
              className={({ isActive }) =>
                cn(
                  "relative flex min-h-[60px] flex-1 flex-col items-center justify-center gap-1 px-1 text-brand-ink/80 lg:flex-none lg:py-3",
                  "[&_.plinth]:fill-transparent [&_.plinth]:stroke-brand-ink/40",
                  isActive && "text-brand-ink [&_.plinth]:fill-accent/35 [&_.plinth]:stroke-accent",
                )
              }
            >
              {({ isActive }) => (
                <>
                  <RailIcon icon={item.icon} className="h-7 w-8" />
                  <span className={cn("hud text-[11px] leading-none", isActive && "text-accent")}>{item.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <main className="mx-auto w-full max-w-md flex-1 px-4 pt-5 pb-32 lg:pb-10">{children}</main>
      </div>
    </div>
  );
}
