import type { AppRole } from "./auth/roles";

/** Every notification kind the database can raise in Phase 1, with who can receive it. */
export const NOTIFICATION_KINDS = [
  { kind: "job_assigned", label: "When I'm added to a job", roles: ["crew_lead", "crew", "sub", "homeowner"] },
  { kind: "invitation_accepted", label: "When someone accepts my invitation", roles: ["owner", "office"] },
] as const satisfies readonly { kind: string; label: string; roles: readonly AppRole[] }[];

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]["kind"];

export function notificationKindsFor(role: AppRole) {
  return NOTIFICATION_KINDS.filter((k) => (k.roles as readonly AppRole[]).includes(role));
}
