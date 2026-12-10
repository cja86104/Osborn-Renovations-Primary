import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router";
import { SignOutButton } from "~/components/shell/SignOutButton";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "~/components/ui/sheet";
import type { NavItem } from "~/lib/auth/nav";
import { cn } from "~/lib/utils";
import { LineIcon } from "~/components/shell/LineIcons";

// Mockup phone bar: flat line icons and plain labels; the current tab sits in a gold-outlined box.
const TAB = "relative m-1 flex min-h-[60px] flex-1 flex-col items-center justify-center gap-1 rounded-sm border border-transparent px-1 text-ink-muted hover:text-ink";
const ACTIVE = "border-line-strong bg-(--cc-raised) text-ink";
const LABEL = "text-[13px] leading-none font-medium";
const NEW_PROJECTS = "/office/projects";

/**
 * The Command Center bottom bar on phones: Home, New projects and More (Chris, 10 Dec 2026, replacing the locked
 * mockup's Job Map tab, which opened the same home page). Schedule and Team join it in Phase 7. More opens Job map
 * (the home's map), the other rail screens (Trade partners, …), then the account menu and sign out.
 */
export function CommandPhoneBar({
  nav,
  menu,
  user,
}: {
  nav: NavItem[];
  menu: NavItem[];
  user: { displayName: string; roleLabel: string };
}) {
  // New projects sits in the bar beside Home; Job map (the home's own map) and every other rail screen are in More.
  const newProjects = nav.find((item) => item.to === NEW_PROJECTS);
  const jobMap = nav.find((item) => item.to === "/office");
  const sheetItems = [
    ...(jobMap === undefined ? [] : [{ ...jobMap, to: "/office#job-map" }]),
    ...nav.filter((item) => item.to !== "/office" && item.to !== NEW_PROJECTS),
    ...menu,
  ];
  const hasNew = menu.some((item) => item.badge === "new");
  const [open, setOpen] = useState(false);
  const location = useLocation();
  // Close the sheet whenever the page changes, so a link tapped in it never leaves it covering the new page.
  useEffect(() => {
    setOpen(false);
  }, [location.pathname, location.search, location.hash]);
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line-strong bg-(--cc-deep)/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <NavLink to="/office" end className={({ isActive }) => cn(TAB, isActive && ACTIVE)}>
        {({ isActive }) => (
          <>
            <LineIcon icon="home" className={cn("size-7", isActive && "text-accent")} />
            <span className={LABEL}>Home</span>
          </>
        )}
      </NavLink>
      {newProjects !== undefined && (
        <NavLink to={newProjects.to} className={({ isActive }) => cn(TAB, isActive && ACTIVE)}>
          {({ isActive }) => (
            <>
              <LineIcon icon={newProjects.icon} className={cn("size-7", isActive && "text-accent")} />
              <span className={LABEL}>{newProjects.label}</span>
            </>
          )}
        </NavLink>
      )}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger className={TAB}>
          <LineIcon icon="more" className="size-7" />
          <span className={LABEL}>More</span>
          {hasNew && (
            <span className="hud absolute top-1 right-[18%] rounded-sm bg-accent px-1 text-[9px] leading-4 font-bold text-accent-ink">New</span>
          )}
        </SheetTrigger>
        <SheetContent side="bottom" data-theme="command" className="bg-(--cc-deep) text-ink">
          <SheetTitle className="m-0 text-xl">{user.displayName}</SheetTitle>
          <SheetDescription className="hud m-0 text-[11px] text-ink-muted">{user.roleLabel}</SheetDescription>
          <ul className="m-0 flex list-none flex-col p-0">
            {sheetItems.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  onClick={() => {
                    setOpen(false);
                  }}
                  className="flex min-h-14 items-center justify-between gap-3 border-b border-line text-lg text-ink">
                  <span>{item.label}</span>
                  {item.badge === "new" && (
                    <span className="hud rounded-sm bg-accent px-1 text-[10px] leading-4 font-bold text-accent-ink">New</span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
          <SignOutButton className="flex min-h-14 w-full items-center border border-line px-4 text-lg text-ink hover:border-accent" />
        </SheetContent>
      </Sheet>
    </nav>
  );
}
