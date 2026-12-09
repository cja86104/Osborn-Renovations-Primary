import type { AppRole } from "./auth/roles";

/** Every notification kind the database can raise in Phase 1 (0018 adds the org-staff job and trade partner kinds), with who can receive it. */
export const NOTIFICATION_KINDS = [
  { kind: "job_assigned", label: "When I'm added to a job", roles: ["crew_lead", "crew", "sub", "homeowner"] },
  { kind: "invitation_accepted", label: "When someone accepts my invitation", roles: ["owner", "office"] },
  { kind: "job_created", label: "When a job is created", roles: ["owner", "office"] },
  { kind: "trade_partner_added", label: "When a trade partner is added", roles: ["owner", "office"] },
  { kind: "trade_partner_removed", label: "When a trade partner is removed", roles: ["owner", "office"] },
  { kind: "trade_partner_restored", label: "When a trade partner is added back", roles: ["owner", "office"] },
] as const satisfies readonly { kind: string; label: string; roles: readonly AppRole[] }[];

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]["kind"];

export function notificationKindsFor(role: AppRole) {
  return NOTIFICATION_KINDS.filter((k) => (k.roles as readonly AppRole[]).includes(role));
}
