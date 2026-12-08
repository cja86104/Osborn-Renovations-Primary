import type { ReactNode } from "react";
import { NavLink } from "react-router";
import { LiveClock } from "~/components/command/LiveClock";
import { RailIcon } from "~/components/command/RailIcons";
import { SignOutButton, SignOutIcon } from "~/components/shell/SignOutButton";
import type { NavItem } from "~/lib/auth/nav";
import { cn } from "~/lib/utils";

type FieldShellProps = {
  company: { name: string; timeZone: string } | null;
  user: { displayName: string; roleLabel: string };
  nav: NavItem[];
  children: ReactNode;
};

/**
 * The daylight field layout for crew leads, crew, subs and homeowners (spec §5.3): navy title bar with a tan
 * rule, paper workspace, and a bottom bar of 60px tiles. Highest contrast, 48px minimum targets, no 3D.
 */
export function FieldShell({ company, user, nav, children }: FieldShellProps) {
  return (
    <div data-theme="daylight" className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b-[3px] border-accent bg-brand px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 text-brand-ink">
        <NavLink to="/office/account" className="min-w-0 leading-tight">
          <p className="m-0 truncate font-display text-2xl leading-none">{company?.name ?? "Office"}</p>
          <p className="hud m-0 mt-1 truncate text-[11px] text-accent">
            {user.roleLabel} · {user.displayName}
          </p>
        </NavLink>
        <div className="flex shrink-0 items-center gap-3">
          <LiveClock timeZone={company?.timeZone} showDate={false} className="[&_time]:text-brand-ink" />
          <SignOutButton className="flex size-12 items-center justify-center border-2 border-brand-ink/30 text-brand-ink hover:border-accent">
            <SignOutIcon className="size-6" />
          </SignOutButton>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-5 pb-32 sm:px-6">{children}</main>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 flex border-t-[3px] border-accent bg-brand pb-[env(safe-area-inset-bottom)] text-brand-ink"
      >
        {nav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === "/office"}
            className={({ isActive }) =>
              cn(
                "relative flex min-h-[60px] flex-1 flex-col items-center justify-center gap-1 px-1 text-brand-ink/80",
                "[&_.plinth]:fill-transparent [&_.plinth]:stroke-brand-ink/40",
                isActive && "text-brand-ink [&_.plinth]:fill-accent/35 [&_.plinth]:stroke-accent",
              )
            }
          >
            {({ isActive }) => (
              <>
                <RailIcon icon={item.icon} className="h-7 w-8" />
                <span className={cn("hud text-[11px] leading-none", isActive && "text-accent")}>{item.label}</span>
                {item.badge === "new" && (
                  <span className="hud absolute top-1.5 right-[22%] rounded-sm bg-accent px-1 text-[9px] leading-4 font-bold text-accent-ink">
                    New
                  </span>
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
