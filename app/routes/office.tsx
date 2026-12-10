import { data, Outlet } from "react-router";
import { CommandShell } from "~/components/command/CommandShell";
import { requireArea } from "~/lib/auth/area-guard.server";
import { shellData } from "~/lib/shell.server";
import type { Route } from "./+types/office";
import { revalidateAroundNotifications } from "~/lib/shell-revalidate";

/** The unread count behind the "New" tags reloads on the way to and from notifications. */
export const shouldRevalidate = revalidateAroundNotifications;

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  return data(await shellData(session), { headers: session.headers });
}

export default function OfficeLayout({ loaderData }: Route.ComponentProps) {
  const { brand, user, nav, menu } = loaderData;
  return (
    <CommandShell brand={brand} user={user} nav={nav} menu={menu}>
      <Outlet />
    </CommandShell>
  );
}
