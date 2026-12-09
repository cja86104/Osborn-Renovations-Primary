import { NavLink } from "react-router";
import type { NavItem } from "~/lib/auth/nav";
import { cn } from "~/lib/utils";
import { RailIcon } from "./RailIcons";

/**
 * The Command Center's main navigation: a vertical rail of icon tiles on large screens and a bottom bar on
 * phones. One landmark named "Main" either way.
 */
export function IconRail({ nav, phoneBar = true }: { nav: NavItem[]; phoneBar?: boolean }) {
  return (
    <nav
      aria-label="Main"
      className={cn(
        "fixed inset-x-0 bottom-0 z-30 flex border-t border-line-strong bg-(--cc-deep)/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:sticky lg:top-(--titlebar-h) lg:z-auto lg:h-[calc(100dvh-var(--titlebar-h))] lg:w-28 lg:shrink-0 lg:flex-col lg:gap-2 lg:border-t-0 lg:border-r lg:border-line lg:bg-transparent lg:px-2 lg:pt-6 lg:pb-6 lg:backdrop-blur-none",
        !phoneBar && "hidden lg:flex",
      )}
    >
      {nav.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end
          className={({ isActive }) =>
            cn(
              "group relative flex min-h-14 flex-1 flex-col items-center justify-center gap-1 px-1 py-1.5 text-ink-muted hover:text-ink lg:flex-none lg:py-2",
              "[&_.plinth]:fill-accent/12 [&_.plinth]:stroke-line-strong",
              isActive && "text-ink [&_.plinth]:fill-accent/40 [&_.plinth]:stroke-accent",
            )
          }
        >
          {({ isActive }) => (
            <>
              <RailIcon
                icon={item.icon}
                className={cn("h-9 w-10 lg:h-12 lg:w-14", isActive && "drop-shadow-[0_0_8px_rgb(200_168_120/0.55)]")}
              />
              <span className="hud text-[10px] leading-none lg:text-[11px]">{item.label}</span>
              {item.badge === "new" && (
                <span className="hud absolute top-1 right-[18%] rounded-sm bg-accent px-1 text-[9px] leading-4 font-bold text-accent-ink lg:top-1.5 lg:right-2">
                  New
                </span>
              )}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
