import { z } from "zod";
import { APP_ROLES, type AppRole } from "~/lib/auth/roles";
import type { ServerCtx } from "~/lib/auth/session.server";

/** A change the database refused or that saved nothing, with what people see. */
export class PeopleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PeopleError";
  }
}

const optionalUuid = z
  .string()
  .nullish()
  .transform((v) => (v === null || v === undefined || v.trim() === "" ? null : v.trim()))
  .refine((v) => v === null || z.uuid().safeParse(v).success, { error: "Choose from the list." });

/**
 * The invite form (spec 2026-12-09 §5.4). The job is required for homeowners and trade partners and the company for
 * trade partners (the same rules as the invitations table); a job or company sent for a role that doesn't use one
 * is dropped. The database still decides who may invite whom (create_invitation).
 */
export const inviteFormSchema = z
  .object({
    email: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(z.email({ error: "Enter an email address." })),
    displayName: z
      .string()
      .trim()
      .min(1, { error: "Enter the person's name." })
      .max(120, { error: "Use 120 characters or fewer." }),
    role: z.enum(APP_ROLES, { error: "Choose a role." }),
    jobId: optionalUuid,
    subCompanyId: optionalUuid,
  })
  .superRefine((v, ctx) => {
    if ((v.role === "homeowner" || v.role === "sub") && v.jobId === null) {
      ctx.addIssue({
        code: "custom",
        path: ["jobId"],
        message: `Choose the job this ${v.role === "sub" ? "trade partner" : "homeowner"} is invited to.`,
      });
    }
    if (v.role === "sub" && v.subCompanyId === null) {
      ctx.addIssue({ code: "custom", path: ["subCompanyId"], message: "Choose the trade partner company." });
    }
  })
  .transform((v) => ({
    ...v,
    jobId: v.role === "owner" || v.role === "office" ? null : v.jobId,
    subCompanyId: v.role === "sub" ? v.subCompanyId : null,
  }));

export type InviteFieldErrors = Partial<Record<"email" | "displayName" | "role" | "jobId" | "subCompanyId", string>>;

export type StaffMember = { userId: string; displayName: string; email: string | null; role: AppRole; status: "active" | "disabled" };
export type Homeowner = {
  userId: string;
  displayName: string;
  email: string | null;
  status: "active" | "disabled";
  jobs: { id: string; name: string }[];
};
export type OpenInvitation = {
  id: string;
  email: string;
  displayName: string;
  role: AppRole;
  jobName: string | null;
  companyName: string | null;
  createdAt: string;
  expiresAt: string;
};

const STAFF: readonly AppRole[] = ["owner", "office", "crew_lead", "crew"];

async function emails(ctx: ServerCtx, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await ctx.supabase.from("profile_contacts").select("profile_id, email").in("profile_id", ids);
  if (error !== null) throw error;
  return new Map(data.map((c) => [c.profile_id, c.email]));
}

export async function listStaff(ctx: ServerCtx): Promise<StaffMember[]> {
  const { data, error } = await ctx.supabase.from("profiles").select("id, display_name, role, status").in("role", [...STAFF]).order("display_name");
  if (error !== null) throw error;
  const emailOf = await emails(
    ctx,
    data.map((p) => p.id),
  );
  return data
    .map((p) => ({ userId: p.id, displayName: p.display_name, email: emailOf.get(p.id) ?? null, role: p.role, status: p.status }))
    .sort((a, b) => STAFF.indexOf(a.role) - STAFF.indexOf(b.role) || a.displayName.localeCompare(b.displayName));
}

export async function listHomeowners(ctx: ServerCtx): Promise<Homeowner[]> {
  const people = await ctx.supabase.from("profiles").select("id, display_name, status").eq("role", "homeowner").order("display_name");
  if (people.error !== null) throw people.error;
  const ids = people.data.map((p) => p.id);
  if (ids.length === 0) return [];
  const [emailOf, memberships] = await Promise.all([
    emails(ctx, ids),
    ctx.supabase.from("job_members").select("user_id, job_id").in("user_id", ids).is("removed_at", null),
  ]);
  if (memberships.error !== null) throw memberships.error;
  const jobIds = [...new Set(memberships.data.map((m) => m.job_id))];
  const jobs = jobIds.length === 0 ? { data: [], error: null } : await ctx.supabase.from("jobs").select("id, name").in("id", jobIds);
  if (jobs.error !== null) throw jobs.error;
  const jobName = new Map(jobs.data.map((j) => [j.id, j.name]));
  return people.data.map((p) => ({
    userId: p.id,
    displayName: p.display_name,
    email: emailOf.get(p.id) ?? null,
    status: p.status,
    jobs: memberships.data
      .filter((m) => m.user_id === p.id)
      .flatMap((m) => {
        const name = jobName.get(m.job_id);
        return name === undefined ? [] : [{ id: m.job_id, name }];
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
  }));
}

/** Invitations not yet accepted, revoked or expired, newest first. */
export async function listOpenInvitations(ctx: ServerCtx, now: Date): Promise<OpenInvitation[]> {
  const { data, error } = await ctx.supabase
    .from("invitations")
    .select("id, email, display_name, intended_role, job_id, sub_company_id, created_at, expires_at")
    .is("redeemed_at", null)
    .is("revoked_at", null)
    .gt("expires_at", now.toISOString())
    .order("created_at", { ascending: false });
  if (error !== null) throw error;
  const jobIds = [...new Set(data.map((i) => i.job_id).filter((id): id is string => id !== null))];
  const companyIds = [...new Set(data.map((i) => i.sub_company_id).filter((id): id is string => id !== null))];
  const [jobs, companies] = await Promise.all([
    jobIds.length === 0 ? Promise.resolve({ data: [], error: null }) : ctx.supabase.from("jobs").select("id, name").in("id", jobIds),
    companyIds.length === 0 ? Promise.resolve({ data: [], error: null }) : ctx.supabase.from("sub_companies").select("id, name").in("id", companyIds),
  ]);
  if (jobs.error !== null) throw jobs.error;
  if (companies.error !== null) throw companies.error;
  const jobName = new Map(jobs.data.map((j) => [j.id, j.name]));
  const companyName = new Map(companies.data.map((c) => [c.id, c.name]));
  return data.map((i) => ({
    id: i.id,
    email: i.email,
    displayName: i.display_name,
    role: i.intended_role,
    jobName: i.job_id === null ? null : (jobName.get(i.job_id) ?? null),
    companyName: i.sub_company_id === null ? null : (companyName.get(i.sub_company_id) ?? null),
    createdAt: i.created_at,
    expiresAt: i.expires_at,
  }));
}

/** Jobs and companies the invite form offers: every job but Complete, every company not removed. */
export async function inviteChoices(ctx: ServerCtx): Promise<{ jobs: { id: string; name: string }[]; companies: { id: string; name: string }[] }> {
  const [jobs, companies] = await Promise.all([
    ctx.supabase.from("jobs").select("id, name").neq("status", "complete").order("name"),
    ctx.supabase.from("sub_companies").select("id, name").neq("status", "removed").order("name"),
  ]);
  if (jobs.error !== null) throw jobs.error;
  if (companies.error !== null) throw companies.error;
  return { jobs: jobs.data, companies: companies.data };
}

function refused(error: { code: string; message: string }): never {
  if (error.code === "42501" || error.code === "22023" || error.code === "P0002") throw new PeopleError(error.message);
  throw new Error(error.message);
}

export async function revokeInvitation(ctx: ServerCtx, id: string): Promise<void> {
  const { error } = await ctx.supabase.rpc("revoke_invitation", { p_id: id });
  if (error !== null) refused(error);
  const check = await ctx.supabase.from("invitations").select("revoked_at, redeemed_at").eq("id", id).maybeSingle();
  if (check.error !== null) throw check.error;
  if (check.data === null) throw new PeopleError("That invitation no longer exists.");
  if (check.data.redeemed_at !== null) throw new PeopleError("That invitation was already accepted.");
  if (check.data.revoked_at === null) throw new PeopleError("Nothing was saved. Try again.");
}

/** Owner only (set_user_role), among staff roles; read back from the profile. */
export async function changeRole(ctx: ServerCtx, userId: string, role: AppRole): Promise<void> {
  const { error } = await ctx.supabase.rpc("set_user_role", { p_user: userId, p_role: role });
  if (error !== null) refused(error);
  const check = await ctx.supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
  if (check.error !== null) throw check.error;
  if (check.data?.role !== role) throw new PeopleError("Nothing was saved. Try again.");
}

/** Disables or re-enables one person (set_user_status decides who may), read back from their profile. */
export async function setPersonStatus(ctx: ServerCtx, userId: string, status: "active" | "disabled"): Promise<void> {
  const { error } = await ctx.supabase.rpc("set_user_status", { p_user: userId, p_status: status });
  if (error !== null) refused(error);
  const check = await ctx.supabase.from("profiles").select("status").eq("id", userId).maybeSingle();
  if (check.error !== null) throw check.error;
  if (check.data?.status !== status) throw new PeopleError("Nothing was saved. Try again.");
}
