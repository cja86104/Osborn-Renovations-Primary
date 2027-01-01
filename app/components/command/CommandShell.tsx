import type { ReactNode } from "react";
import type { NavItem } from "~/lib/auth/nav";
import type { Brand } from "~/lib/theme/wordmark";
import { ShellFrame, SHELL_BACKGROUND } from "~/components/shell/ShellFrame";
import { useUnreadMessages } from "~/lib/use-unread-messages";
import { cn } from "~/lib/utils";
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
export function CommandShell({ brand, user, children, ...loaded }: CommandShellProps) {
  const { nav, menu } = useUnreadMessages(loaded.nav, loaded.menu);
  return (
    <div data-theme="command" className={cn("group/shell flex min-h-dvh flex-col [--conversation-top:calc(var(--titlebar-h)+0.75rem)] [--titlebar-h:7rem] lg:p-3", SHELL_BACKGROUND)}>
      {/* Desktop: the mockup's gold frame with the product's cut corners, over a page that scrolls normally. */}
      <ShellFrame cut />
      <TitleBar brand={brand} user={user} menu={menu} />
      <div className="flex flex-1 flex-col lg:flex-row">
        <IconRail nav={nav} phoneBar={false} variant="command" />
        {/* Messages (data-fills) brings its own edges and fills what is left above the bar. */}
        <main className="mx-auto w-full max-w-[1600px] min-w-0 flex-1 px-4 pt-5 pb-28 has-data-fills:flex has-data-fills:max-w-none has-data-fills:flex-col has-data-fills:px-0 has-data-fills:pt-0 has-data-fills:pb-[calc(69px+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:pt-6 lg:pb-8 lg:has-data-fills:pb-0">{children}</main>
      </div>
      <CommandPhoneBar nav={nav} menu={menu} user={user} />
    </div>
  );
}
