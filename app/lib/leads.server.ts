import { z } from "zod";
import type { ServerCtx } from "~/lib/auth/session.server";
import type { AppSupabaseClient } from "~/lib/supabase/server.server";
import { createInvitationToken } from "~/lib/auth/tokens.server";
import { todayIn } from "~/lib/clock";
import { getCompanyPublic } from "~/lib/company.server";
import { JobActionError, sendJobInvite } from "~/lib/jobs.server";
import type { GeocodeResult } from "~/lib/geocode.server";
import { addressKey, type JobAddressColumns } from "~/lib/job-site";
import { PRICE_VIEWS } from "~/lib/proposals";
import { resolveJobPin, type PinNotice } from "~/lib/job-site.server";
import {
  isOverdue,
  leadCounts,
  LEAD_SOURCES,
  LOST_REASONS,
  localInputToInstant,
  normalizeEmail,
  normalizePhone,
  OPEN_LEAD_STAGES,
  type LeadStage,
} from "~/lib/leads";

/** A lead action the database (or the form check) refused, with the words people see. */
export class LeadActionError extends Error {
  readonly kind: "not_found" | "refused";
  constructor(kind: "not_found" | "refused", message: string) {
    super(message);
    this.name = "LeadActionError";
    this.kind = kind;
  }
}

/** Plain words for each check the database makes on leads, customers and visits (0024–0026). */
const CONSTRAINT_MESSAGES: readonly [string, string][] = [
  ["leads_referral_has_referrer", "Choose who referred them."],
  ["leads_referrer_not_self", "Someone can't refer themselves."],
  ["leads_other_has_note", "Say how they heard about you."],
  ["leads_open_has_next_step", "Add a next step and when."],
  ["leads_lost_has_reason", "Pick a reason."],
  ["leads_lost_other_has_note", "Add a note for Other."],
  ["customers_reachable", "Add a phone number or an email."],
  ["site_visits_one_scheduled", "This lead already has a visit booked. Move or cancel it first."],
];

export const LEAD_GONE = "That lead no longer exists. Reload the page.";

export function leadErrorFor(error: { code: string; message: string }): LeadActionError {
  const named = CONSTRAINT_MESSAGES.find(([name]) => error.message.includes(name));
  if (named !== undefined) return new LeadActionError("refused", named[1]);
  if (error.code === "P0002") return new LeadActionError("not_found", LEAD_GONE);
  if (error.code === "22023" || error.code === "42501") return new LeadActionError("refused", error.message);
  if (error.code === "23514" || error.code === "23502") return new LeadActionError("refused", "Check the lead's details.");
  throw new Error(error.message);
}

function refused(error: { code: string; message: string } | null): void {
  if (error !== null) throw leadErrorFor(error);
}

// ───────────────────────── Form schemas ─────────────────────────

const blank = (value: string | null | undefined) => (value ?? "").trim() === "";
const optionalUuid = z
  .string()
  .nullish()
  .transform((v) => (blank(v) ? null : (v ?? "").trim()))
  .pipe(z.uuid().nullable());
const trimmed = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ?? "").trim())
    .refine((v) => v.length <= max, { error: `Use ${String(max)} characters or fewer.` });
const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, { error: "Pick a date and time." });

export const newLeadSchema = z
  .object({
    customerId: optionalUuid,
    name: trimmed(120),
    phone: trimmed(40),
    email: trimmed(254),
    propertyId: optionalUuid,
    address_line1: trimmed(120),
    address_line2: trimmed(120),
    city: trimmed(120),
    region: trimmed(120),
    postal_code: trimmed(20),
    description: trimmed(300).refine((v) => v !== "", { error: "Say what the job is." }),
    source: z.enum(LEAD_SOURCES.map((s) => s.value), { error: "Pick how they heard about you." }),
    referredBy: optionalUuid,
    sourceNote: trimmed(120),
    ownerId: z.uuid({ error: "Pick who owns this lead." }),
    nextStep: trimmed(160).refine((v) => v !== "", { error: "Add a next step." }),
    nextStepDue: localTime,
  })
  .superRefine((v, ctx) => {
    if (v.customerId === null) {
      if (v.name === "") ctx.addIssue({ code: "custom", path: ["name"], message: "Add their name." });
      if (v.phone === "" && v.email === "") ctx.addIssue({ code: "custom", path: ["phone"], message: "Add a phone number or an email." });
      if (v.phone !== "" && normalizePhone(v.phone) === null) ctx.addIssue({ code: "custom", path: ["phone"], message: "Use a 10-digit phone number." });
      if (v.email !== "" && normalizeEmail(v.email) === null) ctx.addIssue({ code: "custom", path: ["email"], message: "Check the email address." });
    }
    if (v.propertyId === null && v.address_line1 === "") ctx.addIssue({ code: "custom", path: ["address_line1"], message: "Add the job address." });
    if (v.source === "referral" && v.referredBy === null) ctx.addIssue({ code: "custom", path: ["referredBy"], message: "Choose who referred them." });
    if (v.source === "other" && v.sourceNote === "") ctx.addIssue({ code: "custom", path: ["sourceNote"], message: "Say how they heard about you." });
  });
export type NewLeadInput = z.infer<typeof newLeadSchema>;

export const nextStepSchema = z.object({
  nextStep: trimmed(160).refine((v) => v !== "", { error: "Add a next step." }),
  nextStepDue: localTime,
});

export const stageSchema = z.object({ stage: z.enum(OPEN_LEAD_STAGES) });
export const noteSchema = z.object({
  kind: z.enum(["note", "call"]),
  body: trimmed(2000).refine((v) => v !== "", { error: "Write the note first." }),
});
export const ownerSchema = z.object({ ownerId: z.uuid({ error: "Pick who owns this lead." }) });
export const winSchema = z.object({
  jobName: trimmed(160).refine((v) => v !== "", { error: "Name the job." }),
  invite: z.enum(["on"]).optional(),
});
export const loseSchema = z
  .object({ reason: z.enum(LOST_REASONS.map((r) => r.value), { error: "Pick a reason." }), note: trimmed(500) })
  .refine((v) => v.reason !== "other" || v.note !== "", { error: "Add a note for Other.", path: ["note"] });
export const visitSchema = z.object({
  startsAt: localTime,
  duration: z.coerce.number().int().min(15).max(480).default(60),
  notes: trimmed(1000),
});
export const visitUpdateSchema = z.object({
  visitId: z.uuid(),
  status: z.enum(["scheduled", "done", "cancelled"]),
  startsAt: localTime.optional(),
  notes: trimmed(1000),
});
export const reopenSchema = nextStepSchema;
export const leadSettingsSchema = z.object({
  wait_new: z.coerce.number().int().min(1).max(60),
  wait_contacted: z.coerce.number().int().min(1).max(60),
  wait_site_visit: z.coerce.number().int().min(1).max(60),
  wait_estimating: z.coerce.number().int().min(1).max(60),
  wait_proposal_sent: z.coerce.number().int().min(1).max(60),
  proposal_nudge_days: z.coerce.number().int().min(1).max(60),
  proposal_price_view: z.enum(PRICE_VIEWS, { error: "Choose what homeowners are shown." }),
  proposal_expiry_days: z.coerce.number({ error: "Proposals expire after 1 to 180 days." }).int({ error: "Proposals expire after 1 to 180 days." }).min(1, { error: "Proposals expire after 1 to 180 days." }).max(180, { error: "Proposals expire after 1 to 180 days." }),
  homeowner_messages_enabled: z
    .enum(["on"])
    .optional()
    .transform((v) => v === "on"),
});
export type LeadSettingsInput = z.infer<typeof leadSettingsSchema>;

/**
 * Settings · Leads form → its values, or the one message to show: the proposal fields (Phase 3B) carry their own
 * wording; every wait and the nudge share "Each wait is 1 to 60 days."
 */
export function parseLeadSettings(form: Record<string, unknown>): { ok: true; data: LeadSettingsInput } | { ok: false; error: string } {
  const parsed = leadSettingsSchema.safeParse(form);
  if (parsed.success) return { ok: true, data: parsed.data };
  const issue = parsed.error.issues[0];
  const field = issue?.path[0];
  const own = field === "proposal_price_view" || field === "proposal_expiry_days";
  return { ok: false, error: own && issue !== undefined ? issue.message : "Each wait is 1 to 60 days." };
}

/** A local form time as an instant, or the form error. */
export function instantOrError(local: string, timeZone: string): string {
  const instant = localInputToInstant(local, timeZone);
  if (instant === null) throw new LeadActionError("refused", "Pick a date and time.");
  return instant;
}

// ───────────────────────── Writes ─────────────────────────

/**
 * Adds a lead (create_lead, 0025). A new property's pin is looked up from the address, as jobs do (spec
 * 2026-12-10 §4); when the lookup can't place it, the lead saves without a pin and `notice` says why.
 */
export async function createLead(
  ctx: ServerCtx,
  input: NewLeadInput,
  timeZone: string,
  geocode: (site: JobAddressColumns) => Promise<GeocodeResult>,
): Promise<{ id: string; notice: PinNotice | null }> {
  const address: JobAddressColumns = {
    address_line1: input.address_line1 === "" ? null : input.address_line1,
    address_line2: input.address_line2 === "" ? null : input.address_line2,
    city: input.city === "" ? null : input.city,
    region: input.region === "" ? null : input.region,
    postal_code: input.postal_code === "" ? null : input.postal_code,
  };
  const pin =
    input.propertyId === null
      ? await resolveJobPin({ ...address, onMap: true, handPin: null }, null, geocode)
      : { site: { ...address, site_lat: null, site_lng: null }, source: null, notice: null };
  const { data, error } = await ctx.supabase.rpc("create_lead", {
    p_customer: input.customerId ?? undefined,
    p_customer_name: input.name,
    p_phone: normalizePhone(input.phone) ?? undefined,
    p_email: normalizeEmail(input.email) ?? undefined,
    p_property: input.propertyId ?? undefined,
    p_address: { ...pin.site, site_pin_source: pin.source },
    p_description: input.description,
    p_source: input.source,
    p_referred_by: input.source === "referral" ? (input.referredBy ?? undefined) : undefined,
    p_source_note: input.sourceNote === "" ? undefined : input.sourceNote,
    p_owner: input.ownerId,
    p_next_step: input.nextStep,
    p_next_step_due: instantOrError(input.nextStepDue, timeZone),
  });
  refused(error);
  if (typeof data !== "string") throw new LeadActionError("refused", "Nothing was saved. Try again.");
  return { id: data, notice: pin.notice };
}

export async function setStage(ctx: ServerCtx, leadId: string, stage: LeadStage): Promise<void> {
  refused((await ctx.supabase.rpc("set_lead_stage", { p_lead: leadId, p_stage: stage })).error);
}

export async function setNextStep(ctx: ServerCtx, leadId: string, step: string, dueIso: string): Promise<void> {
  refused((await ctx.supabase.rpc("set_lead_next_step", { p_lead: leadId, p_step: step, p_due: dueIso })).error);
}

export async function setOwner(ctx: ServerCtx, leadId: string, ownerId: string): Promise<void> {
  refused((await ctx.supabase.rpc("set_lead_owner", { p_lead: leadId, p_owner: ownerId })).error);
}

export async function addNote(ctx: ServerCtx, leadId: string, kind: "note" | "call", body: string): Promise<void> {
  refused((await ctx.supabase.rpc("add_lead_note", { p_lead: leadId, p_kind: kind, p_body: body })).error);
}

export async function bookVisit(ctx: ServerCtx, leadId: string, startsAtIso: string, duration: number, notes: string): Promise<void> {
  refused(
    (
      await ctx.supabase.rpc("book_site_visit", {
        p_lead: leadId,
        p_starts_at: startsAtIso,
        p_duration: duration,
        p_notes: notes === "" ? undefined : notes,
      })
    ).error,
  );
}

/** Changes a visit of this lead; a visit id from another lead is refused as gone (final review #6). */
export async function updateVisit(
  ctx: ServerCtx,
  leadId: string,
  visitId: string,
  status: "scheduled" | "done" | "cancelled",
  startsAtIso: string | null,
  notes: string,
): Promise<void> {
  const own = await ctx.supabase.from("site_visits").select("id").eq("id", visitId).eq("lead_id", leadId).maybeSingle();
  if (own.error !== null) throw own.error;
  if (own.data === null) throw new LeadActionError("not_found", "That visit isn't on this lead. Reload the page.");
  refused(
    (
      await ctx.supabase.rpc("update_site_visit", {
        p_visit: visitId,
        p_starts_at: startsAtIso ?? undefined,
        p_status: status,
        p_notes: notes === "" ? undefined : notes,
      })
    ).error,
  );
}

export async function loseLead(ctx: ServerCtx, leadId: string, reason: string, note: string): Promise<void> {
  refused((await ctx.supabase.rpc("lose_lead", { p_lead: leadId, p_reason: reason, p_note: note === "" ? undefined : note })).error);
}

export async function reopenLead(ctx: ServerCtx, leadId: string, step: string, dueIso: string): Promise<void> {
  refused((await ctx.supabase.rpc("reopen_lead", { p_lead: leadId, p_next_step: step, p_next_step_due: dueIso })).error);
}

/**
 * Wins a lead (win_lead, 0026) and returns the job's id; a repeat returns the same job. When `invite` is set and the
 * customer has an email, a homeowner invite is created, or held while homeowner email is off.
 */
export async function winLead(
  ctx: ServerCtx,
  leadId: string,
  input: { jobName: string; invite: boolean; inPerson?: { proposal: string; picks: Record<string, string> } | null },
): Promise<string> {
  let email: string | null = null;
  if (input.invite) {
    const lead = await ctx.supabase.from("leads").select("customer:customers!leads_customer_id_fkey(email)").eq("id", leadId).maybeSingle();
    if (lead.error !== null) throw lead.error;
    if (lead.data === null) throw new LeadActionError("not_found", LEAD_GONE);
    email = lead.data.customer.email;
  }
  const token = email === null ? null : createInvitationToken().token;
  const { data, error } = await ctx.supabase.rpc("win_lead", {
    p_lead: leadId,
    p_job_name: input.jobName,
    p_invite_email: email ?? undefined,
    p_invite_token: token ?? undefined,
    // Which sent proposal was agreed in person, when none was accepted in the portal (0038).
    p_in_person: input.inPerson ?? undefined,
  });
  // A Win and a delete of the same customer at the same moment can deadlock (0035 delete_customer); Postgres stops
  // one and keeps nothing of it, so trying again is safe (branch review M-1).
  if (error?.code === "40P01") throw new LeadActionError("refused", "Someone else was changing this lead. Try again.");
  refused(error);
  if (typeof data !== "string") throw new LeadActionError("refused", "Nothing was saved. Try again.");
  return data;
}

// ───────────────────────── Reads ─────────────────────────

export type LeadCard = {
  id: string;
  name: string;
  description: string;
  town: string | null;
  stage: LeadStage;
  ownerId: string;
  ownerName: string;
  nextStep: string | null;
  nextStepDue: string | null;
  overdue: boolean;
  wonAt: string | null;
  /** A won lead's job still exists (delete_job can remove an empty one; Win makes a new one, deep review). */
  hasJob: boolean;
};

/** The first day of this month in the company's timezone, as an instant. */
export function monthStart(now: Date, timeZone: string): string {
  const today = todayIn(now, timeZone);
  return localInputToInstant(`${today.slice(0, 8)}01T00:00`, timeZone) ?? now.toISOString();
}

/** Midnight at the end of today in the company's timezone, as an instant. */
export function endOfToday(now: Date, timeZone: string): string {
  const tomorrow = new Date(`${todayIn(now, timeZone)}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return localInputToInstant(`${tomorrow.toISOString().slice(0, 10)}T00:00`, timeZone) ?? now.toISOString();
}

const CARD_COLUMNS =
  "id, stage, description, next_step, next_step_due, owner_id, won_at, customer:customers!leads_customer_id_fkey(display_name), property:properties(city), owner:profiles(display_name), jobs!jobs_lead_id_fkey(id)";

type CardRow = {
  id: string;
  stage: string;
  description: string;
  next_step: string | null;
  next_step_due: string | null;
  owner_id: string;
  won_at: string | null;
  customer: { display_name: string };
  property: { city: string | null };
  owner: { display_name: string };
  jobs: { id: string }[];
};

function cardOf(row: CardRow, now: Date): LeadCard {
  const stage = row.stage as LeadStage;
  return {
    id: row.id,
    name: row.customer.display_name,
    description: row.description,
    town: row.property.city,
    stage,
    ownerId: row.owner_id,
    ownerName: row.owner.display_name,
    nextStep: row.next_step,
    nextStepDue: row.next_step_due,
    overdue: row.next_step_due !== null && isOverdue(row.next_step_due, now),
    wonAt: row.won_at,
    hasJob: row.jobs.length > 0,
  };
}

/** Open leads plus those won this month (the board's Won column), oldest due first; `mine` keeps the person's own. */
export async function listBoardLeads(ctx: ServerCtx, now: Date, timeZone: string, mine: boolean): Promise<LeadCard[]> {
  let query = ctx.supabase
    .from("leads")
    .select(CARD_COLUMNS)
    .neq("stage", "lost")
    .or(`stage.neq.won,won_at.gte.${monthStart(now, timeZone)}`)
    .order("next_step_due", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (mine) query = query.eq("owner_id", ctx.user.id);
  const { data, error } = await query;
  if (error !== null) throw error;
  return data.map((row) => cardOf(row, now));
}

/** Lost leads, newest first, with their reasons (the board's Lost filter). */
export async function listLostLeads(ctx: ServerCtx, now: Date): Promise<(LeadCard & { lostReason: string; lostNote: string | null })[]> {
  // Archived customers' lost leads leave the list (spec 2026-12-10 customer archive): the customer join is inner.
  const { data, error } = await ctx.supabase
    .from("leads")
    .select(`${CARD_COLUMNS}, lost_reason, lost_note, lost_at, archived:customers!leads_customer_id_fkey!inner(archived_at)`)
    .eq("stage", "lost")
    .is("archived.archived_at", null)
    .order("lost_at", { ascending: false })
    .limit(100);
  if (error !== null) throw error;
  return data.map((row) => ({ ...cardOf(row, now), lostReason: row.lost_reason ?? "other", lostNote: row.lost_note }));
}

export type LeadSummary = {
  won: number;
  lost: number;
  topLostReason: string | null;
  bySource: { source: string; count: number }[];
  topReferrer: { name: string; count: number } | null;
};

/** This month in the company's timezone: Won and Lost counts, the top lost reason, sources and the top referrer. */
export async function leadSummary(ctx: ServerCtx, now: Date, timeZone: string): Promise<LeadSummary> {
  const since = monthStart(now, timeZone);
  const [closed, created] = await Promise.all([
    ctx.supabase.from("leads").select("stage, lost_reason").or(`won_at.gte.${since},lost_at.gte.${since}`),
    ctx.supabase
      .from("leads")
      .select("source, referrer:customers!leads_referred_by_customer_id_fkey(display_name)")
      .gte("created_at", since),
  ]);
  if (closed.error !== null) throw closed.error;
  if (created.error !== null) throw created.error;
  const tally = (values: string[]) => {
    const counts = new Map<string, number>();
    for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  };
  const lostReasons = tally(closed.data.flatMap((r) => (r.stage === "lost" && r.lost_reason !== null ? [r.lost_reason] : [])));
  const referrers = tally(created.data.flatMap((r) => (r.referrer === null ? [] : [r.referrer.display_name])));
  return {
    won: closed.data.filter((r) => r.stage === "won").length,
    lost: closed.data.filter((r) => r.stage === "lost").length,
    topLostReason: lostReasons[0]?.[0] ?? null,
    bySource: tally(created.data.map((r) => r.source)).map(([source, count]) => ({ source, count })),
    topReferrer: referrers[0] === undefined ? null : { name: referrers[0][0], count: referrers[0][1] },
  };
}

export type LeadDetail = LeadCard & {
  customer: { id: string; name: string; phone: string | null; email: string | null; archived: boolean };
  property: JobAddressColumns & { id: string; siteLat: number | null; siteLng: number | null; pinned: boolean; pinSource: string | null };
  source: string;
  sourceNote: string | null;
  referrer: string | null;
  lostReason: string | null;
  lostNote: string | null;
  inviteHeld: boolean;
  inviteEmail: string | null;
  jobId: string | null;
  activities: { id: string; kind: string; body: string; at: string; by: string | null }[];
  visits: { id: string; startsAt: string; durationMinutes: number; status: string; notes: string | null }[];
  /** Each photo's original and its small derivative (w400), for thumbnails. */
  photos: { id: string; thumbId: string | null }[];
  otherWork: { kind: "job" | "lead"; id: string; label: string }[];
};

export async function getLead(ctx: ServerCtx, leadId: string, now: Date): Promise<LeadDetail | null> {
  const { supabase } = ctx;
  const lead = await supabase
    .from("leads")
    .select(
      `${CARD_COLUMNS}, customer_id, property_id, source, source_note, lost_reason, lost_note, invite_held_at, invite_email,
       referrer:customers!leads_referred_by_customer_id_fkey(display_name)`,
    )
    .eq("id", leadId)
    .maybeSingle();
  if (lead.error !== null) throw lead.error;
  if (lead.data === null) return null;
  const l = lead.data;
  const [customer, property, activities, visits, photos, job, otherJobs, otherLeads] = await Promise.all([
    supabase.from("customers").select("id, display_name, phone, email, archived_at").eq("id", l.customer_id).single(),
    supabase
      .from("properties")
      .select("id, address_line1, address_line2, city, region, postal_code, site_lat, site_lng, site_pin_source")
      .eq("id", l.property_id)
      .single(),
    supabase.from("lead_activities").select("id, kind, body, created_at, created_by").eq("lead_id", leadId).order("created_at", { ascending: false }),
    supabase.from("site_visits").select("id, starts_at, duration_minutes, status, notes").eq("lead_id", leadId).order("starts_at", { ascending: false }),
    supabase.from("files").select("id, variant, derivative_of").eq("lead_id", leadId).eq("status", "ready").order("created_at"),
    supabase.from("jobs").select("id").eq("lead_id", leadId).maybeSingle(),
    supabase.from("jobs").select("id, name").eq("customer_id", l.customer_id),
    supabase.from("leads").select("id, description").eq("customer_id", l.customer_id).neq("id", leadId).neq("stage", "won"),
  ]);
  for (const result of [customer, property, activities, visits, photos, job, otherJobs, otherLeads]) {
    if (result.error !== null) throw result.error;
  }
  if (customer.data === null || property.data === null) return null;
  const authors = [...new Set((activities.data ?? []).flatMap((a) => (a.created_by === null ? [] : [a.created_by])))];
  const names =
    authors.length === 0 ? { data: [], error: null } : await supabase.from("profiles").select("id, display_name").in("id", authors);
  if (names.error !== null) throw names.error;
  const nameOf = new Map(names.data.map((p) => [p.id, p.display_name]));
  const jobId = job.data?.id ?? null;
  const p = property.data;
  return {
    ...cardOf(l, now),
    customer: {
      id: customer.data.id,
      name: customer.data.display_name,
      phone: customer.data.phone,
      email: customer.data.email,
      archived: customer.data.archived_at !== null,
    },
    property: {
      id: p.id,
      address_line1: p.address_line1,
      address_line2: p.address_line2,
      city: p.city,
      region: p.region,
      postal_code: p.postal_code,
      siteLat: p.site_lat,
      siteLng: p.site_lng,
      pinned: p.site_lat !== null,
      pinSource: p.site_pin_source,
    },
    source: l.source,
    sourceNote: l.source_note,
    referrer: l.referrer?.display_name ?? null,
    lostReason: l.lost_reason,
    lostNote: l.lost_note,
    inviteHeld: l.invite_held_at !== null,
    inviteEmail: l.invite_email,
    jobId,
    activities: (activities.data ?? []).map((a) => ({
      id: a.id,
      kind: a.kind,
      body: a.body,
      at: a.created_at,
      by: a.created_by === null ? null : (nameOf.get(a.created_by) ?? null),
    })),
    visits: (visits.data ?? []).map((v) => ({ id: v.id, startsAt: v.starts_at, durationMinutes: v.duration_minutes, status: v.status, notes: v.notes })),
    photos: (photos.data ?? [])
      .filter((f) => f.derivative_of === null)
      .map((f) => ({ id: f.id, thumbId: (photos.data ?? []).find((d) => d.derivative_of === f.id && d.variant === "w400")?.id ?? null })),
    otherWork: [
      ...(otherJobs.data ?? []).filter((j) => j.id !== jobId).map((j) => ({ kind: "job" as const, id: j.id, label: j.name })),
      ...(otherLeads.data ?? []).map((o) => ({ kind: "lead" as const, id: o.id, label: o.description })),
    ],
  };
}

export type CustomerMatch = { id: string; name: string; phone: string | null; email: string | null; properties: PropertyMatch[] };
export type PropertyMatch = { id: string; line: string; customerId: string | null };

function propertyLine(p: JobAddressColumns): string {
  return [p.address_line1, p.city].filter((part): part is string => part !== null && part !== "").join(", ");
}

/**
 * A value inside a PostgREST `or=(…)` filter, double-quoted with `"` and `\` escaped, so commas, brackets and dots in
 * what someone typed can't break or widen the filter (final review #12).
 */
export function postgrestValue(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/** Customers that may be the caller (spec §7.2): exact phone or email first, then names containing the text; at most 8. */
export async function matchCustomers(ctx: ServerCtx, q: { name: string; phone: string; email: string }): Promise<CustomerMatch[]> {
  const phone = normalizePhone(q.phone);
  const email = normalizeEmail(q.email);
  // % and _ are wildcards in ilike: typed ones are matched as spaces, not as patterns.
  const name = q.name.trim().replace(/[%_]/g, " ").trim();
  const filters = [
    ...(phone === null ? [] : [`phone.eq.${phone}`]),
    ...(email === null ? [] : [`email.eq.${postgrestValue(email)}`]),
    ...(name.length >= 2 ? [`display_name.ilike.${postgrestValue(`%${name}%`)}`] : []),
  ];
  if (filters.length === 0) return [];
  const { data, error } = await ctx.supabase
    .from("customers")
    .select("id, display_name, phone, email, properties(id, address_line1, address_line2, city, region, postal_code, customer_id)")
    .or(filters.join(","))
    // Archived customers are off the lists until they are restored (spec 2026-12-10 customer archive).
    .is("archived_at", null)
    .limit(8);
  if (error !== null) throw error;
  const exact = (c: { phone: string | null; email: string | null }) => (phone !== null && c.phone === phone) || (email !== null && c.email === email);
  return data
    .sort((a, b) => Number(exact(b)) - Number(exact(a)) || a.display_name.localeCompare(b.display_name))
    .map((c) => ({
      id: c.id,
      name: c.display_name,
      phone: c.phone,
      email: c.email,
      properties: c.properties.map((p) => ({ id: p.id, line: propertyLine(p), customerId: p.customer_id })),
    }));
}

/** A property already at this address (same lookup line), if any. */
export async function matchProperty(ctx: ServerCtx, site: JobAddressColumns): Promise<(PropertyMatch & { customerName: string | null }) | null> {
  const key = addressKey(site);
  if (key === "") return null;
  const { data, error } = await ctx.supabase
    .from("properties")
    .select("id, address_line1, address_line2, city, region, postal_code, customer_id, customer:customers(display_name)")
    .eq("address_key", key)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error !== null) throw error;
  if (data === null) return null;
  return { id: data.id, line: propertyLine(data), customerId: data.customer_id, customerName: data.customer?.display_name ?? null };
}

/** Active owner and office people, who can own a lead. */
export async function ownerChoices(ctx: ServerCtx): Promise<{ id: string; name: string }[]> {
  const { data, error } = await ctx.supabase
    .from("profiles")
    .select("id, display_name")
    .in("role", ["owner", "office"])
    .eq("status", "active")
    .order("display_name");
  if (error !== null) throw error;
  return data.map((p) => ({ id: p.id, name: p.display_name }));
}

export type VisitRow = {
  id: string;
  leadId: string;
  startsAt: string;
  name: string;
  description: string;
  phone: string | null;
  address: JobAddressColumns;
  notes: string | null;
};

const VISIT_COLUMNS =
  "id, lead_id, starts_at, notes, lead:leads!inner(owner_id, description, customer:customers!leads_customer_id_fkey(display_name, phone), property:properties(address_line1, address_line2, city, region, postal_code))";

/** Scheduled visits from `fromIso` on, oldest first; only the visits on `ownerId`'s leads when given. */
async function scheduledVisits(ctx: ServerCtx, fromIso: string, ownerId: string | null): Promise<VisitRow[]> {
  let query = ctx.supabase.from("site_visits").select(VISIT_COLUMNS).eq("status", "scheduled").gte("starts_at", fromIso);
  if (ownerId !== null) query = query.eq("lead.owner_id", ownerId);
  const { data, error } = await query.order("starts_at").limit(200);
  if (error !== null) throw error;
  return data.map((v) => ({
    id: v.id,
    leadId: v.lead_id,
    startsAt: v.starts_at,
    name: v.lead.customer.display_name,
    description: v.lead.description,
    phone: v.lead.customer.phone,
    address: v.lead.property,
    notes: v.notes,
  }));
}

/** The start of today in the company's timezone, as an instant. */
function startOfToday(now: Date, timeZone: string): string {
  return localInputToInstant(`${todayIn(now, timeZone)}T00:00`, timeZone) ?? now.toISOString();
}

/** Scheduled visits from the start of today (company timezone): today's, then the rest (spec §7.6). */
export async function siteVisits(ctx: ServerCtx, now: Date, timeZone: string): Promise<{ today: VisitRow[]; upcoming: VisitRow[] }> {
  const rows = await scheduledVisits(ctx, startOfToday(now, timeZone), null);
  // Compared as times: the database writes "+00:00" where the app writes "Z".
  const end = Date.parse(endOfToday(now, timeZone));
  return { today: rows.filter((r) => Date.parse(r.startsAt) < end), upcoming: rows.filter((r) => Date.parse(r.startsAt) >= end) };
}

/** A day and a half: wider than any timezone's "today", so the lookups can start before the timezone is known. */
const DAY_AND_A_HALF_MS = 36 * 3_600_000;

/**
 * The phone home's lead panels (mockup Main): the person's own next steps due by the end of today, overdue first,
 * and today's visits on their leads ("for you", Chris), plus every open lead per stage and every overdue next step.
 * The company's timezone is read alongside the lookups, not before them (deep review: one round trip fewer); the
 * lookups take a wider window and are narrowed to today once the timezone is known.
 */
export async function leadsHome(
  ctx: ServerCtx,
  now: Date,
): Promise<{
  timeZone: string;
  nextSteps: LeadCard[];
  visitsToday: VisitRow[];
  counts: { stage: LeadStage; count: number }[];
  overdue: number;
}> {
  const [company, due, visits, open] = await Promise.all([
    getCompanyPublic(ctx.supabase),
    ctx.supabase
      .from("leads")
      .select(CARD_COLUMNS)
      .not("stage", "in", "(won,lost)")
      .eq("owner_id", ctx.user.id)
      .lt("next_step_due", new Date(now.getTime() + DAY_AND_A_HALF_MS).toISOString())
      .order("next_step_due"),
    scheduledVisits(ctx, new Date(now.getTime() - DAY_AND_A_HALF_MS).toISOString(), ctx.user.id),
    ctx.supabase.from("leads").select("stage, next_step_due").not("stage", "in", "(won,lost)"),
  ]);
  if (due.error !== null) throw due.error;
  if (open.error !== null) throw open.error;
  const timeZone = company?.timezone ?? "America/New_York";
  // Compared as times: the database writes "+00:00" where the app writes "Z".
  const start = Date.parse(startOfToday(now, timeZone));
  const end = Date.parse(endOfToday(now, timeZone));
  const counts = leadCounts(open.data, now);
  return {
    timeZone,
    nextSteps: due.data.filter((row) => row.next_step_due !== null && Date.parse(row.next_step_due) < end).map((row) => cardOf(row, now)),
    visitsToday: visits.filter((v) => Date.parse(v.startsAt) >= start && Date.parse(v.startsAt) < end),
    counts: counts.byStage,
    overdue: counts.overdue,
  };
}

// ───────────────────────── Customers: archive and delete (spec 2026-12-10-customer-archive-delete-design.md) ─────────────────────────

const CUSTOMER_GONE = "That customer no longer exists. Reload the page.";

/** Like refused(), with the customer named when it is the customer that is gone. */
function customerRefused(error: { code: string; message: string } | null): void {
  if (error === null) return;
  const failure = leadErrorFor(error);
  throw failure.kind === "not_found" ? new LeadActionError("not_found", CUSTOMER_GONE) : failure;
}

export const confirmNameSchema = z.object({ confirmName: trimmed(120).refine((v) => v !== "", { error: "Type the customer's name." }) });
export const customerIdSchema = z.object({ customerId: z.uuid() });

/** Takes a customer off the lists (archive_customer, 0031): owner and office; refused while they have an open lead. */
export async function archiveCustomer(ctx: ServerCtx, customerId: string): Promise<void> {
  customerRefused((await ctx.supabase.rpc("archive_customer", { p_customer: customerId })).error);
  const check = await ctx.supabase.from("customers").select("archived_at").eq("id", customerId).maybeSingle();
  if (check.error !== null) throw check.error;
  if (check.data === null || check.data.archived_at === null) throw new LeadActionError("refused", "Nothing was saved. Try again.");
}

/** Puts an archived customer back on the lists (restore_customer, 0031). */
export async function restoreCustomer(ctx: ServerCtx, customerId: string): Promise<void> {
  customerRefused((await ctx.supabase.rpc("restore_customer", { p_customer: customerId })).error);
  const check = await ctx.supabase.from("customers").select("archived_at").eq("id", customerId).maybeSingle();
  if (check.error !== null) throw check.error;
  if (check.data === null || check.data.archived_at !== null) throw new LeadActionError("refused", "Nothing was saved. Try again.");
}

/**
 * Deletes a customer for good (delete_customer, 0031): owner only, the typed name must match. The database removes
 * every record and wipes the audit history; then the stored photos are removed here. Returns how many stored photos
 * couldn't be removed (logged with their paths), so the screen can say so.
 */
export async function deleteCustomer(ctx: ServerCtx, admin: AppSupabaseClient, customerId: string, confirmName: string): Promise<{ photosLeft: number }> {
  const { data, error } = await ctx.supabase.rpc("delete_customer", { p_customer: customerId, p_confirm_name: confirmName });
  customerRefused(error);
  const gone = await ctx.supabase.from("customers").select("id").eq("id", customerId).maybeSingle();
  if (gone.error !== null) throw gone.error;
  if (gone.data !== null) throw new LeadActionError("refused", "Nothing was deleted. Try again.");
  const paths = data ?? [];
  if (paths.length === 0) return { photosLeft: 0 };
  const removed = await admin.storage.from("private-files").remove(paths);
  if (removed.error !== null) {
    console.error(`Customer ${customerId} deleted; stored photos not removed: ${paths.join(", ")} (${removed.error.message})`);
    return { photosLeft: paths.length };
  }
  return { photosLeft: 0 };
}

export type ArchivedCustomer = { id: string; name: string; phone: string | null; email: string | null; archivedAt: string };

/** Archived customers, most recently archived first (the board's Archived filter). */
export async function listArchivedCustomers(ctx: ServerCtx): Promise<ArchivedCustomer[]> {
  const { data, error } = await ctx.supabase
    .from("customers")
    .select("id, display_name, phone, email, archived_at")
    .not("archived_at", "is", null)
    .order("archived_at", { ascending: false })
    .limit(200);
  if (error !== null) throw error;
  // The filter above leaves only archived customers (the generated types narrow archived_at accordingly).
  return data.map((c) => ({ id: c.id, name: c.display_name, phone: c.phone, email: c.email, archivedAt: c.archived_at }));
}

export type LeadSettings = LeadSettingsInput;

export async function getLeadSettings(ctx: ServerCtx): Promise<LeadSettings> {
  const { data, error } = await ctx.supabase
    .from("company_lead_settings")
    .select("wait_new, wait_contacted, wait_site_visit, wait_estimating, wait_proposal_sent, proposal_nudge_days, proposal_price_view, proposal_expiry_days, homeowner_messages_enabled")
    .single();
  if (error !== null) throw error;
  // The column's check (0038) allows only the two views; anything else is a broken row, not a choice.
  const view = PRICE_VIEWS.find((v) => v === data.proposal_price_view);
  if (view === undefined) throw new Error(`company_lead_settings.proposal_price_view is ${data.proposal_price_view}`);
  return { ...data, proposal_price_view: view };
}

/** A held homeowner invite that could not be sent: from a won lead (0026) or a job made on New projects (0042). */
export type HeldInviteFailure = { leadId: string | null; jobId: string | null; name: string; message: string };

/** Sends one held homeowner invite (0026) with a fresh token; true when an invitation was made. */
export async function releaseHeldInvite(ctx: ServerCtx, leadId: string): Promise<boolean> {
  const result = await ctx.supabase.rpc("release_held_invite", { p_lead: leadId, p_token: createInvitationToken().token });
  refused(result.error);
  return result.data !== null;
}

/**
 * Sends every held homeowner invite, each on its own (final review #4): one refusal (an email that already belongs to
 * someone else's account) never stops the rest, and is reported by lead.
 */
export async function releaseHeldInvites(ctx: ServerCtx): Promise<{ released: number; failed: HeldInviteFailure[] }> {
  const held = await ctx.supabase
    .from("leads")
    .select("id, customer:customers!leads_customer_id_fkey(display_name)")
    .not("invite_held_at", "is", null);
  if (held.error !== null) throw held.error;
  let released = 0;
  const failed: HeldInviteFailure[] = [];
  for (const lead of held.data) {
    try {
      if (await releaseHeldInvite(ctx, lead.id)) released += 1;
    } catch (error) {
      if (!(error instanceof LeadActionError)) throw error;
      failed.push({ leadId: lead.id, jobId: null, name: lead.customer.display_name, message: error.message });
    }
  }
  // Jobs made on New projects while homeowner email was off hold their own invite (0042).
  const heldJobs = await ctx.supabase.from("jobs").select("id, name, customer:customers(display_name)").not("invite_held_at", "is", null);
  if (heldJobs.error !== null) throw heldJobs.error;
  for (const job of heldJobs.data) {
    try {
      if (await sendJobInvite(ctx, job.id)) released += 1;
    } catch (error) {
      if (!(error instanceof JobActionError)) throw error;
      failed.push({ leadId: null, jobId: job.id, name: job.customer?.display_name ?? job.name, message: error.message });
    }
  }
  return { released, failed };
}

/**
 * Saves Settings · Leads, reading the row back. While homeowner messages are on, every save also sends any invites
 * still held (not only on the switch from off to on), so one that failed before is tried again.
 */
export async function saveLeadSettings(ctx: ServerCtx, input: LeadSettingsInput): Promise<{ released: number; failed: HeldInviteFailure[] }> {
  const { data, error } = await ctx.supabase
    .from("company_lead_settings")
    .update({ ...input, updated_by: ctx.user.id })
    .eq("id", true)
    .select("id");
  if (error !== null) throw leadErrorFor(error);
  if (data.length !== 1) throw new LeadActionError("refused", "Nothing was saved. Try again.");
  if (!input.homeowner_messages_enabled) return { released: 0, failed: [] };
  return releaseHeldInvites(ctx);
}
