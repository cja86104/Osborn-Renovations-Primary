import { redirect } from "react-router";
import { type Area, areaFor, areaRedirect, homePathFor } from "./areas";
import { requireUser, type RequiredSession } from "./session.server";

/** The page path a loader was asked for (single-fetch data requests end in `.data`). */
function pagePath(request: Request): string {
  return new URL(request.url).pathname.replace(/\.data$/, "");
}

/**
 * A signed-in session whose role belongs to `area`. Anyone else is sent to the same page in their own area
 * when it has one (notifications, account), otherwise to their home (role screens spec §9).
 */
export async function requireArea(request: Request, area: Area): Promise<RequiredSession> {
  const session = await requireUser(request);
  if (areaFor(session.user.role) !== area) {
    const target = areaRedirect(session.user.role, pagePath(request)) ?? homePathFor(session.user.role);
    throw redirect(target, { headers: session.headers });
  }
  return session;
}
