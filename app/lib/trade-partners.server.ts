import { z } from "zod";
import type { ServerCtx } from "~/lib/auth/session.server";
import type { JobAddressColumns } from "~/lib/job-site";
import { charCount } from "~/lib/jobs";
import { normalizeEmail, normalizePhone } from "~/lib/leads";
import { isTradePartnerStatus, type TradePartnerStatus } from "~/lib/trade-partners";

/** A change the database refused or that saved nothing, with what people see. */
export class TradePartnerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TradePartnerError";
  }
}

export type TradePartnerPerson = { userId: string; displayName: string; email: string | null; userStatus: "active" | "disabled" };

/** Optional text: CRLF made LF, trimmed, blank → null, at most `max` characters as Postgres counts them (0034). */
function optionalText(max: number, tooLong: string) {
  return z
    .string()
    .optional()
    .transform((value) => {
      const trimmed = (value ?? "").replace(/\r\n?/g, "\n").trim();
      return trimmed === "" ? null : trimmed;
    })
    .refine((value) => value === null || charCount(value) <= max, { error: tooLong });
}

/**
 * Add company and Edit company (spec 2026-12-14): name and trade as before, the main contact, phone (stored as its 10
 * digits, as customers' phones), email (lowercased), the address and office notes. Blanks are null.
 */
export const tradePartnerDetailsSchema = z
  .object({
    name: z.string().trim().min(1, { error: "Give the company a name." }).max(160, { error: "Use 160 characters or fewer." }),
    trade: optionalText(80, "Use 80 characters or fewer for the trade."),
    contactName: optionalText(120, "Main contact: use 120 characters or fewer."),
    phone: optionalText(40, "Use a 10-digit phone number.").transform((value, ctx) => {
      if (value === null) return null;
      const digits = normalizePhone(value);
      if (digits === null) {
        ctx.addIssue({ code: "custom", message: "Use a 10-digit phone number." });
        return z.NEVER;
      }
      return digits;
    }),
    email: optionalText(254, "Check the email address.").transform((value, ctx) => {
      if (value === null) return null;
      const email = normalizeEmail(value);
      if (email === null) {
        ctx.addIssue({ code: "custom", message: "Check the email address." });
        return z.NEVER;
      }
      return email;
    }),
    address_line1: optionalText(120, "Street address: use 120 characters or fewer."),
    address_line2: optionalText(120, "Unit or suite: use 120 characters or fewer."),
    city: optionalText(120, "City or town: use 120 characters or fewer."),
    region: optionalText(120, "State: use 120 characters or fewer."),
    postal_code: optionalText(20, "ZIP: use 20 characters or fewer."),
    notes: optionalText(2000, "Office notes: use 2,000 characters or fewer."),
  })
  .transform(({ address_line1, address_line2, city, region, postal_code, ...rest }) => ({
    ...rest,
    address: { address_line1, address_line2, city, region, postal_code } satisfies JobAddressColumns,
  }));

export type TradePartnerDetails = z.output<typeof tradePartnerDetailsSchema>;

export type TradePartner = {
  id: string;
  name: string;
  trade: string | null;
  status: TradePartnerStatus;
  contactName: string | null;
  /** Ten digits (0034); format with formatPhone. */
  phone: string | null;
  email: string | null;
  address: JobAddressColumns;
  /** Office notes: owner and office only (0034). */
  notes: string | null;
  people: TradePartnerPerson[];
  jobs: { id: string; name: string }[];
};

const ADDRESS_COLUMNS = "address_line1, address_line2, city, region, postal_code";

/** How many companies each filter holds, for the filter labels. */
export async function tradePartnerCounts(ctx: ServerCtx): Promise<Record<TradePartnerStatus, number>> {
  const { data, error } = await ctx.supabase.from("sub_companies").select("status");
  if (error !== null) throw error;
  const counts: Record<TradePartnerStatus, number> = { active: 0, inactive: 0, removed: 0 };
  for (const row of data) if (isTradePartnerStatus(row.status)) counts[row.status] += 1;
  return counts;
}

/** Companies with this status, their people (with email) and the jobs they are on now. */
export async function listTradePartners(ctx: ServerCtx, status: TradePartnerStatus): Promise<TradePartner[]> {
  const { supabase } = ctx;
  const companies = await supabase
    .from("sub_companies")
    .select(`id, name, trade, status, contact_name, phone, email, ${ADDRESS_COLUMNS}`)
    .eq("status", status)
    .order("name");
  if (companies.error !== null) throw companies.error;
  const ids = companies.data.map((c) => c.id);
  if (ids.length === 0) return [];
  const [people, memberships, notes] = await Promise.all([
    supabase.from("profiles").select("id, display_name, status, sub_company_id").in("sub_company_id", ids).order("display_name"),
    supabase.from("job_members").select("job_id, sub_company_id").in("sub_company_id", ids).is("removed_at", null),
    supabase.from("sub_company_notes").select("sub_company_id, body").in("sub_company_id", ids),
  ]);
  if (people.error !== null) throw people.error;
  if (notes.error !== null) throw notes.error;
  const notesOf = new Map(notes.data.map((n) => [n.sub_company_id, n.body]));
  if (memberships.error !== null) throw memberships.error;
  const personIds = people.data.map((p) => p.id);
  const jobIds = [...new Set(memberships.data.map((m) => m.job_id))];
  const [contacts, jobs] = await Promise.all([
    personIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : supabase.from("profile_contacts").select("profile_id, email").in("profile_id", personIds),
    jobIds.length === 0 ? Promise.resolve({ data: [], error: null }) : supabase.from("jobs").select("id, name").in("id", jobIds).order("name"),
  ]);
  if (contacts.error !== null) throw contacts.error;
  if (jobs.error !== null) throw jobs.error;
  const emailOf = new Map(contacts.data.map((c) => [c.profile_id, c.email]));
  const jobName = new Map(jobs.data.map((j) => [j.id, j.name]));

  return companies.data.flatMap((c) => {
    if (!isTradePartnerStatus(c.status)) return [];
    const jobIdsHere = [...new Set(memberships.data.filter((m) => m.sub_company_id === c.id).map((m) => m.job_id))];
    return [
      {
        id: c.id,
        name: c.name,
        trade: c.trade,
        status: c.status,
        contactName: c.contact_name,
        phone: c.phone,
        email: c.email,
        address: {
          address_line1: c.address_line1,
          address_line2: c.address_line2,
          city: c.city,
          region: c.region,
          postal_code: c.postal_code,
        },
        notes: notesOf.get(c.id) ?? null,
        people: people.data
          .filter((p) => p.sub_company_id === c.id)
          .map((p) => ({ userId: p.id, displayName: p.display_name, email: emailOf.get(p.id) ?? null, userStatus: p.status })),
        jobs: jobIdsHere
          .map((id) => ({ id, name: jobName.get(id) ?? "" }))
          .filter((j) => j.name !== "")
          .sort((a, b) => a.name.localeCompare(b.name)),
      },
    ];
  });
}

/**
 * Adds (id null) or edits a company with its details and office notes in one transaction (save_trade_partner, 0034;
 * adding still notifies the other owners and office, 0018), then reads the row and the notes back: success only when
 * the database holds what was sent.
 */
async function saveTradePartner(ctx: ServerCtx, id: string | null, input: TradePartnerDetails): Promise<string> {
  const { data, error } = await ctx.supabase.rpc("save_trade_partner", {
    p_company: id ?? undefined,
    p_name: input.name,
    p_trade: input.trade ?? undefined,
    p_details: { contact_name: input.contactName, phone: input.phone, email: input.email, ...input.address },
    p_notes: input.notes ?? undefined,
  });
  if (error !== null) {
    if (error.code === "42501") throw new TradePartnerError("Only owner or office can change trade partners.");
    if (error.code === "P0002") throw new TradePartnerError("That company is gone. Reload the page.");
    // A value the form's checks let through but a column check refuses (23514), or text Postgres can't store such as
    // a pasted NUL (22P05): say so in the form, not as an error page (review M7).
    if (error.code === "23514" || error.code === "22P05") throw new TradePartnerError("Check the form: something in it can't be saved.");
    throw new Error(error.message);
  }
  if (typeof data !== "string") throw new TradePartnerError("Nothing was saved. Try again.");
  const [row, notes] = await Promise.all([
    ctx.supabase.from("sub_companies").select(`name, trade, contact_name, phone, email, ${ADDRESS_COLUMNS}`).eq("id", data).maybeSingle(),
    ctx.supabase.from("sub_company_notes").select("body").eq("sub_company_id", data).maybeSingle(),
  ]);
  if (row.error !== null) throw row.error;
  if (notes.error !== null) throw notes.error;
  const saved = row.data;
  const a = input.address;
  if (
    saved === null ||
    saved.name !== input.name ||
    saved.trade !== input.trade ||
    saved.contact_name !== input.contactName ||
    saved.phone !== input.phone ||
    saved.email !== input.email ||
    saved.address_line1 !== a.address_line1 ||
    saved.address_line2 !== a.address_line2 ||
    saved.city !== a.city ||
    saved.region !== a.region ||
    saved.postal_code !== a.postal_code ||
    (notes.data?.body ?? null) !== input.notes
  )
    throw new TradePartnerError("Nothing was saved. Try again.");
  return data;
}

/** Adds a company with its details and office notes. */
export async function addTradePartner(ctx: ServerCtx, input: TradePartnerDetails): Promise<{ id: string }> {
  return { id: await saveTradePartner(ctx, null, input) };
}

/** Edits a company's name, trade, details and office notes; its status is left alone. */
export async function updateTradePartner(ctx: ServerCtx, id: string, input: TradePartnerDetails): Promise<void> {
  await saveTradePartner(ctx, id, input);
}

/** Remove, add back, or mark a company "not on a project"; the change is read back before it counts. */
export async function setTradePartnerStatus(ctx: ServerCtx, id: string, status: TradePartnerStatus): Promise<void> {
  const { data, error } = await ctx.supabase.from("sub_companies").update({ status }).eq("id", id).select("id, status");
  if (error !== null) throw new Error(error.message);
  if (data.length === 0 || data[0]?.status !== status) throw new TradePartnerError("Nothing was saved. Try again.");
}
