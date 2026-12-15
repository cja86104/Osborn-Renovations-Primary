import { z } from "zod";
import { APP_ROLES, type AppRole, STAFF_ROLES } from "~/lib/auth/roles";
import type { ServerCtx } from "~/lib/auth/session.server";
import { getServerEnv } from "~/lib/env.server";
import { currentRateIds } from "~/lib/labor-rates";
import { currentPay, isPayType, type Pay, readPayAmount } from "~/lib/staff-pay";
import { createSupabaseAdminClient, createSupabaseAnonClient } from "~/lib/supabase/server.server";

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

export type InviteFieldErrors = Partial<Record<"email" | "displayName" | "role" | "jobId" | "subCompanyId" | "payType" | "payAmount", string>>;

/**
 * The Pay box (0037), owners only: both empty is no pay (the role's labor rate applies); otherwise both are needed.
 */
export const payFieldsSchema = z
  .object({ payType: z.string().optional(), payAmount: z.string().optional() })
  .transform((v, ctx): { pay: Pay | null } => {
    const type = (v.payType ?? "").trim();
    const amount = (v.payAmount ?? "").trim();
    if (type === "" && amount === "") return { pay: null };
    if (!isPayType(type)) {
      ctx.addIssue({ code: "custom", path: ["payType"], message: "Choose how they're paid." });
      return z.NEVER;
    }
    const read = readPayAmount(amount);
    if ("error" in read) {
      ctx.addIssue({ code: "custom", path: ["payAmount"], message: read.error });
      return z.NEVER;
    }
    return { pay: { type, cents: read.cents } };
  });

/** Add staff (0037, owner only): the invite's details for a staff role, with the Pay box. The job is for crew. */
export const addStaffSchema = z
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
    role: z.enum(STAFF_ROLES, { error: "Choose a staff role." }),
    jobId: optionalUuid,
  })
  .and(payFieldsSchema)
  .transform((v) => ({
    email: v.email,
    displayName: v.displayName,
    role: v.role,
    jobId: v.role === "crew_lead" || v.role === "crew" ? v.jobId : null,
    pay: v.pay,
  }));
export type AddStaffInput = z.output<typeof addStaffSchema>;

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

const STAFF: readonly AppRole[] = STAFF_ROLES;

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

/** Everyone's pay in force today (owner only: the table's row rule returns nothing to anyone else). */
export async function listStaffPay(ctx: ServerCtx, today: string): Promise<Map<string, Pay | null>> {
  const { data, error } = await ctx.supabase.from("staff_pay").select("profile_id, starts_on, pay_type, amount_cents").lte("starts_on", today);
  if (error !== null) throw error;
  const byPerson = new Map<string, typeof data>();
  for (const entry of data) byPerson.set(entry.profile_id, [...(byPerson.get(entry.profile_id) ?? []), entry]);
  return new Map([...byPerson].map(([id, entries]) => [id, currentPay(entries, today)]));
}

/** The labor rate in force today for each staff role (Settings · Labor rates); a role without one is missing. */
export async function roleRates(ctx: ServerCtx, today: string): Promise<Map<AppRole, number>> {
  const { data, error } = await ctx.supabase.from("labor_rates").select("id, role, rate_cents_per_hour, effective_from");
  if (error !== null) throw error;
  const current = currentRateIds(data, today);
  return new Map(data.filter((r) => current.has(r.id)).map((r) => [r.role, r.rate_cents_per_hour]));
}

/** Pay entered on open invitations (owner only). */
export async function listInvitationPay(ctx: ServerCtx): Promise<Map<string, Pay>> {
  const { data, error } = await ctx.supabase.from("invitation_pay").select("invitation_id, pay_type, amount_cents");
  if (error !== null) throw error;
  return new Map(
    data.flatMap((p) => (isPayType(p.pay_type) ? [[p.invitation_id, { type: p.pay_type, cents: p.amount_cents }] as const] : [])),
  );
}

/** Staff whose login has never signed in (NO SIGN-IN YET). Owner and office. */
export async function neverSignedIn(ctx: ServerCtx): Promise<Set<string>> {
  const { data, error } = await ctx.supabase.rpc("staff_never_signed_in");
  if (error !== null) throw error;
  return new Set(data);
}

/** Sets or clears (`pay` null) a person's pay from today; owner only (set_staff_pay). Read back from today's entry. */
export async function setStaffPay(ctx: ServerCtx, userId: string, pay: Pay | null): Promise<void> {
  const { error } = await ctx.supabase.rpc("set_staff_pay", {
    p_person: userId,
    ...(pay === null ? {} : { p_type: pay.type, p_amount_cents: pay.cents }),
  });
  if (error !== null) refused(error);
  const today = await ctx.supabase.rpc("company_today");
  if (today.error !== null) throw today.error;
  const check = await ctx.supabase.from("staff_pay").select("starts_on, pay_type, amount_cents").eq("profile_id", userId);
  if (check.error !== null) throw check.error;
  const now = currentPay(check.data, today.data);
  const saved = pay === null ? now === null : now !== null && now.type === pay.type && now.cents === pay.cents;
  if (!saved) throw new PeopleError("Nothing was saved. Try again.");
}

/** What Add staff needs from outside, so the clean-up rule can be tested without Supabase. */
export type AddStaffPorts = {
  createLogin(email: string): Promise<{ id: string } | { taken: true }>;
  deleteLogin(id: string): Promise<void>;
  add(id: string, input: AddStaffInput): Promise<{ code: string; message: string } | null>;
  readBack(id: string, input: AddStaffInput): Promise<boolean>;
};

/**
 * Add staff: the login first (secret key, email confirmed, no password, as bootstrap does), then add_staff_member as
 * the owner. Anything that goes wrong after the login exists deletes it again, so no half-made account stays.
 */
export async function addStaffWith(ports: AddStaffPorts, input: AddStaffInput): Promise<{ userId: string }> {
  const login = await ports.createLogin(input.email);
  if ("taken" in login) throw new PeopleError("This email already has a login. Use Invite someone instead.");
  try {
    const failure = await ports.add(login.id, input);
    if (failure !== null) refused(failure);
    if (!(await ports.readBack(login.id, input))) throw new PeopleError("Nothing was saved. Try again.");
  } catch (error) {
    try {
      await ports.deleteLogin(login.id);
    } catch (removal) {
      const reason = removal instanceof Error ? removal.message : String(removal);
      // Both errors are kept: why Add staff failed (first) and why the login couldn't be removed.
      throw new AggregateError([error, removal], `Add staff failed and its login ${login.id} could not be removed (${reason}); delete it in the dashboard.`, {
        cause: removal,
      });
    }
    throw error;
  }
  return { userId: login.id };
}

export async function addStaffMember(ctx: ServerCtx, input: AddStaffInput): Promise<{ userId: string }> {
  const admin = createSupabaseAdminClient();
  return addStaffWith(
    {
      async createLogin(email) {
        const created = await admin.auth.admin.createUser({ email, email_confirm: true });
        if (created.error !== null) {
          if (created.error.code === "email_exists") return { taken: true };
          throw created.error;
        }
        return { id: created.data.user.id };
      },
      async deleteLogin(id) {
        // If add_staff_member committed but its answer was lost, it already told the other owners and office; those
        // notifications (and any email queued for them) point at a person who is being removed, so they go too.
        const notes = await admin.from("notifications").select("id").eq("entity_id", id);
        if (notes.error !== null) throw notes.error;
        const ids = notes.data.map((n) => n.id);
        if (ids.length > 0) {
          const emails = await admin.from("outbound_operations").delete().in("operation_key", ids.map((n) => `notification:${n}`));
          if (emails.error !== null) throw emails.error;
          const removedNotes = await admin.from("notifications").delete().in("id", ids);
          if (removedNotes.error !== null) throw removedNotes.error;
        }
        const removed = await admin.auth.admin.deleteUser(id);
        if (removed.error !== null) throw removed.error;
      },
      async add(id, v) {
        const { error } = await ctx.supabase.rpc("add_staff_member", {
          p_user: id,
          p_email: v.email,
          p_display_name: v.displayName,
          p_role: v.role,
          ...(v.jobId === null ? {} : { p_job: v.jobId }),
          ...(v.pay === null ? {} : { p_pay_type: v.pay.type, p_amount_cents: v.pay.cents }),
        });
        return error === null ? null : { code: error.code, message: error.message };
      },
      async readBack(id, v) {
        const { data, error } = await ctx.supabase.from("profiles").select("role, status").eq("id", id).maybeSingle();
        if (error !== null) throw error;
        return data !== null && data.role === v.role && data.status === "active";
      },
    },
    input,
  );
}

/**
 * Emails a staff member the same sign-in link the sign-in page sends (owner only). Sent from a cookie-less client so
 * the owner's own session is never touched; the link lands on /auth/callback with a token hash.
 */
export async function sendSignInEmail(ctx: ServerCtx, userId: string): Promise<{ email: string }> {
  if (ctx.user.role !== "owner") throw new PeopleError("Only an owner can send sign-in emails.");
  const person = await ctx.supabase.from("profiles").select("role, status").eq("id", userId).maybeSingle();
  if (person.error !== null) throw person.error;
  if (person.data === null || !(STAFF as readonly string[]).includes(person.data.role)) throw new PeopleError("That person isn't on staff.");
  if (person.data.status !== "active") throw new PeopleError("Enable this person before sending a sign-in email.");
  const contact = await ctx.supabase.from("profile_contacts").select("email").eq("profile_id", userId).maybeSingle();
  if (contact.error !== null) throw contact.error;
  if (contact.data === null) throw new PeopleError("This person has no email address.");
  const { error } = await createSupabaseAnonClient().auth.signInWithOtp({
    email: contact.data.email,
    options: { shouldCreateUser: false, emailRedirectTo: `${getServerEnv().PUBLIC_ORIGIN}/auth/callback?next=%2F` },
  });
  if (error !== null && error.status === 429) throw new PeopleError("Too many emails sent. Wait a minute and try again.");
  if (error !== null) throw error;
  return { email: contact.data.email };
}

