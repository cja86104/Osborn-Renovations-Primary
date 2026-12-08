import { NavLink } from "react-router";
import { SignOutButton, SignOutIcon } from "~/components/shell/SignOutButton";
import { LiveClock } from "./LiveClock";

type TitleBarProps = {
  companyName: string | null;
  timeZone: string | undefined;
  label: string;
  user: { displayName: string; roleLabel: string };
};

/** Wordmark, view label and live clock across the top of the Command Center (spec §5.3). */
export function TitleBar({ companyName, timeZone, label, user }: TitleBarProps) {
  return (
    <header className="sticky top-0 z-30 flex items-center gap-4 border-b border-line-strong bg-(--cc-deep)/92 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur lg:h-(--titlebar-h) lg:px-6 lg:py-0">
      {/* On phones the name/role link is hidden, so the wordmark is the way to the account page. */}
      <NavLink
        to="/office/account"
        aria-label={`${companyName ?? "Office"}, your account`}
        className="flex min-w-0 flex-1 items-center gap-3 text-ink no-underline"
      >
        <svg viewBox="0 0 40 40" className="size-9 shrink-0" aria-hidden="true" focusable="false">
          <path d="M4 18 20 5l16 13v17H4z" fill="none" stroke="var(--color-accent)" strokeWidth="2.2" />
          <path d="M14 35V23h12v12" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
        <div className="min-w-0">
          <p className="m-0 truncate font-display text-2xl leading-none text-ink lg:text-[28px]">
            {companyName ?? "Office"}
          </p>
          <p className="hud m-0 mt-1 truncate text-[11px] text-accent">{label}</p>
        </div>
      </NavLink>
      <div
        className="hidden h-0.5 max-w-md flex-1 bg-linear-to-r from-transparent via-accent to-transparent xl:block"
        aria-hidden="true"
      />
      <LiveClock timeZone={timeZone} className="shrink-0" />
      <NavLink
        to="/office/account"
        className="hidden shrink-0 flex-col items-end text-right leading-tight text-ink hover:text-accent sm:flex"
      >
        <span className="text-sm">{user.displayName}</span>
        <span className="hud text-[10px] text-ink-muted">{user.roleLabel}</span>
      </NavLink>
      <SignOutButton className="flex size-11 shrink-0 items-center justify-center gap-2 border border-line text-ink-muted hover:border-accent hover:text-ink lg:w-auto lg:px-3">
        <SignOutIcon className="size-5" />
        <span className="hud hidden text-[11px] lg:inline">Sign out</span>
      </SignOutButton>
    </header>
  );
}
