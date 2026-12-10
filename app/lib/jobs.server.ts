import type { AppRole, JobRole } from "~/lib/auth/roles";
import type { ServerCtx } from "~/lib/auth/session.server";
import type { JobSite } from "~/lib/job-site";
import { JOB_GONE } from "~/lib/jobs";

/** A job action the database refused, with the reason people see. */
export class JobActionError extends Error {
  readonly kind: "not_found" | "refused";
  constructor(kind: "not_found" | "refused", message: string) {
    super(message);
    this.name = "JobActionError";
    this.kind = kind;
  }
}

export type JobMemberRow = {
  userId: string;
  displayName: string;
  jobRole: JobRole;
  subCompanyName: string | null;
  /** Phone, else email (owner and office can read contacts). */
  contact: string | null;
};

export type JobDetail = {
  id: string;
  name: string;
  status: string;
  createdAt: string;
  site: JobSite;
  members: JobMemberRow[];
  /** delete_job's rule, so Delete is offered only when it would work (0018): the database still decides. */
  canDelete: boolean;
};

export type MemberCandidate = { userId: string; displayName: string; role: AppRole; companyName: string | null };

const JOB_ROLE_ORDER: readonly JobRole[] = ["crew_lead", "crew", "sub", "homeowner"];
const MEMBER_ROLES: readonly AppRole[] = ["crew_lead", "crew", "sub", "homeowner"];

/** Turns a database refusal from the job functions into a JobActionError; anything else is rethrown. */
function refusal(error: { code: string; message: string }): never {
  if (error.code === "P0002") throw new JobActionError("not_found", JOB_GONE);
  if (error.code === "22023" || error.code === "42501") throw new JobActionError("refused", error.message);
  throw new Error(error.message);
}

export async function getJobDetail(ctx: ServerCtx, jobId: string): Promise<JobDetail | null> {
  const { supabase } = ctx;
  const job = await supabase
    .from("jobs")
    .select("id, name, status, created_at, address_line1, address_line2, city, region, postal_code, site_lat, site_lng")
    .eq("id", jobId)
    .maybeSingle();
  if (job.error !== null) throw job.error;
  if (job.data === null) return null;

  const [memberships, files, invitations] = await Promise.all([
    supabase.from("job_members").select("user_id, job_role, sub_company_id, removed_at").eq("job_id", jobId),
    supabase.from("files").select("id", { count: "exact", head: true }).eq("job_id", jobId),
    supabase.from("invitations").select("id", { count: "exact", head: true }).eq("job_id", jobId),
  ]);
  if (memberships.error !== null) throw memberships.error;
  if (files.error !== null) throw files.error;
  if (invitations.error !== null) throw invitations.error;

  const active = memberships.data.filter((m) => m.removed_at === null);
  const ids = active.map((m) => m.user_id);
  const companyIds = [...new Set(active.map((m) => m.sub_company_id).filter((id): id is string => id !== null))];
  const [profiles, contacts, companies] = await Promise.all([
    ids.length === 0 ? Promise.resolve({ data: [], error: null }) : supabase.from("profiles").select("id, display_name").in("id", ids),
    ids.length === 0
      ? Promise.resolve({ data: [], error: null })
      : supabase.from("profile_contacts").select("profile_id, email, phone").in("profile_id", ids),
    companyIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : supabase.from("sub_companies").select("id, name").in("id", companyIds),
  ]);
  if (profiles.error !== null) throw profiles.error;
  if (contacts.error !== null) throw contacts.error;
  if (companies.error !== null) throw companies.error;
  const nameOf = new Map(profiles.data.map((p) => [p.id, p.display_name]));
  const contactOf = new Map(contacts.data.map((c) => [c.profile_id, c.phone ?? c.email]));
  const companyOf = new Map(companies.data.map((c) => [c.id, c.name]));

  const members: JobMemberRow[] = active
    .map((m) => ({
      userId: m.user_id,
      displayName: nameOf.get(m.user_id) ?? "",
      jobRole: m.job_role,
      subCompanyName: m.sub_company_id === null ? null : (companyOf.get(m.sub_company_id) ?? null),
      contact: contactOf.get(m.user_id) ?? null,
    }))
    .sort(
      (a, b) =>
        JOB_ROLE_ORDER.indexOf(a.jobRole) - JOB_ROLE_ORDER.indexOf(b.jobRole) ||
        (a.subCompanyName ?? "").localeCompare(b.subCompanyName ?? "") ||
        a.displayName.localeCompare(b.displayName),
    );

  const j = job.data;
  return {
    id: j.id,
    name: j.name,
    status: j.status,
    createdAt: j.created_at,
    site: {
      address_line1: j.address_line1,
      address_line2: j.address_line2,
      city: j.city,
      region: j.region,
      postal_code: j.postal_code,
      site_lat: j.site_lat,
      site_lng: j.site_lng,
    },
    members,
    canDelete: j.status === "pre_construction" && memberships.data.length === 0 && files.count === 0 && invitations.count === 0,
  };
}

/** Saves name, status, address and pin; reads the row back (CLAUDE.md: success only when the row changed). */
export async function updateJob(ctx: ServerCtx, jobId: string, input: { name: string; status: string } & JobSite): Promise<void> {
  const { data, error } = await ctx.supabase.from("jobs").update(input).eq("id", jobId).select("id");
  if (error !== null) throw new Error(error.message);
  if (data.length === 0) throw new JobActionError("not_found", JOB_GONE);
}

export async function deleteJob(ctx: ServerCtx, jobId: string): Promise<void> {
  const { error } = await ctx.supabase.rpc("delete_job", { p_job: jobId });
  if (error !== null) refusal(error);
}

export async function addMember(ctx: ServerCtx, jobId: string, userId: string): Promise<void> {
  const { error } = await ctx.supabase.rpc("add_job_member", { p_job: jobId, p_user: userId });
  if (error !== null) refusal(error);
  const check = await ctx.supabase.from("job_members").select("id").eq("job_id", jobId).eq("user_id", userId).is("removed_at", null);
  if (check.error !== null) throw check.error;
  if (check.data.length === 0) throw new JobActionError("refused", "Nothing was saved. Try again.");
}

export async function removeMember(ctx: ServerCtx, jobId: string, userId: string): Promise<void> {
  const { error } = await ctx.supabase.rpc("remove_job_member", { p_job: jobId, p_user: userId });
  if (error !== null) refusal(error);
  const check = await ctx.supabase.from("job_members").select("id").eq("job_id", jobId).eq("user_id", userId).is("removed_at", null);
  if (check.error !== null) throw check.error;
  if (check.data.length > 0) throw new JobActionError("refused", "Nothing was saved. Try again.");
}

/** Active people who can join a job and aren't on it; nobody at a removed company (add_job_member refuses them too). */
export async function memberCandidates(ctx: ServerCtx, jobId: string): Promise<MemberCandidate[]> {
  const { supabase } = ctx;
  const [people, onJob, companies] = await Promise.all([
    supabase.from("profiles").select("id, display_name, role, sub_company_id").in("role", [...MEMBER_ROLES]).eq("status", "active"),
    supabase.from("job_members").select("user_id").eq("job_id", jobId).is("removed_at", null),
    supabase.from("sub_companies").select("id, name, status"),
  ]);
  if (people.error !== null) throw people.error;
  if (onJob.error !== null) throw onJob.error;
  if (companies.error !== null) throw companies.error;
  const taken = new Set(onJob.data.map((m) => m.user_id));
  const company = new Map(companies.data.map((c) => [c.id, c]));
  return people.data
    .filter((p) => !taken.has(p.id) && (p.sub_company_id === null || company.get(p.sub_company_id)?.status !== "removed"))
    .map((p) => ({
      userId: p.id,
      displayName: p.display_name,
      role: p.role,
      companyName: p.sub_company_id === null ? null : (company.get(p.sub_company_id)?.name ?? null),
    }))
    .sort((a, b) => MEMBER_ROLES.indexOf(a.role) - MEMBER_ROLES.indexOf(b.role) || a.displayName.localeCompare(b.displayName));
}
