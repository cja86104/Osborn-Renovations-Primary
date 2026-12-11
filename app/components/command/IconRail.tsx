import { NavLink } from "react-router";
import { LineIcon } from "~/components/shell/LineIcons";
import type { NavItem } from "~/lib/auth/nav";
import { cn } from "~/lib/utils";
import { RailIcon } from "./RailIcons";

/**
 * Main navigation for the dark family, one landmark named "Main" (locked mockups, fidelity pass 9 Dec 2026).
 * - "command": the Command Center's desktop rail of plinth tiles with HUD labels; the active tile sits in a
 *   gold-outlined box. Its phone bar is CommandPhoneBar.
 * - "portal": homeowner and trade partner. Flat line icons with plain labels; a filled tile on the desktop rail,
 *   a tan underline on the phone bar.
 */
export function IconRail({ nav, phoneBar = true, variant }: { nav: NavItem[]; phoneBar?: boolean; variant: "command" | "portal" }) {
  return (
    <nav
      aria-label="Main"
      className={cn(
        "fixed inset-x-0 bottom-0 z-30 flex border-t border-line-strong bg-(--cc-deep)/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:sticky lg:top-[calc(var(--titlebar-h)+0.75rem)] lg:z-auto lg:h-[calc(100dvh-var(--titlebar-h)-1.5rem)] lg:shrink-0 lg:flex-col lg:gap-2 lg:overflow-y-auto lg:border-t-0 lg:border-r lg:bg-transparent lg:pb-6 lg:backdrop-blur-none",
        variant === "command" ? "lg:w-28 lg:border-line lg:px-2 lg:pt-6" : "lg:w-28 lg:border-line-strong lg:pt-0",
        !phoneBar && "hidden lg:flex",
      )}
    >
      {nav.map((item, index) => (
        <NavLink
          key={item.to}
          to={item.to}
          // Only the home matches exactly; Leads stays lit on a lead's page and New lead.
          end={index === 0}
          className={({ isActive }) =>
            variant === "command"
              ? cn(
                  "group relative flex min-h-14 flex-1 flex-col items-center justify-center gap-1 rounded-sm border border-transparent px-1 py-1.5 text-ink-muted hover:text-ink lg:flex-none lg:py-2",
                  "[&_.plinth]:fill-accent/12 [&_.plinth]:stroke-line-strong",
                  isActive && "border-line-strong bg-(--cc-raised)/60 text-ink [&_.plinth]:fill-accent/40 [&_.plinth]:stroke-accent",
                )
              : cn(
                  "group relative flex min-h-[60px] flex-1 flex-col items-center justify-center gap-1 px-1 py-1.5 text-ink-muted hover:text-ink focus-visible:outline-offset-[-3px] lg:flex-none lg:min-h-20",
                  isActive && "text-ink lg:bg-(--cc-raised)",
                )
          }
        >
          {({ isActive }) =>
            variant === "command" ? (
              <>
                <RailIcon
                  icon={item.icon}
                  className={cn("h-9 w-10 lg:h-12 lg:w-14", isActive && "drop-shadow-[0_0_8px_color-mix(in_srgb,var(--color-accent)_55%,transparent)]")}
                />
                <span className="hud text-[10px] leading-none lg:text-[11px]">{item.label}</span>
                {item.badge === "new" && <NewBadge />}
              </>
            ) : (
              <>
                <LineIcon icon={item.icon} className={cn("size-7", isActive && "text-accent")} />
                <span
                  className={cn(
                    "border-b-2 border-transparent pb-0.5 text-[13px] leading-none font-medium",
                    isActive && "border-accent lg:border-transparent",
                  )}
                >
                  {item.label}
                </span>
                {item.badge === "new" && <NewBadge />}
              </>
            )
          }
        </NavLink>
      ))}
    </nav>
  );
}

/** The gold "New" tag on a rail or bar tile with something unread. */
export function NewBadge() {
  return (
    <span className="hud absolute top-1 right-[18%] rounded-sm bg-accent px-1 text-[9px] leading-4 font-bold text-accent-ink lg:top-1.5 lg:right-2">
      New
    </span>
  );
}
