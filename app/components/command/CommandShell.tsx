import type { ReactNode } from "react";
import type { NavItem } from "~/lib/auth/nav";
import { IconRail } from "./IconRail";
import { TitleBar } from "./TitleBar";

type CommandShellProps = {
  company: { name: string; timeZone: string } | null;
  user: { displayName: string; roleLabel: string };
  nav: NavItem[];
  children: ReactNode;
};

/** The owner and office layout: title bar, icon rail and a wide content stage (design spec §5.3). */
export function CommandShell({ company, user, nav, children }: CommandShellProps) {
  return (
    <div
      data-theme="command"
      className="min-h-dvh [--titlebar-h:4.5rem] bg-[radial-gradient(ellipse_at_50%_20%,#13305a_0%,#0a1830_55%,#081426_100%)] bg-fixed"
    >
      <TitleBar companyName={company?.name ?? null} timeZone={company?.timeZone} label="Command center" user={user} />
      <div className="lg:flex">
        <IconRail nav={nav} />
        <main className="mx-auto w-full max-w-[1600px] min-w-0 flex-1 px-4 pt-5 pb-28 sm:px-6 lg:px-8 lg:pt-6 lg:pb-10">
          {children}
        </main>
      </div>
    </div>
  );
}
