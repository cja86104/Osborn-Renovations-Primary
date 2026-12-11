// Phase 2 leads against Osborn Testing, through the server module the screens use (spec §6–§7). Run by Chris:
// `npm run db:test -- leads`. Everything created here is removed again in afterAll.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLead, deleteCustomer, getLead, newLeadSchema, saveLeadSettings, winLead, getLeadSettings } from "~/lib/leads.server";
import { adminClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { ctxFor } from "./support/ctx";
import { createIdentity, disposeIdentities, trackJob, type TestIdentity } from "./support/identities";

const RUN = crypto.randomUUID().slice(0, 8);
let office: TestIdentity;
let owner: TestIdentity;
const leadIds: string[] = [];
let savedSettings: Awaited<ReturnType<typeof getLeadSettings>> | null = null;

beforeAll(async () => {
  await ensureCompanySettings();
  office = await createIdentity({ role: "office", displayName: `Leads Office ${RUN}` });
  owner = await createIdentity({ role: "owner", displayName: `Leads Owner ${RUN}` });
  savedSettings = await getLeadSettings(await ctxFor(office));
});

afterAll(async () => {
  const failures: string[] = [];
  const admin = adminClient();
  const step = async (name: string, run: () => Promise<{ error: { message: string } | null }>) => {
    const { error } = await run();
    if (error !== null) failures.push(`${name}: ${error.message}`);
  };
  if (savedSettings !== null) {
    const restore = savedSettings;
    await step("restore lead settings", async () => await admin.from("company_lead_settings").update(restore).eq("id", true));
  }
  if (leadIds.length > 0) {
    const leads = await admin.from("leads").select("customer_id, property_id").in("id", leadIds);
    if (leads.error !== null) failures.push(`read leads: ${leads.error.message}`);
    const jobs = await admin.from("jobs").select("id").in("lead_id", leadIds);
    if (jobs.error !== null) failures.push(`read jobs: ${jobs.error.message}`);
    for (const job of jobs.data ?? []) trackJob(job.id);
    await step("invitations", async () => await admin.from("invitations").delete().in("job_id", (jobs.data ?? []).map((j) => j.id)));
    await step("notifications", async () => await admin.from("notifications").delete().eq("entity_type", "lead").in("entity_id", leadIds));
    await step("jobs", async () => await admin.from("jobs").delete().in("lead_id", leadIds));
    await step("activity", async () => await admin.from("lead_activities").delete().in("lead_id", leadIds));
    await step("visits", async () => await admin.from("site_visits").delete().in("lead_id", leadIds));
    await step("leads", async () => await admin.from("leads").delete().in("id", leadIds));
    const properties = [...new Set((leads.data ?? []).map((l) => l.property_id))];
    const customers = [...new Set((leads.data ?? []).map((l) => l.customer_id))];
    await step("properties", async () => await admin.from("properties").delete().in("id", properties));
    await step("customers", async () => await admin.from("customers").delete().in("id", customers));
  }
  try {
    await disposeIdentities();
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
  }
  if (failures.length > 0) throw new Error(`Cleanup failed:\n${failures.join("\n")}`);
});

function input(email: string) {
  return newLeadSchema.parse({
    name: `Leads Test ${RUN}`,
    phone: "7175550148",
    email,
    address_line1: "50 W High St",
    city: "Carlisle",
    region: "PA",
    postal_code: "17013",
    description: "Kitchen remodel",
    source: "repeat_customer",
    ownerId: office.id,
    nextStep: "Call back",
    nextStepDue: "2030-01-02T10:00",
  });
}

const noLookup = () => Promise.resolve({ status: "unavailable" as const });

describe("leads through the server module", () => {
  it("adds a lead with its owner and next step, and Win twice makes one job", async () => {
    const ctx = await ctxFor(office);
    const { id } = await createLead(ctx, input(`leads-${RUN}@example.test`), "America/New_York", noLookup);
    leadIds.push(id);
    const lead = await getLead(ctx, id, new Date());
    expect(lead?.ownerId).toBe(office.id);
    expect(lead?.nextStep).toBe("Call back");
    const first = await winLead(ctx, id, { jobName: `Leads Job ${RUN}`, invite: false });
    const second = await winLead(ctx, id, { jobName: `Leads Job ${RUN}`, invite: false });
    expect(second).toBe(first);
    const { data } = await adminClient().from("jobs").select("id").eq("lead_id", id);
    expect(data).toHaveLength(1);
  });

  it("a held invite goes out once when homeowner messages are switched on", async () => {
    const ctx = await ctxFor(office);
    await saveLeadSettings(ctx, { ...(savedSettings ?? (await getLeadSettings(ctx))), homeowner_messages_enabled: false });
    const { id } = await createLead(ctx, input(`held-${RUN}@example.test`), "America/New_York", noLookup);
    leadIds.push(id);
    const jobId = await winLead(ctx, id, { jobName: `Held Job ${RUN}`, invite: true });
    expect((await getLead(ctx, id, new Date()))?.inviteHeld).toBe(true);
    const { released } = await saveLeadSettings(ctx, { ...(await getLeadSettings(ctx)), homeowner_messages_enabled: true });
    expect(released).toBeGreaterThanOrEqual(1);
    const invitations = await adminClient().from("invitations").select("id").eq("job_id", jobId);
    expect(invitations.data).toHaveLength(1);
    // Off again at once: the sweep below must not queue messages to anyone else's customers in Osborn Testing.
    await saveLeadSettings(ctx, { ...(await getLeadSettings(ctx)), homeowner_messages_enabled: false });
    await adminClient().from("outbound_operations").delete().eq("recipient", `held-${RUN}@example.test`);
  });

  it("the secret key can run the reminder sweep; a signed-in person cannot", async () => {
    const swept = await adminClient().rpc("raise_lead_reminders", {});
    expect(swept.error).toBeNull();
    const refused = await (await ctxFor(office)).supabase.rpc("raise_lead_reminders", {});
    expect(refused.error?.code).toBe("42501");
  });
});

describe("deleting a customer for good (spec 2026-12-10 customer archive and delete)", () => {
  it("removes the customer's records and their stored photos", async () => {
    const created = await createLead(await ctxFor(office), { ...input("gone@example.test"), name: `Delete Me ${RUN}` }, "America/New_York", noLookup);
    leadIds.push(created.id);
    const admin = adminClient();
    const lead = await admin.from("leads").select("customer_id").eq("id", created.id).single();
    if (lead.error !== null) throw new Error(lead.error.message);
    const lost = await admin
      .from("leads")
      .update({ stage: "lost", lost_reason: "timing", lost_at: new Date().toISOString(), next_step: null, next_step_due: null })
      .eq("id", created.id)
      .select("id");
    expect(lost.data).toHaveLength(1);
    // A lead photo: its stored object and its record, as an upload leaves them.
    const fileId = crypto.randomUUID();
    const path = `${fileId}/original`;
    // The Blob carries its own type: storage reads it from the Blob (an untyped one arrives as octet-stream, refused).
    const stored = await admin.storage
      .from("private-files")
      .upload(path, new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" }), { contentType: "image/jpeg" });
    expect(stored.error).toBeNull();
    const row = await admin.from("files").insert({
      id: fileId,
      bucket: "private-files",
      path,
      lead_id: created.id,
      variant: "original",
      audience: "office",
      status: "ready",
      mime_type: "image/jpeg",
      byte_size: 3,
      sha256: "a".repeat(64),
    });
    expect(row.error).toBeNull();

    const result = await deleteCustomer(await ctxFor(owner), admin, lead.data.customer_id, `Delete Me ${RUN}`);
    expect(result.photosLeft).toBe(0);
    expect((await admin.from("customers").select("id").eq("id", lead.data.customer_id)).data).toHaveLength(0);
    expect((await admin.from("files").select("id").eq("id", fileId)).data).toHaveLength(0);
    expect((await admin.storage.from("private-files").download(path)).error).not.toBeNull();
  });
});
