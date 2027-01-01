import type { AppRole } from "./roles";

/** The signed-in areas (role screens spec §9): each role has exactly one. */
export type Area = "office" | "portal" | "sub" | "field";

export type AreaHome = "/office" | "/portal" | "/sub" | "/field";

/** Pages every area has under its own prefix, so a link to one of them can move between areas. */
export const AREA_SUBPAGES = ["notifications", "account", "messages"] as const;

const AREAS: readonly Area[] = ["office", "portal", "sub", "field"];

/** Owner and office use the Command Center; homeowners the portal; subs the trade partner portal; crew the field. */
export function areaFor(role: AppRole): Area {
  switch (role) {
    case "owner":
    case "office":
      return "office";
    case "homeowner":
      return "portal";
    case "sub":
      return "sub";
    case "crew_lead":
    case "crew":
      return "field";
  }
}

/** Where a role lands after signing in. */
export function homePathFor(role: AppRole): AreaHome {
  return `/${areaFor(role)}`;
}

/**
 * Where to send someone who opened `pathname`, or null when it is already in their own area. A page every area
 * has (notifications, account) keeps its place in the reader's area; anything else goes to their home. Old
 * notification and email links (all `/office…` before 0016) reach the right screen this way.
 */
export function areaRedirect(role: AppRole, pathname: string): string | null {
  const own = areaFor(role);
  const segments = pathname.split("/").filter((s) => s !== "");
  const first = segments[0];
  if (first === own) return null;
  const home = homePathFor(role);
  if (first === undefined || !(AREAS as readonly string[]).includes(first)) return home;
  const rest = segments.slice(1);
  const subpage = rest[0];
  if (rest.length === 1 && subpage !== undefined && (AREA_SUBPAGES as readonly string[]).includes(subpage)) {
    return `${home}/${subpage}`;
  }
  return home;
}
