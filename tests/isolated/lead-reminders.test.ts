// 0027 on a throwaway Postgres: the lead reminder sweep and homeowner messages (Phase 2 spec §6). The sweep runs
// every 5 minutes from the outbound cron; it takes the time as an argument so tests can move the clock.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fixtures, sqlState } from "./support/fixtures";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
const fx = fixtures(database);
const DAY = 86_400_000;

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await database().admin.query(
    "insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary, phone) values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878', '717-555-0100')",
  );
});
afterAll(async () => {
  await started?.stop();
});
beforeEach(async () => {
  await database().admin.query("update public.company_lead_settings set homeowner_messages_enabled = false");
});

async function newLead(officeId: string, email: string | null = null): Promise<string> {
  const { rows } = await (await fx.as(officeId)).query<{ id: string }>(
    `select public.create_lead(p_customer_name => 'Ray Keller', p_phone => '7175550199', p_email => $2,
       p_address => '{"address_line1":"14 Pine St","city":"Carlisle"}', p_description => 'Bathroom', p_source => 'repeat_customer',
       p_owner => $1, p_next_step => 'Call back', p_next_step_due => now() + interval '30 days') as id`,
    [officeId, email],
  );
  return rows[0]?.id ?? "";
}

async function sweep(at: Date): Promise<number> {
  const { rows } = await database().admin.query<{ n: number }>("select public.raise_lead_reminders($1) as n", [at.toISOString()]);
  return rows[0]?.n ?? 0;
}

async function notices(userId: string, kind: string): Promise<number> {
  const { rows } = await database().admin.query<{ n: string }>(
    "select count(*) as n from public.notifications where recipient_id = $1 and kind = $2",
    [userId, kind],
  );
  return Number(rows[0]?.n ?? 0);
}

async function queued(template: string, to: string): Promise<number> {
  const { rows } = await database().admin.query<{ n: string }>(
    "select count(*) as n from public.outbound_operations where template = $1 and recipient = $2",
    [template, to],
  );
  return Number(rows[0]?.n ?? 0);
}

async function setEntered(leadId: string, at: Date): Promise<void> {
  await database().admin.query("update public.leads set stage_entered_at = $2 where id = $1", [leadId, at.toISOString()]);
}

describe("stall reminders", () => {
  it("fire once per stage after the wait, and again after a stage change", async () => {
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId);
    await (await fx.as(officeId)).query("select public.set_lead_stage($1, 'contacted')", [leadId]);
    const entered = new Date(Date.now() - 10 * DAY);
    await setEntered(leadId, entered);
    await sweep(new Date(entered.getTime() + 2 * DAY));
    expect(await notices(officeId, "lead_stalled")).toBe(0);
    await sweep(new Date(entered.getTime() + 3 * DAY + 60_000));
    expect(await notices(officeId, "lead_stalled")).toBe(1);
    await sweep(new Date(entered.getTime() + 4 * DAY));
    expect(await notices(officeId, "lead_stalled")).toBe(1);
    await (await fx.as(officeId)).query("select public.set_lead_stage($1, 'estimating')", [leadId]);
    await setEntered(leadId, entered);
    await sweep(new Date(entered.getTime() + 5 * DAY + 60_000));
    expect(await notices(officeId, "lead_stalled")).toBe(2);
  });

  it("the sweep is idempotent across runs: one stall and one overdue reminder", async () => {
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId);
    const entered = new Date(Date.now() - 20 * DAY);
    await setEntered(leadId, entered);
    await database().admin.query("update public.leads set next_step_due = $2 where id = $1", [leadId, new Date(entered.getTime() + DAY).toISOString()]);
    for (let i = 1; i <= 10; i += 1) await sweep(new Date(entered.getTime() + i * DAY + 60_000));
    expect(await notices(officeId, "lead_stalled")).toBe(1);
    expect(await notices(officeId, "lead_overdue")).toBe(1);
  });

  it("Site visit counts from the visit, not the stage change", async () => {
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId);
    const visit = new Date(Date.now() + 3 * DAY);
    await (await fx.as(officeId)).query("select public.book_site_visit($1, $2, 60, null)", [leadId, visit.toISOString()]);
    await sweep(new Date(Date.now() + 2 * DAY));
    expect(await notices(officeId, "lead_stalled")).toBe(0);
    await sweep(new Date(visit.getTime() + DAY + 60_000));
    expect(await notices(officeId, "lead_stalled")).toBe(1);
  });

  it("closed leads get no reminders", async () => {
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId);
    await (await fx.as(officeId)).query("select public.lose_lead($1, 'timing', null)", [leadId]);
    await sweep(new Date(Date.now() + 60 * DAY));
    expect(await notices(officeId, "lead_stalled")).toBe(0);
    expect(await notices(officeId, "lead_overdue")).toBe(0);
  });
});

describe("homeowner messages", () => {
  it("are not queued while switched off", async () => {
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId, "off@example.test");
    await (await fx.as(officeId)).query("select public.book_site_visit($1, now() + interval '1 day', 60, null)", [leadId]);
    await sweep(new Date());
    expect(await queued("visit_confirmation", "off@example.test")).toBe(0);
    expect(await queued("visit_reminder", "off@example.test")).toBe(0);
  });

  it("a booking queues one confirmation while switched on", async () => {
    await database().admin.query("update public.company_lead_settings set homeowner_messages_enabled = true");
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId, "on@example.test");
    await (await fx.as(officeId)).query("select public.book_site_visit($1, now() + interval '3 days', 60, null)", [leadId]);
    expect(await queued("visit_confirmation", "on@example.test")).toBe(1);
    const { rows } = await database().admin.query<{ payload: Record<string, unknown> }>(
      "select payload from public.outbound_operations where template = 'visit_confirmation' and recipient = 'on@example.test'",
    );
    expect(JSON.stringify(rows[0]?.payload)).not.toMatch(/https?:/);
    expect(rows[0]?.payload).toMatchObject({ companyName: "Test Renovations", customerName: "Ray Keller", timezone: "America/New_York" });
  });

  it("switching on does not send past reminders", async () => {
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId, "past@example.test");
    await (await fx.as(officeId)).query("select public.book_site_visit($1, now() - interval '1 day', 60, null)", [leadId]);
    await database().admin.query("update public.company_lead_settings set homeowner_messages_enabled = true");
    await sweep(new Date());
    expect(await queued("visit_reminder", "past@example.test")).toBe(0);
  });

  it("the visit reminder goes the day before in the company timezone, once", async () => {
    await database().admin.query("update public.company_lead_settings set homeowner_messages_enabled = true");
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId, "tz@example.test");
    // Sat 12 Dec 2026 08:00 in New York is 13:00 UTC.
    await database().admin.query("insert into public.site_visits (lead_id, starts_at) values ($1, '2026-12-12T13:00:00Z')", [leadId]);
    await sweep(new Date("2026-12-11T03:00:00Z")); // Thu 10 Dec, 10 PM in New York: two days before
    expect(await queued("visit_reminder", "tz@example.test")).toBe(0);
    await sweep(new Date("2026-12-12T04:30:00Z")); // Fri 11 Dec, 11:30 PM in New York: the day before
    expect(await queued("visit_reminder", "tz@example.test")).toBe(1);
    await sweep(new Date("2026-12-12T04:35:00Z"));
    expect(await queued("visit_reminder", "tz@example.test")).toBe(1);
  });

  it("an unanswered proposal sends one nudge after the set days", async () => {
    await database().admin.query("update public.company_lead_settings set homeowner_messages_enabled = true");
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId, "nudge@example.test");
    await (await fx.as(officeId)).query("select public.set_lead_stage($1, 'proposal_sent')", [leadId]);
    const entered = new Date(Date.now() - 30 * DAY);
    await setEntered(leadId, entered);
    // The default wait is 10 days (0029).
    await sweep(new Date(entered.getTime() + 9 * DAY));
    expect(await queued("proposal_nudge", "nudge@example.test")).toBe(0);
    await sweep(new Date(entered.getTime() + 10 * DAY + 60_000));
    await sweep(new Date(entered.getTime() + 11 * DAY));
    expect(await queued("proposal_nudge", "nudge@example.test")).toBe(1);
  });

  it("signed-in people cannot run the sweep", async () => {
    const office = await fx.as(await fx.person("office"));
    expect(await sqlState(office.query("select public.raise_lead_reminders(now())"))).toBe("42501");
  });
});
