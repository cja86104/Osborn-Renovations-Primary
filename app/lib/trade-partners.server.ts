import type { ServerCtx } from "~/lib/auth/session.server";
import { isTradePartnerStatus, type TradePartnerStatus } from "~/lib/trade-partners";

/** A change the database refused or that saved nothing, with what people see. */
export class TradePartnerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TradePartnerError";
  }
}

export type TradePartnerPerson = { userId: string; displayName: string; email: string | null; userStatus: "active" | "disabled" };

export type TradePartner = {
  id: string;
  name: string;
  trade: string | null;
  status: TradePartnerStatus;
  people: TradePartnerPerson[];
  jobs: { id: string; name: string }[];
};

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
  const companies = await supabase.from("sub_companies").select("id, name, trade, status").eq("status", status).order("name");
  if (companies.error !== null) throw companies.error;
  const ids = companies.data.map((c) => c.id);
  if (ids.length === 0) return [];
  const [people, memberships] = await Promise.all([
    supabase.from("profiles").select("id, display_name, status, sub_company_id").in("sub_company_id", ids).order("display_name"),
    supabase.from("job_members").select("job_id, sub_company_id").in("sub_company_id", ids).is("removed_at", null),
  ]);
  if (people.error !== null) throw people.error;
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

/** Adds a company (0018 notifies the other owners and office). */
export async function addTradePartner(ctx: ServerCtx, input: { name: string; trade: string | null }): Promise<{ id: string }> {
  const { data, error } = await ctx.supabase.from("sub_companies").insert(input).select("id");
  if (error !== null) throw new Error(error.message);
  const created = data[0];
  if (created === undefined) throw new TradePartnerError("Nothing was saved. Try again.");
  return created;
}

/** Remove, add back, or mark a company "not on a project"; the change is read back before it counts. */
export async function setTradePartnerStatus(ctx: ServerCtx, id: string, status: TradePartnerStatus): Promise<void> {
  const { data, error } = await ctx.supabase.from("sub_companies").update({ status }).eq("id", id).select("id, status");
  if (error !== null) throw new Error(error.message);
  if (data.length === 0 || data[0]?.status !== status) throw new TradePartnerError("Nothing was saved. Try again.");
}
