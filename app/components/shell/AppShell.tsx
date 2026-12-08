import type { ReactNode } from "react";
import { Form, NavLink } from "react-router";
import type { NavItem } from "~/lib/auth/nav";
import { cn } from "~/lib/utils";

type ShellProps = {
  companyName: string | null;
  user: { displayName: string; roleLabel: string };
  nav: NavItem[];
  children: ReactNode;
};

function SidebarLink({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.to}
      end={item.to === "/office"}
      className={({ isActive }) =>
        cn(
          "flex min-h-11 items-center justify-between rounded-md px-3 text-[15px] text-brand-ink/80 hover:bg-brand-ink/10 hover:text-brand-ink",
          isActive && "bg-brand-ink/12 font-medium text-brand-ink",
        )
      }
    >
      <span>{item.label}</span>
      {item.badge === "new" && (
        <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-ink">New</span>
      )}
    </NavLink>
  );
}

function TabLink({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.to}
      end={item.to === "/office"}
      className={({ isActive }) =>
        cn(
          "relative flex min-h-12 flex-1 flex-col items-center justify-center px-1 text-[13px] text-ink-muted",
          isActive && "font-medium text-brand",
        )
      }
    >
      {({ isActive }) => (
        <>
          <span className={cn("mb-1 h-0.5 w-6 rounded-full", isActive ? "bg-brand" : "bg-transparent")} aria-hidden="true" />
          <span>{item.label}</span>
          {item.badge === "new" && (
            <span className="absolute right-[22%] top-2 size-2 rounded-full bg-danger" aria-label="New" />
          )}
        </>
      )}
    </NavLink>
  );
}

function SignOutButton({ className }: { className?: string }) {
  return (
    <Form method="post" action="/auth/sign-out">
      <button type="submit" className={className}>
        Sign out
      </button>
    </Form>
  );
}

export function AppShell({ companyName, user, nav, children }: ShellProps) {
  return (
    <div className="min-h-dvh bg-paper lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col bg-brand px-4 py-6 text-brand-ink lg:flex">
        <p className="px-3 font-display text-2xl leading-tight">{companyName ?? "Office"}</p>
        <nav aria-label="Main" className="mt-8 flex flex-col gap-1">
          {nav.map((item) => (
            <SidebarLink key={item.to} item={item} />
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-2 border-t border-brand-ink/15 px-3 pt-4">
          <NavLink to="/office/account" className="text-[15px] leading-tight hover:underline">
            {user.displayName}
            <span className="block text-sm text-brand-ink/70">{user.roleLabel}</span>
          </NavLink>
          <SignOutButton className="self-start text-sm text-brand-ink/80 hover:text-brand-ink hover:underline" />
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-surface/95 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur lg:hidden">
          <p className="truncate font-display text-xl text-brand">{companyName ?? "Office"}</p>
          <NavLink to="/office/account" className="shrink-0 text-sm text-ink-muted underline-offset-4 hover:underline">
            {user.displayName}
          </NavLink>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-10 lg:pb-12 lg:pt-10">{children}</main>

        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          {nav.map((item) => (
            <TabLink key={item.to} item={item} />
          ))}
        </nav>
      </div>
    </div>
  );
}

export { SignOutButton };
