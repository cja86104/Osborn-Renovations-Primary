import type { ReactNode } from "react";
import type { NavItem } from "~/lib/auth/nav";
import type { Brand } from "~/lib/theme/wordmark";
import { IconRail } from "./IconRail";
import { CommandPhoneBar } from "./MoreSheet";
import { TitleBar } from "./TitleBar";

type CommandShellProps = {
  brand: Brand;
  user: { displayName: string; initials: string; roleLabel: string };
  nav: NavItem[];
  menu: NavItem[];
  children: ReactNode;
};

/** The owner and office layout: title bar, icon rail and a wide content stage (locked Command Center mockup). */
export function CommandShell({ brand, user, nav, menu, children }: CommandShellProps) {
  return (
    <div
      data-theme="command"
      className="min-h-dvh [--titlebar-h:7rem] bg-[radial-gradient(ellipse_at_50%_20%,#13305a_0%,#0a1830_55%,#081426_100%)] bg-fixed"
    >
      <TitleBar brand={brand} user={user} menu={menu} />
      <div className="lg:flex">
        <IconRail nav={nav} phoneBar={false} />
        <main className="mx-auto w-full max-w-[1600px] min-w-0 flex-1 px-4 pt-5 pb-28 sm:px-6 lg:px-8 lg:pt-6 lg:pb-10">
          {children}
        </main>
      </div>
      <CommandPhoneBar menu={menu} user={user} />
    </div>
  );
}
