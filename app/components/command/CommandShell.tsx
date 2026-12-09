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
    <div data-theme="command" className="min-h-dvh [--titlebar-h:7rem] bg-[radial-gradient(ellipse_at_50%_0%,#0f1b30_0%,#09121f_55%,#070f1c_100%)] bg-fixed lg:h-dvh lg:p-3">
      {/* Desktop: the mockup's gold frame with the product's cut corners; the stage scrolls inside it. */}
      <div data-shell-frame="" className="lg:panel-cut lg:flex lg:h-full lg:flex-col lg:border lg:border-line-strong">
        <TitleBar brand={brand} user={user} menu={menu} />
        <div className="lg:flex lg:min-h-0 lg:flex-1">
          <IconRail nav={nav} phoneBar={false} variant="command" />
          <main className="mx-auto w-full max-w-[1600px] min-w-0 flex-1 px-4 pt-5 pb-28 sm:px-6 lg:overflow-y-auto lg:px-8 lg:pt-6 lg:pb-8">
            {children}
          </main>
        </div>
      </div>
      <CommandPhoneBar menu={menu} user={user} />
    </div>
  );
}
