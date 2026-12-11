// Lead fixtures for integration and browser tests in the shared Osborn Testing installation (Phase 2). Fixtures are
// written with the secret key (no signed-in person, so nobody is notified); everything is removed by disposeLeads.
import { adminClient } from "./clients";

const createdLeads: string[] = [];

/** Records a lead a test created through the app, so disposeLeads removes it with its customer, house and job. */
export function trackLead(id: string): void {
  createdLeads.push(id);
}

export type LeadFixture = {
  name: string;
  ownerId: string;
  description?: string;
  stage?: "new" | "contacted" | "site_visit" | "estimating" | "proposal_sent";
  nextStep?: string;
  /** ISO instant; past for an overdue lead. */
  nextStepDue?: string;
  phone?: string;
  email?: string | null;
  address?: { address_line1: string; city: string; region?: string; postal_code?: string; site_lat?: number; site_lng?: number };
};

export async function createLeadFixture(input: LeadFixture): Promise<{ leadId: string; customerId: string; propertyId: string }> {
  const admin = adminClient();
  const customer = await admin
    .from("customers")
    .insert({ display_name: input.name, phone: input.phone ?? "7175550148", email: input.email ?? null })
    .select("id")
    .single();
  if (customer.error !== null) throw new Error(`lead fixture customer: ${customer.error.message}`);
  const address = input.address ?? { address_line1: "14 Pine St", city: "Carlisle", region: "PA", postal_code: "17013" };
  const pinned = address.site_lat !== undefined && address.site_lng !== undefined;
  const property = await admin
    .from("properties")
    .insert({ customer_id: customer.data.id, ...address, ...(pinned ? { site_pin_source: "address" } : {}) })
    .select("id")
    .single();
  if (property.error !== null) throw new Error(`lead fixture property: ${property.error.message}`);
  const lead = await admin
    .from("leads")
    .insert({
      customer_id: customer.data.id,
      property_id: property.data.id,
      description: input.description ?? "Kitchen remodel",
      stage: input.stage ?? "new",
      owner_id: input.ownerId,
      source: "repeat_customer",
      next_step: input.nextStep ?? "Call back",
      next_step_due: input.nextStepDue ?? new Date(Date.now() + 3 * 86_400_000).toISOString(),
    })
    .select("id")
    .single();
  if (lead.error !== null) throw new Error(`lead fixture: ${lead.error.message}`);
  createdLeads.push(lead.data.id);
  return { leadId: lead.data.id, customerId: customer.data.id, propertyId: property.data.id };
}

/**
 * Removes every tracked lead with its activity, visits, photos' records, notifications, the job it was won into, the
 * invitations and queued email for that job, its house and its customer. Every step runs; failures are reported together.
 */
export async function disposeLeads(): Promise<void> {
  const ids = createdLeads.splice(0);
  if (ids.length === 0) return;
  const admin = adminClient();
  const failures: string[] = [];
  const step = async (name: string, run: () => PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await run();
    if (error !== null) failures.push(`${name}: ${error.message}`);
  };
  const leads = await admin.from("leads").select("customer_id, property_id, invite_email").in("id", ids);
  if (leads.error !== null) failures.push(`read leads: ${leads.error.message}`);
  const jobs = await admin.from("jobs").select("id").in("lead_id", ids);
  if (jobs.error !== null) failures.push(`read jobs: ${jobs.error.message}`);
  const jobIds = (jobs.data ?? []).map((j) => j.id);
  const files = await admin.from("files").select("path").in("lead_id", ids);
  if (files.error !== null) failures.push(`read files: ${files.error.message}`);
  const paths = (files.data ?? []).map((f) => f.path);
  if (paths.length > 0) {
    const removed = await admin.storage.from("private-files").remove(paths);
    if (removed.error !== null) failures.push(`photo objects: ${removed.error.message}`);
  }
  const emails = (leads.data ?? []).flatMap((l) => (l.invite_email === null ? [] : [l.invite_email]));
  if (emails.length > 0) await step("queued email", () => admin.from("outbound_operations").delete().in("recipient", emails));
  if (jobIds.length > 0) {
    await step("invitations", () => admin.from("invitations").delete().in("job_id", jobIds));
    await step("job notifications", () => admin.from("notifications").delete().in("entity_id", jobIds));
  }
  await step("lead notifications", () => admin.from("notifications").delete().in("entity_id", ids));
  await step("photo derivatives", () => admin.from("files").delete().in("lead_id", ids).not("derivative_of", "is", null));
  await step("photos", () => admin.from("files").delete().in("lead_id", ids));
  if (jobIds.length > 0) await step("jobs", () => admin.from("jobs").delete().in("id", jobIds));
  await step("activity", () => admin.from("lead_activities").delete().in("lead_id", ids));
  await step("visits", () => admin.from("site_visits").delete().in("lead_id", ids));
  await step("leads", () => admin.from("leads").delete().in("id", ids));
  const properties = [...new Set((leads.data ?? []).map((l) => l.property_id))];
  const customers = [...new Set((leads.data ?? []).map((l) => l.customer_id))];
  if (properties.length > 0) await step("properties", () => admin.from("properties").delete().in("id", properties));
  if (customers.length > 0) await step("customers", () => admin.from("customers").delete().in("id", customers));
  if (failures.length > 0) throw new Error(`Lead cleanup failed:\n${failures.join("\n")}`);
}
