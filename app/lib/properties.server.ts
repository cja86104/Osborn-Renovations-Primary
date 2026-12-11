import type { ServerCtx } from "~/lib/auth/session.server";
import type { JobSite, PinSource } from "~/lib/job-site";

/** A property's address and pin as saved, with how the pin was set (0021, on properties since 0024). */
export type PropertySite = JobSite & { site_pin_source: PinSource | null };

/** How many other jobs and leads share a property, so the job form can say that they change too (spec §9a). */
export async function propertyShareCount(ctx: ServerCtx, propertyId: string, exceptJobId: string): Promise<number> {
  const [jobs, leads] = await Promise.all([
    ctx.supabase.from("jobs").select("id", { count: "exact", head: true }).eq("property_id", propertyId).neq("id", exceptJobId),
    // A won lead is the same work as its job, so it is not counted again.
    ctx.supabase.from("leads").select("id", { count: "exact", head: true }).eq("property_id", propertyId).neq("stage", "won"),
  ]);
  if (jobs.error !== null) throw jobs.error;
  if (leads.error !== null) throw leads.error;
  return (jobs.count ?? 0) + (leads.count ?? 0);
}
