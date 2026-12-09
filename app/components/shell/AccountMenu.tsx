import { Link, useSubmit } from "react-router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import type { NavItem } from "~/lib/auth/nav";
import { cn } from "~/lib/utils";

type AccountMenuProps = {
  user: { displayName: string; initials: string; roleLabel: string };
  items: NavItem[];
  /** The page theme; the menu opens in a portal outside the shell, so it carries the theme itself. */
  theme: "command" | "daylight";
  className?: string;
};

/** The initials circle from the locked mockups: notifications, account, settings (owner) and sign out. */
export function AccountMenu({ user, items, theme, className }: AccountMenuProps) {
  const submit = useSubmit();
  const hasNew = items.some((item) => item.badge === "new");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${user.initials}, account menu for ${user.displayName}${hasNew ? ", new notifications" : ""}`}
        className={cn(
          "hud relative flex size-12 shrink-0 items-center justify-center rounded-full border-2 border-accent text-sm font-semibold text-accent hover:bg-accent/15",
          className,
        )}
      >
        {user.initials}
        {hasNew && <span className="absolute top-0 right-0 size-3 rounded-full border-2 border-(--cc-deep) bg-accent" aria-hidden="true" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" data-theme={theme} className="min-w-56">
        <DropdownMenuLabel>
          <span className="block text-sm">{user.displayName}</span>
          <span className="hud block text-[10px] text-ink-muted">{user.roleLabel}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.map((item) => (
          <DropdownMenuItem key={item.to} asChild>
            <Link to={item.to} className="flex min-h-12 items-center justify-between gap-3">
              <span>{item.label}</span>
              {item.badge === "new" && <span className="hud rounded-sm bg-accent px-1 text-[9px] leading-4 font-bold text-accent-ink">New</span>}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="min-h-12"
          onSelect={() => {
            void submit(null, { method: "post", action: "/auth/sign-out" });
          }}
        >
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
