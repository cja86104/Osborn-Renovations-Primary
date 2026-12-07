/** Company roles. Mirrors the `app_role` enum in supabase/migrations/0001_identity_and_company.sql. */
export const APP_ROLES = ["owner", "office", "crew_lead", "crew", "sub", "homeowner"] as const;
export type AppRole = (typeof APP_ROLES)[number];

/** Roles that hold a job membership. Mirrors the `job_role` enum (Phase 1 Task 5). */
export type JobRole = "crew_lead" | "crew" | "sub" | "homeowner";

/** Roles with access to every job. */
export const ORG_ROLES = ["owner", "office"] as const satisfies readonly AppRole[];

/** Employees of the company. */
export const STAFF_ROLES = ["owner", "office", "crew_lead", "crew"] as const satisfies readonly AppRole[];

const ROLES_OFFICE_MAY_INVITE: readonly AppRole[] = ["crew_lead", "crew", "sub", "homeowner"];

/** Same rule the database enforces in create_invitation: owner invites anyone, office invites everyone but owner/office. */
export function canInvite(inviter: AppRole, target: AppRole): boolean {
  if (inviter === "owner") return true;
  if (inviter === "office") return ROLES_OFFICE_MAY_INVITE.includes(target);
  return false;
}

export function jobRoleFor(role: AppRole): JobRole | null {
  switch (role) {
    case "owner":
    case "office":
      return null;
    case "crew_lead":
    case "crew":
    case "sub":
    case "homeowner":
      return role;
  }
}

const ROLE_LABELS: Record<AppRole, string> = {
  owner: "Owner",
  office: "Office",
  crew_lead: "Crew lead",
  crew: "Crew",
  sub: "Trade partner",
  homeowner: "Homeowner",
};

export function roleLabel(role: AppRole): string {
  return ROLE_LABELS[role];
}
