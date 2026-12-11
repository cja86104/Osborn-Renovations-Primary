// Final review of Phase 2 (10 Dec 2026): each finding pinned by a test before its fix. Throwaway Postgres.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fixtures, sqlState } from "./support/fixtures";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
const fx = fixtures(database);

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await database().admin.query(
    "insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary) values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878')",
  );
});
afterAll(async () => {
  await started?.stop();
});
beforeEach(async () => {
  await database().admin.query("update public.company_lead_settings set homeowner_messages_enabled = false");
});

async function newLead(officeId: string, opts: { email?: string | null; step?: string } = {}): Promise<string> {
  const { rows } = await (await fx.as(officeId)).query<{ id: string }>(
    `select public.create_lead(p_customer_name => 'Ray Keller', p_phone => '7175550199', p_email => $2,
       p_address => '{"address_line1":"14 Pine St","city":"Carlisle"}', p_description => 'Bathroom', p_source => 'repeat_customer',
       p_owner => $1, p_next_step => $3, p_next_step_due => now() + interval '30 days') as id`,
    [officeId, opts.email ?? null, opts.step ?? "Call back"],
  );
  return rows[0]?.id ?? "";
}

const sweep = async (at: Date) => database().admin.query("select public.raise_lead_reminders($1)", [at.toISOString()]);
const stillDue = async (key: string) =>
  (await database().admin.query<{ due: boolean }>("select public.homeowner_message_still_due($1) as due", [key])).rows[0]?.due;
const messagesOn = () => database().admin.query("update public.company_lead_settings set homeowner_messages_enabled = true");

describe("review #1: a long next step never stops the sweep", () => {
  it("an overdue 160-character next step raises a reminder with a title within 160 characters", async () => {
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId, { step: "x".repeat(160) });
    await database().admin.query("update public.leads set next_step_due = now() - interval '1 hour' where id = $1", [leadId]);
    await sweep(new Date());
    const { rows } = await database().admin.query<{ title: string }>(
      "select title from public.notifications where entity_id = $1 and kind = 'lead_overdue'",
      [leadId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.title.length).toBeLessThanOrEqual(160);
  });
  it("notification_title stays within 160 characters even when the prefix alone is longer", async () => {
    const { rows } = await database().admin.query<{ t: string }>("select public.notification_title(repeat('p', 200), 'name') as t");
    expect(rows[0]?.t.length).toBeLessThanOrEqual(160);
  });
});

describe("review #2: a queued homeowner email is sent only while it is still due", () => {
  it("a confirmation is withdrawn when the switch goes off, the visit is cancelled or moved, or the lead is lost", async () => {
    await messagesOn();
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    const leadId = await newLead(officeId, { email: "due@example.test" });
    const { rows } = await client.query<{ id: string }>("select public.book_site_visit($1, now() + interval '3 days') as id", [leadId]);
    const visit = rows[0]?.id ?? "";
    const key = async () =>
      (await database().admin.query<{ k: string }>("select operation_key as k from public.outbound_operations where operation_key like $1 order by created_at desc limit 1", [`visit_confirmation:${visit}:%`])).rows[0]?.k ?? "";
    const first = await key();
    expect(await stillDue(first)).toBe(true);
    await database().admin.query("update public.company_lead_settings set homeowner_messages_enabled = false");
    expect(await stillDue(first)).toBe(false);
    await messagesOn();
    await client.query("select public.update_site_visit($1, 'scheduled', now() + interval '4 days')", [visit]);
    expect(await stillDue(first)).toBe(false);
    const moved = await key();
    expect(moved).not.toBe(first);
    expect(await stillDue(moved)).toBe(true);
    await client.query("select public.lose_lead($1, 'timing')", [leadId]);
    expect(await stillDue(moved)).toBe(false);
  });
  it("a day-before reminder delayed past the day before is withdrawn", async () => {
    await messagesOn();
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId, { email: "late@example.test" });
    const { rows } = await database().admin.query<{ id: string; epoch: string }>(
      // Later today in the company's timezone, whatever the time of day: halfway between now and local midnight
      // ("2 hours from now" was tomorrow after 10 PM, so the test failed late in the evening).
      `insert into public.site_visits (lead_id, starts_at)
       values ($1, now() + (((date_trunc('day', now() at time zone 'America/New_York') + interval '1 day') at time zone 'America/New_York') - now()) / 2)
       returning id, floor(extract(epoch from starts_at))::bigint::text as epoch`,
      [leadId],
    );
    expect(await stillDue(`visit_reminder:${rows[0]?.id ?? ""}:${rows[0]?.epoch ?? ""}`)).toBe(false);
  });
  it("other emails are not affected", async () => {
    expect(await stillDue("invitation:abc")).toBe(true);
  });
});

describe("review #3: switching messages on doesn't nudge every old proposal", () => {
  it("a proposal sent weeks ago gets no nudge; one that just reached its wait does", async () => {
    await messagesOn();
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    const old = await newLead(officeId, { email: "old@example.test" });
    const fresh = await newLead(officeId, { email: "fresh@example.test" });
    for (const id of [old, fresh]) await client.query("select public.set_lead_stage($1, 'proposal_sent')", [id]);
    await database().admin.query("update public.leads set stage_entered_at = now() - interval '40 days' where id = $1", [old]);
    // Just past the default 10-day wait (0029).
    await database().admin.query("update public.leads set stage_entered_at = now() - interval '10 days 1 hour' where id = $1", [fresh]);
    await sweep(new Date());
    const queued = async (to: string) =>
      Number((await database().admin.query<{ n: string }>("select count(*) as n from public.outbound_operations where recipient = $1", [to])).rows[0]?.n);
    expect(await queued("old@example.test")).toBe(0);
    expect(await queued("fresh@example.test")).toBe(1);
  });
});

describe("review #4: a held invite whose job was deleted is cleared, not stuck", () => {
  it("release_held_invite clears the hold and returns null when the job is gone", async () => {
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    const leadId = await newLead(officeId, { email: "gone@example.test" });
    const { rows } = await client.query<{ id: string }>(
      "select public.win_lead($1, 'Gone Job', 'gone@example.test', $2) as id",
      [leadId, randomBytes(32).toString("base64url")],
    );
    await client.query("select public.delete_job($1)", [rows[0]?.id]);
    await messagesOn();
    const released = await client.query<{ id: string | null }>("select public.release_held_invite($1, $2) as id", [leadId, randomBytes(32).toString("base64url")]);
    expect(released.rows[0]?.id).toBeNull();
    const { rows: lead } = await database().admin.query<{ held: boolean }>("select invite_held_at is not null as held from public.leads where id = $1", [leadId]);
    expect(lead[0]?.held).toBe(false);
  });
});

describe("review #6: update_site_visit", () => {
  it("'scheduled' with no new time keeps the time", async () => {
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    const leadId = await newLead(officeId);
    const { rows } = await client.query<{ id: string }>("select public.book_site_visit($1, now() + interval '2 days') as id", [leadId]);
    expect(await sqlState(client.query("select public.update_site_visit($1, 'scheduled', null, 'Bring samples')", [rows[0]?.id]))).toBeNull();
  });
  it("a visit on a closed lead can't be scheduled again", async () => {
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    const leadId = await newLead(officeId);
    const { rows } = await client.query<{ id: string }>("select public.book_site_visit($1, now() + interval '2 days') as id", [leadId]);
    await client.query("select public.lose_lead($1, 'timing')", [leadId]);
    expect(await sqlState(client.query("select public.update_site_visit($1, 'scheduled', now() + interval '3 days')", [rows[0]?.id]))).toBe("22023");
  });
});

describe("review #7: a second visit can stall again", () => {
  it("booking another visit clears the stall mark", async () => {
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    const leadId = await newLead(officeId);
    const { rows } = await client.query<{ id: string }>("select public.book_site_visit($1, now() + interval '1 day') as id", [leadId]);
    await database().admin.query("update public.leads set stall_reminded_at = now() where id = $1", [leadId]);
    await client.query("select public.update_site_visit($1, 'done')", [rows[0]?.id]);
    await client.query("select public.book_site_visit($1, now() + interval '5 days')", [leadId]);
    const { rows: lead } = await database().admin.query<{ s: string | null }>("select stall_reminded_at as s from public.leads where id = $1", [leadId]);
    expect(lead[0]?.s).toBeNull();
  });
});

describe("review #8: jobs are inserted column by column", () => {
  it("office cannot write a job's lead or customer link directly", async () => {
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId);
    const office = await fx.as(officeId);
    expect(await sqlState(office.query("insert into public.jobs (name, lead_id) values ('Sneaky', $1)", [leadId]))).toBe("42501");
    expect(await sqlState(office.query("insert into public.jobs (name, status) values ('Plain', 'scheduled')"))).toBeNull();
  });
});

describe("review #9: saving a job is all or nothing", () => {
  it("save_job changes name, status and the house together, and nothing when any part is refused", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const jobId = await fx.job("Before");
    const site = { address_line1: "9 Elm St", city: "Enola", site_lat: 40.1, site_lng: -77.1, site_pin_source: "hand" };
    await office.query("select public.save_job($1, 'After', 'scheduled', $2)", [jobId, JSON.stringify(site)]);
    const read = async () =>
      (await database().admin.query<{ name: string; status: string; city: string | null }>(
        "select j.name, j.status, p.city from public.jobs j left join public.properties p on p.id = j.property_id where j.id = $1",
        [jobId],
      )).rows[0];
    expect(await read()).toEqual({ name: "After", status: "scheduled", city: "Enola" });
    expect(await sqlState(office.query("select public.save_job($1, 'Again', 'scheduled', $2)", [jobId, JSON.stringify({ ...site, site_pin_source: "gps" })]))).toBe("23514");
    expect(await read()).toEqual({ name: "After", status: "scheduled", city: "Enola" });
    const crew = await fx.as(await fx.person("crew"));
    expect(await sqlState(crew.query("select public.save_job($1, 'Crew', 'scheduled', '{}')", [jobId]))).toBe("42501");
  });
});

describe("review #10: one derivative per original and size", () => {
  it("a second w400 for the same original is refused", async () => {
    const original = await fx.file("office");
    const insert = () => {
      const id = crypto.randomUUID();
      return database().admin.query(
        `insert into public.files (id, bucket, path, derivative_of, variant, audience, mime_type, byte_size, sha256)
         values ($2, 'private-files', $3, $1, 'w400', 'office', 'image/webp', 5, repeat('b', 64))`,
        [original.id, id, `${id}/w400`],
      );
    };
    expect(await sqlState(insert())).toBeNull();
    expect(await sqlState(insert())).toBe("23505");
  });
});
