import { data, Outlet } from "react-router";
import { FieldShell } from "~/components/field/FieldShell";
import { requireArea } from "~/lib/auth/area-guard.server";
import { shellData } from "~/lib/shell.server";
import type { Route } from "./+types/field";
import { revalidateAroundNotifications } from "~/lib/shell-revalidate";

/** The unread count behind the "New" tags reloads on the way to and from notifications. */
export const shouldRevalidate = revalidateAroundNotifications;

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "field");
  return data(await shellData(session), { headers: session.headers });
}

export default function FieldLayout({ loaderData }: Route.ComponentProps) {
  const { brand, user, nav, menu } = loaderData;
  return (
    <FieldShell brand={brand} user={user} nav={nav} menu={menu}>
      <Outlet />
    </FieldShell>
  );
}
