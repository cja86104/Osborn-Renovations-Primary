import type { AppRole } from "~/lib/auth/roles";

/** The two looks of the signed-in app (design spec §5.3). */
export type ShellTheme = "command" | "daylight";

/** Owner and office get the Command Center; every other role gets the daylight field look. */
export function shellThemeFor(role: AppRole): ShellTheme {
  switch (role) {
    case "owner":
    case "office":
      return "command";
    case "crew_lead":
    case "crew":
    case "sub":
    case "homeowner":
      return "daylight";
  }
}
