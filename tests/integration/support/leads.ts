// Lead fixtures for integration and browser tests in the shared Osborn Testing installation (Phase 2). Fixtures are
// written with the secret key (no signed-in person, so nobody is notified); everything is removed by disposeLeads.
import { createHash, randomUUID } from "node:crypto";
import { adminClient } from "./clients";
import { removeContractsOfJobs } from "./contracts";
import { createIdentity, signInAs, type TestIdentity } from "./identities";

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
  address?: {
    address_line1: string;
    city: string;
    region?: string;
    postal_code?: string;
    site_lat?: number;
    site_lng?: number;
  };
};

export async function createLeadFixture(
  input: LeadFixture,
): Promise<{ leadId: string; customerId: string; propertyId: string }> {
  const admin = adminClient();
  const customer = await admin
    .from("customers")
    .insert({
      display_name: input.name,
      phone: input.phone ?? "7175550148",
      email: input.email ?? null,
    })
    .select("id")
    .single();
  if (customer.error !== null)
    throw new Error(`lead fixture customer: ${customer.error.message}`);
  const address = input.address ?? {
    address_line1: "14 Pine St",
    city: "Carlisle",
    region: "PA",
    postal_code: "17013",
  };
  const pinned =
    address.site_lat !== undefined && address.site_lng !== undefined;
  const property = await admin
    .from("properties")
    .insert({
      customer_id: customer.data.id,
      ...address,
      ...(pinned ? { site_pin_source: "address" } : {}),
    })
    .select("id")
    .single();
  if (property.error !== null)
    throw new Error(`lead fixture property: ${property.error.message}`);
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
      next_step_due:
        input.nextStepDue ??
        new Date(Date.now() + 3 * 86_400_000).toISOString(),
    })
    .select("id")
    .single();
  if (lead.error !== null)
    throw new Error(`lead fixture: ${lead.error.message}`);
  createdLeads.push(lead.data.id);
  return {
    leadId: lead.data.id,
    customerId: customer.data.id,
    propertyId: property.data.id,
  };
}

/**
 * Removes every tracked lead with its activity, visits, photos' records, notifications, the job it was won into, the
 * invitations and queued email for that job, its house and its customer. Every step runs; failures are reported together.
 *
 * A lead with an estimate (Phase 3A) can't be deleted row by row: its estimate holds the lead, and saved versions
 * refuse any change except through delete_customer (0035). So once the job is gone, an owner session deletes that
 * lead's customer with delete_customer, which removes the leads, estimates, versions, notifications and queued email
 * about them. `owner` is that session's identity; without one, an owner identity is made for it (disposeIdentities
 * removes it later).
 */
export async function disposeLeads(owner?: TestIdentity): Promise<void> {
  const ids = createdLeads.splice(0);
  if (ids.length === 0) return;
  const admin = adminClient();
  const failures: string[] = [];
  const step = async (
    name: string,
    run: () => PromiseLike<{ error: { message: string } | null }>,
  ) => {
    const { error } = await run();
    if (error !== null) failures.push(`${name}: ${error.message}`);
  };
  const leads = await admin
    .from("leads")
    .select("customer_id, property_id, invite_email")
    .in("id", ids);
  if (leads.error !== null) failures.push(`read leads: ${leads.error.message}`);
  const jobs = await admin.from("jobs").select("id").in("lead_id", ids);
  if (jobs.error !== null) failures.push(`read jobs: ${jobs.error.message}`);
  const jobIds = (jobs.data ?? []).map((j) => j.id);
  const files = await admin.from("files").select("path").in("lead_id", ids);
  if (files.error !== null) failures.push(`read files: ${files.error.message}`);
  const paths = (files.data ?? []).map((f) => f.path);
  if (paths.length > 0) {
    const removed = await admin.storage.from("private-files").remove(paths);
    if (removed.error !== null)
      failures.push(`photo objects: ${removed.error.message}`);
  }
  const emails = (leads.data ?? []).flatMap((l) =>
    l.invite_email === null ? [] : [l.invite_email],
  );
  if (emails.length > 0)
    await step("queued email", () =>
      admin.from("outbound_operations").delete().in("recipient", emails),
    );
  // A job holds its contract (0044), so the contract goes first.
  try {
    await removeContractsOfJobs(jobIds);
  } catch (e) {
    failures.push(`contracts: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (jobIds.length > 0) {
    await step("invitations", () =>
      admin.from("invitations").delete().in("job_id", jobIds),
    );
    await step("job notifications", () =>
      admin.from("notifications").delete().in("entity_id", jobIds),
    );
  }
  await step("lead notifications", () =>
    admin.from("notifications").delete().in("entity_id", ids),
  );
  await step("photo derivatives", () =>
    admin
      .from("files")
      .delete()
      .in("lead_id", ids)
      .not("derivative_of", "is", null),
  );
  await step("photos", () => admin.from("files").delete().in("lead_id", ids));
  if (jobIds.length > 0) {
    // Files Win moved onto the job that carry no lead: a sent proposal's PDF (0038). Its proposal keeps no link
    // (pdf_file_id is set null), and delete_customer below removes the proposal itself.
    const jobFiles = await admin
      .from("files")
      .select("path")
      .in("job_id", jobIds);
    if (jobFiles.error !== null)
      failures.push(`read job files: ${jobFiles.error.message}`);
    const jobPaths = (jobFiles.data ?? []).map((f) => f.path);
    if (jobPaths.length > 0) {
      const removed = await admin.storage.from("private-files").remove(jobPaths);
      if (removed.error !== null)
        failures.push(`job file objects: ${removed.error.message}`);
    }
    await step("job file derivatives", () =>
      admin
        .from("files")
        .delete()
        .in("job_id", jobIds)
        .not("derivative_of", "is", null),
    );
    await step("job files", () => admin.from("files").delete().in("job_id", jobIds));
    await step("jobs", () => admin.from("jobs").delete().in("id", jobIds));
  }
  const estimates = await admin
    .from("estimates")
    .select("lead_id")
    .in("lead_id", ids);
  if (estimates.error !== null)
    failures.push(`read estimates: ${estimates.error.message}`);
  const estimateLeads = new Set((estimates.data ?? []).map((e) => e.lead_id));
  if (estimateLeads.size > 0) {
    const owned = await admin
      .from("leads")
      .select("customer_id")
      .in("id", [...estimateLeads]);
    if (owned.error !== null)
      failures.push(`read estimate leads: ${owned.error.message}`);
    const customerIds = [
      ...new Set((owned.data ?? []).map((l) => l.customer_id)),
    ];
    const named = await admin
      .from("customers")
      .select("id, display_name")
      .in("id", customerIds);
    if (named.error !== null)
      failures.push(`read estimate customers: ${named.error.message}`);
    try {
      const session = await signInAs(
        owner ??
          (await createIdentity({
            role: "owner",
            displayName: "Lead cleanup owner",
          })),
      );
      for (const c of named.data ?? []) {
        const { data: paths, error } = await session.rpc("delete_customer", {
          p_customer: c.id,
          p_confirm_name: c.display_name,
        });
        if (error !== null) {
          failures.push(`delete customer with an estimate: ${error.message}`);
          continue;
        }
        // The stored objects behind the records it removed (its proposals' PDFs, 0038): the caller removes them.
        if (paths.length > 0) {
          const objects = await admin.storage.from("private-files").remove(paths);
          if (objects.error !== null)
            failures.push(`proposal PDF objects: ${objects.error.message}`);
        }
      }
    } catch (e) {
      failures.push(
        `owner session for estimate cleanup: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
  await step("activity", () =>
    admin.from("lead_activities").delete().in("lead_id", ids),
  );
  await step("visits", () =>
    admin.from("site_visits").delete().in("lead_id", ids),
  );
  await step("leads", () => admin.from("leads").delete().in("id", ids));
  const properties = [...new Set((leads.data ?? []).map((l) => l.property_id))];
  const customers = [...new Set((leads.data ?? []).map((l) => l.customer_id))];
  if (properties.length > 0)
    await step("properties", () =>
      admin.from("properties").delete().in("id", properties),
    );
  if (customers.length > 0)
    await step("customers", () =>
      admin.from("customers").delete().in("id", customers),
    );
  if (failures.length > 0)
    throw new Error(`Lead cleanup failed:\n${failures.join("\n")}`);
}

const createdTemplates: string[] = [];

/**
 * An estimate template (Phase 3A) with one fixed-scope section and one line at the given cost, written with the secret
 * key (templates have no write grant for signed-in people; save_estimate_template is the app's path). Removed by
 * disposeTemplates: templates are company records and survive delete_customer.
 */
export async function createTemplateFixture(name: string, unitCostCents: number): Promise<string> {
  const body = [
    {
      name: "Scope",
      recommended_option_index: 0,
      options: [
        {
          name: "Standard",
          lines: [
            {
              kind: "item",
              item_kind: "material",
              description: `${name} material`,
              unit: "lump_sum",
              qty_milli: 1000,
              unit_cost_cents: unitCostCents,
              markup_bps: 2500,
              cost_code_id: null,
              special_order: false,
              special_order_note: null,
              source_item_id: null,
              source_assembly_id: null,
              assembly_group: null,
              archived_source: false,
            },
          ],
        },
      ],
    },
  ];
  const { data, error } = await adminClient().from("estimate_templates").insert({ name, body }).select("id").single();
  if (error !== null) throw new Error(`template fixture: ${error.message}`);
  createdTemplates.push(data.id);
  return data.id;
}

/** Removes the templates createTemplateFixture made, and checks they are gone. */
export async function disposeTemplates(): Promise<void> {
  const ids = createdTemplates.splice(0);
  if (ids.length === 0) return;
  const { data, error } = await adminClient().from("estimate_templates").delete().in("id", ids).select("id");
  if (error !== null) throw new Error(`templates: ${error.message}`);
  if (data.length !== ids.length) throw new Error(`templates: removed ${String(data.length)} of ${String(ids.length)}`);
}

/**
 * Starts the lead's estimate from a template as `staff` and saves version 1 with `label`, the way the builder does
 * (start_estimate, then save_estimate_version against the draft's stamp). Returns the estimate's id.
 */
export async function estimateWithVersionFixture(staff: TestIdentity, leadId: string, templateId: string, label?: string): Promise<string> {
  const session = await signInAs(staff);
  const started = await session.rpc("start_estimate", { p_lead: leadId, p_template: templateId });
  if (started.error !== null) throw new Error(`start estimate: ${started.error.message}`);
  const stamp = await session.from("estimates").select("draft_saved_at").eq("id", started.data).single();
  if (stamp.error !== null) throw new Error(`read draft: ${stamp.error.message}`);
  const saved = await session.rpc("save_estimate_version", {
    p_estimate: started.data,
    p_expected: stamp.data.draft_saved_at,
    p_label: label,
  });
  if (saved.error !== null) throw new Error(`save version: ${saved.error.message}`);
  return started.data;
}

/**
 * A kitchen template (Phase 3B tests): Cabinets with Good / Better / Best ($8,400 / $11,950 / $16,800, Better
 * recommended) and a fixed Demolition ($1,450), no markup, so the proposal's totals are easy to read. Removed by
 * disposeTemplates.
 */
export async function createKitchenTemplateFixture(name: string): Promise<string> {
  const line = (description: string, cents: number) => ({
    kind: "item",
    item_kind: "material",
    description,
    unit: "each",
    qty_milli: 1000,
    unit_cost_cents: cents,
    markup_bps: 0,
    cost_code_id: null,
    special_order: false,
    special_order_note: null,
    source_item_id: null,
    source_assembly_id: null,
    assembly_group: null,
    archived_source: false,
  });
  const body = [
    {
      name: "Cabinets",
      recommended_option_index: 1,
      options: [
        { name: "Good", lines: [line("Painted shaker cabinets", 840000)] },
        { name: "Better", lines: [line("Shaker cabinets, maple", 1195000)] },
        { name: "Best", lines: [line("Custom inset cabinets", 1680000)] },
      ],
    },
    { name: "Demolition", recommended_option_index: 0, options: [{ name: "Standard", lines: [line("Demolition and haul-away", 145000)] }] },
  ];
  const { data, error } = await adminClient().from("estimate_templates").insert({ name, body }).select("id").single();
  if (error !== null) throw new Error(`kitchen template fixture: ${error.message}`);
  createdTemplates.push(data.id);
  return data.id;
}

/**
 * Sends the estimate's latest version as a proposal the way the app does (prepare, a stored PDF, finish), as `staff`.
 * The PDF is a tiny stand-in stored with the secret key. Returns the proposal's id and link key. Removed with the
 * customer by disposeLeads (delete_customer, 0038).
 */
export async function sendProposalFixture(
  staff: TestIdentity,
  versionId: string,
  input: { email: string; priceView?: "option_totals" | "line_items" },
): Promise<{ proposalId: string; key: string }> {
  const session = await signInAs(staff);
  const prepared = await session.rpc("prepare_proposal", { p_version: versionId, p_email: input.email, p_price_view: input.priceView ?? "option_totals" });
  if (prepared.error !== null) throw new Error(`prepare proposal: ${prepared.error.message}`);
  const admin = adminClient();
  const fileId = randomUUID();
  const path = `${fileId}/original`;
  const bytes = new TextEncoder().encode("%PDF-1.4\n%stand-in\n");
  const stored = await admin.storage.from("private-files").upload(path, bytes, { contentType: "application/pdf" });
  if (stored.error !== null) throw new Error(`proposal pdf object: ${stored.error.message}`);
  const file = await admin.from("files").insert({
    id: fileId,
    bucket: "private-files",
    path,
    audience: "named_users",
    status: "ready",
    mime_type: "application/pdf",
    byte_size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    document_kind: "estimate",
    uploaded_by: staff.id,
  });
  if (file.error !== null) throw new Error(`proposal pdf record: ${file.error.message}`);
  const finished = await session.rpc("finish_proposal", { p_proposal: prepared.data, p_pdf_file: fileId });
  if (finished.error !== null) throw new Error(`finish proposal: ${finished.error.message}`);
  return { proposalId: prepared.data, key: finished.data };
}
