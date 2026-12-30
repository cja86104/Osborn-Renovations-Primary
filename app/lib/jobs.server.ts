import type { AppRole, JobRole } from "~/lib/auth/roles";
import type { ServerCtx } from "~/lib/auth/session.server";
import type { JobSite, PinSource } from "~/lib/job-site";
import { z } from "zod";
import { createInvitationToken } from "~/lib/auth/tokens.server";
import { normalizeEmail, normalizePhone } from "~/lib/leads";
import { charCount, CREW_NOTES_MAX, JOB_GONE, NEW_JOB_STATUSES, WORK_DETAILS_MAX } from "~/lib/jobs";
import { propertyShareCount, type PropertySite } from "~/lib/properties.server";

/** A job action the database refused, with the reason people see. */
export class JobActionError extends Error {
  readonly kind: "not_found" | "refused";
  constructor(kind: "not_found" | "refused", message: string) {
    super(message);
    this.name = "JobActionError";
    this.kind = kind;
  }
}

/** A job's work details (everyone on the job reads them) and crew notes (never the homeowner); null when empty (0033). */
export type JobDetailsText = { workDetails: string | null; crewNotes: string | null };

/**
 * Optional text, trimmed; blank becomes null; at most `max` characters, counted as Postgres counts them. Line breaks
 * are made LF first: a form posted before the page loads sends CRLF, which would count each break twice.
 */
function jobText(label: string, max: number) {
  const limit = `${label}: use ${max.toLocaleString("en-US")} characters or fewer.`;
  return z
    .string()
    .transform((value) => value.replace(/\r\n?/g, "\n").trim())
    .optional()
    .transform((value) => (value === undefined || value === "" ? null : value))
    .refine((value) => value === null || charCount(value) <= max, { error: limit });
}

/** Work details and crew notes from the New job and job panel forms (spec 2026-12-13). */
export const jobDetailsSchema = z.object({
  workDetails: jobText("Work details", WORK_DETAILS_MAX),
  crewNotes: jobText("Crew notes", CREW_NOTES_MAX),
});

// ───────────────────────── A job's customer (Phase 4, 0042) ─────────────────────────

const formText = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ?? "").trim())
    .refine((v) => v.length <= max, { error: `Use ${String(max)} characters or fewer.` });

/**
 * The Customer section of New job and Add customer (spec 2026-12-17 §5): an existing customer by id, or a new one with
 * a name and a phone or an email, stored as customers stores them (10 digits, lowercase). `invite` is the
 * "Invite them to the portal" box.
 */
export const jobCustomerSchema = z
  .object({
    customerMode: z.enum(["existing", "new"]).default("new"),
    customerId: formText(36),
    customerName: formText(120),
    customerPhone: formText(40),
    customerEmail: formText(254),
    invite: z.literal("on").optional(),
  })
  .superRefine((v, ctx) => {
    if (v.customerMode === "existing") {
      if (!z.uuid().safeParse(v.customerId).success) ctx.addIssue({ code: "custom", path: ["customerId"], message: "Pick the customer, or add a new one." });
      return;
    }
    if (v.customerName === "") ctx.addIssue({ code: "custom", path: ["customerName"], message: "Add the customer's name." });
    else if (v.customerPhone === "" && v.customerEmail === "") ctx.addIssue({ code: "custom", path: ["customerPhone"], message: "Add a phone number or an email." });
    else if (v.customerPhone !== "" && normalizePhone(v.customerPhone) === null) ctx.addIssue({ code: "custom", path: ["customerPhone"], message: "Use a 10-digit phone number." });
    else if (v.customerEmail !== "" && normalizeEmail(v.customerEmail) === null) ctx.addIssue({ code: "custom", path: ["customerEmail"], message: "Check the email address." });
  })
  .transform((v) =>
    v.customerMode === "existing"
      ? { customerId: v.customerId, name: null, phone: null, email: null, invite: v.invite === "on" }
      : {
          customerId: null,
          name: v.customerName,
          phone: v.customerPhone === "" ? null : normalizePhone(v.customerPhone),
          email: v.customerEmail === "" ? null : normalizeEmail(v.customerEmail),
          invite: v.invite === "on",
        },
  );
export type JobCustomerInput = z.infer<typeof jobCustomerSchema>;

/** The customer's arguments for create_job, create_quick_job and set_job_customer. */
export function customerArgs(c: JobCustomerInput) {
  return {
    p_customer: c.customerId ?? undefined,
    p_customer_name: c.name ?? undefined,
    p_phone: c.phone ?? undefined,
    p_email: c.email ?? undefined,
  };
}

export type JobCustomer = { id: string; name: string; phone: string | null; email: string | null };

/** Gives a job made by hand its customer (set_job_customer, 0042), reading the job back. */
export async function setJobCustomer(ctx: ServerCtx, jobId: string, customer: JobCustomerInput): Promise<void> {
  const { data, error } = await ctx.supabase.rpc("set_job_customer", { p_job: jobId, ...customerArgs(customer) });
  if (error !== null) refusal(error);
  const saved = await ctx.supabase.from("jobs").select("customer_id").eq("id", jobId).maybeSingle();
  if (saved.error !== null) throw saved.error;
  if (saved.data === null || saved.data.customer_id !== data) throw new JobActionError("refused", "Nothing was saved. Try again.");
}

/** Sends a job's held homeowner invite (send_job_invite, 0042); true when an invitation was made. */
export async function sendJobInvite(ctx: ServerCtx, jobId: string): Promise<boolean> {
  const { data, error } = await ctx.supabase.rpc("send_job_invite", { p_job: jobId, p_token: createInvitationToken().token });
  if (error !== null) refusal(error);
  // send_job_invite returns null when nothing is held; the generated types can't say a uuid result may be null.
  return (data as string | null) !== null;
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
  /** How the pin was set (0021); null for no pin or a pin saved before 10 Dec. */
  pinSource: PinSource | null;
  /** The house the address and pin belong to (0024); null when the job has no address or pin. */
  propertyId: string | null;
  /** Other jobs and leads at the same house: they change too when this address is edited (Phase 2 spec §9a). */
  sharedWith: number;
  /** What the homeowner wants done and the crew's site notes (0033); null when empty. */
  workDetails: string | null;
  crewNotes: string | null;
  /** The lead this job was won from (0026), and its homeowner invite if one is held until email is on. */
  lead: { id: string; heldInviteEmail: string | null } | null;
  /** Who the job is for (0024; every job made on New projects since 0042); null on an older job. */
  customer: JobCustomer | null;
  /** This job's own held homeowner invite (0042), for a job made on New projects while email is off. */
  heldInviteEmail: string | null;
  /** A homeowner is on the job: its customer can no longer be changed (set_job_customer). */
  hasHomeowner: boolean;
  members: JobMemberRow[];
  /** delete_job's rule, so Delete is offered only when it would work (0018, 0046): the database still decides. */
  canDelete: boolean;
};

export type MemberCandidate = { userId: string; displayName: string; role: AppRole; companyName: string | null };

const JOB_ROLE_ORDER: readonly JobRole[] = ["crew_lead", "crew", "sub", "homeowner"];
const MEMBER_ROLES: readonly AppRole[] = ["crew_lead", "crew", "sub", "homeowner"];

/**
 * What people see for a database error from the job functions, or null when it is not a refusal. A missing job,
 * or one deleted while the change ran (foreign key 23503), reads as gone; a missing person is not a missing job.
 */
export function jobActionErrorFor(error: { code: string; message: string }): JobActionError | null {
  if (error.code === "P0002" && error.message === "Person not found") {
    return new JobActionError("refused", "That person can't be added. Reload and try again.");
  }
  if (error.code === "P0002" && error.message === "Customer not found") {
    return new JobActionError("refused", "That customer is no longer on file. Pick another or add them again.");
  }
  if (error.code === "P0002" || error.code === "23503") return new JobActionError("not_found", JOB_GONE);
  if (error.code === "22023" || error.code === "42501") return new JobActionError("refused", error.message);
  return null;
}

/** Throws the JobActionError for a database refusal; anything else is rethrown as is. */
function refusal(error: { code: string; message: string }): never {
  throw jobActionErrorFor(error) ?? new Error(error.message);
}

/** A stored pin source, read as the type the app uses: anything unexpected counts as unknown (looked up again). */
function pinSourceOf(value: string | null): PinSource | null {
  return value === "address" || value === "hand" ? value : null;
}

/** The columns a job's site is read from: its property (0024). */
const SITE_COLUMNS = "address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source";

type PropertyRow = {
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  region: string | null;
  postal_code: string | null;
  site_lat: number | null;
  site_lng: number | null;
  site_pin_source: string | null;
};

const NO_SITE: JobSite = { address_line1: null, address_line2: null, city: null, region: null, postal_code: null, site_lat: null, site_lng: null };

/** A job's address and pin from its property row; a job without a property has none. */
function siteOf(property: PropertyRow | null): { site: JobSite; source: PinSource | null } {
  if (property === null) return { site: NO_SITE, source: null };
  const { site_pin_source, ...site } = property;
  return { site, source: pinSourceOf(site_pin_source) };
}

/** The job's stored address, pin and pin source, for deciding the pin on save (spec 2026-12-10 §4). */
export async function getJobPin(ctx: ServerCtx, jobId: string): Promise<{ site: JobSite; source: PinSource | null } | null> {
  const { data, error } = await ctx.supabase.from("jobs").select(`property:properties(${SITE_COLUMNS})`).eq("id", jobId).maybeSingle();
  if (error !== null) throw error;
  if (data === null) return null;
  return siteOf(data.property);
}

export async function getJobDetail(ctx: ServerCtx, jobId: string): Promise<JobDetail | null> {
  const { supabase } = ctx;
  const job = await supabase
    .from("jobs")
    .select(
      `id, name, status, created_at, property_id, work_details, invite_email, invite_held_at, property:properties(${SITE_COLUMNS}), lead:leads!jobs_lead_id_fkey(id, invite_email, invite_held_at), customer:customers(id, display_name, phone, email)`,
    )
    .eq("id", jobId)
    .maybeSingle();
  if (job.error !== null) throw job.error;
  if (job.data === null) return null;
  const propertyId = job.data.property_id;

  const [memberships, files, invitations, sharedWith, notes, contracts] = await Promise.all([
    supabase.from("job_members").select("user_id, job_role, sub_company_id, removed_at").eq("job_id", jobId),
    supabase.from("files").select("id", { count: "exact", head: true }).eq("job_id", jobId),
    supabase.from("invitations").select("id", { count: "exact", head: true }).eq("job_id", jobId),
    propertyId === null ? Promise.resolve(0) : propertyShareCount(ctx, propertyId, jobId),
    supabase.from("job_crew_notes").select("body").eq("job_id", jobId).maybeSingle(),
    supabase.from("contracts").select("id", { count: "exact", head: true }).eq("job_id", jobId).neq("status", "draft"),
  ]);
  if (memberships.error !== null) throw memberships.error;
  if (notes.error !== null) throw notes.error;
  if (files.error !== null) throw files.error;
  if (invitations.error !== null) throw invitations.error;
  if (contracts.error !== null) throw contracts.error;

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
  const { site, source } = siteOf(j.property);
  return {
    id: j.id,
    name: j.name,
    status: j.status,
    createdAt: j.created_at,
    site,
    pinSource: source,
    propertyId,
    sharedWith,
    workDetails: j.work_details,
    crewNotes: notes.data?.body ?? null,
    lead: j.lead === null ? null : { id: j.lead.id, heldInviteEmail: j.lead.invite_held_at === null ? null : j.lead.invite_email },
    customer: j.customer === null ? null : { id: j.customer.id, name: j.customer.display_name, phone: j.customer.phone, email: j.customer.email },
    heldInviteEmail: j.invite_held_at === null ? null : j.invite_email,
    hasHomeowner: active.some((m) => m.job_role === "homeowner"),
    members,
    canDelete: j.status === "pre_construction" && memberships.data.length === 0 && files.count === 0 && invitations.count === 0 && contracts.count === 0,
  };
}

/** A job's address and pin as saved, with how the pin was set (0021; on the job's property since 0024). */
export type SavedJobSite = PropertySite;

/**
 * Saves name and status on the job, then the address and pin on its property (0024); reads each row back
 * (CLAUDE.md: success only when the row changed).
 */
export async function updateJob(
  ctx: ServerCtx,
  jobId: string,
  input: { name: string; status: string } & SavedJobSite & JobDetailsText,
): Promise<void> {
  const { name, status, workDetails, crewNotes, ...site } = input;
  // One transaction (save_job, 0028/0033): the name, status, house, work details and crew notes are all saved, or none.
  const { error } = await ctx.supabase.rpc("save_job", {
    p_job: jobId,
    p_name: name,
    p_status: status,
    p_site: site,
    p_work_details: workDetails ?? undefined,
    p_crew_notes: crewNotes ?? undefined,
  });
  if (error !== null) refusal(error);
  const [check, notes] = await Promise.all([
    ctx.supabase.from("jobs").select("name, status, work_details").eq("id", jobId).maybeSingle(),
    ctx.supabase.from("job_crew_notes").select("body").eq("job_id", jobId).maybeSingle(),
  ]);
  if (check.error !== null) throw check.error;
  if (notes.error !== null) throw notes.error;
  if (check.data === null) throw new JobActionError("not_found", JOB_GONE);
  if (
    check.data.name !== name.trim() ||
    check.data.status !== status ||
    check.data.work_details !== workDetails ||
    (notes.data?.body ?? null) !== crewNotes
  )
    throw new JobActionError("refused", "Nothing was saved. Try again.");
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

/** Creates a job as the signed-in owner or office (0018 notifies the other org staff) and returns its id. */
export async function createJob(
  ctx: ServerCtx,
  input: { name: string; status: (typeof NEW_JOB_STATUSES)[number]; customer: JobCustomerInput } & SavedJobSite & JobDetailsText,
): Promise<{ id: string }> {
  const { name, status, workDetails, crewNotes, customer, ...site } = input;
  // One transaction (create_job, 0029/0033): the job, its house, work details and crew notes are all saved, or none.
  const { data, error } = await ctx.supabase.rpc("create_job", {
    p_name: name,
    p_status: status,
    p_site: site,
    p_work_details: workDetails ?? undefined,
    p_crew_notes: crewNotes ?? undefined,
    ...customerArgs(customer),
    p_invite: customer.invite,
    p_invite_token: customer.invite ? createInvitationToken().token : undefined,
  });
  if (error !== null) {
    if (error.code === "42501") throw new JobActionError("refused", "Only owner or office can create jobs.");
    throw new Error(error.message);
  }
  if (typeof data !== "string") throw new JobActionError("refused", "Nothing was saved. Try again.");
  const [created, notes] = await Promise.all([
    ctx.supabase.from("jobs").select("id, work_details, customer_id").eq("id", data).maybeSingle(),
    ctx.supabase.from("job_crew_notes").select("body").eq("job_id", data).maybeSingle(),
  ]);
  if (created.error !== null) throw created.error;
  if (notes.error !== null) throw notes.error;
  if (
    created.data === null ||
    created.data.customer_id === null ||
    (customer.customerId !== null && created.data.customer_id !== customer.customerId) ||
    created.data.work_details !== workDetails ||
    (notes.data?.body ?? null) !== crewNotes
  )
    throw new JobActionError("refused", "Nothing was saved. Try again.");
  return { id: created.data.id };
}

/**
 * Every crew note this person may read, by job (0033: the row rule limits them to crew lead, crew and trade partners
 * on the job). For the crew and trade partner homes, which list all of the person's jobs: no id list in the request,
 * so the URL stays short however many jobs they have (review #4). Never called for owner, office or a homeowner.
 */
export async function myCrewNotes(ctx: ServerCtx): Promise<Map<string, string>> {
  const { data, error } = await ctx.supabase.from("job_crew_notes").select("job_id, body");
  if (error !== null) throw error;
  return new Map(data.map((n) => [n.job_id, n.body]));
}

export type UpcomingJob = { id: string; name: string; status: string; site: JobSite; createdAt: string };

/** Jobs not started yet (Pre-construction, Scheduled), newest first. */
export async function upcomingJobs(ctx: ServerCtx): Promise<UpcomingJob[]> {
  const { data, error } = await ctx.supabase
    .from("jobs")
    .select(`id, name, status, created_at, property:properties(${SITE_COLUMNS})`)
    .in("status", [...NEW_JOB_STATUSES])
    .order("created_at", { ascending: false });
  if (error !== null) throw error;
  return data.map((j) => ({ id: j.id, name: j.name, status: j.status, createdAt: j.created_at, site: siteOf(j.property).site }));
}
