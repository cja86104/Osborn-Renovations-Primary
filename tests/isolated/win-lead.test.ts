// 0026 on a throwaway Postgres: Win makes exactly one job, carrying the customer, property and photos; a homeowner
// invite is created only while homeowner email is on, and held otherwise (Phase 2 spec §6, Chris 10 Dec 2026).
import { randomBytes } from "node:crypto";
import type { Client } from "pg";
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
  await messages(false);
});

const token = () => randomBytes(32).toString("base64url");

async function messages(on: boolean): Promise<void> {
  await database().admin.query("update public.company_lead_settings set homeowner_messages_enabled = $1", [on]);
}

async function newLead(officeId: string, email: string | null = "dana@example.test"): Promise<string> {
  const { rows } = await (await fx.as(officeId)).query<{ id: string }>(
    `select public.create_lead(p_customer_name => 'Dana Miller', p_phone => '7175550148', p_email => $2, p_address => $3,
       p_description => 'Kitchen remodel', p_source => 'repeat_customer', p_owner => $1, p_next_step => 'Call back',
       p_next_step_due => now() + interval '1 day') as id`,
    [officeId, email, JSON.stringify({ address_line1: "221 Walnut Bottom Rd", city: "Mechanicsburg", region: "PA", site_lat: 40.21, site_lng: -77.0, site_pin_source: "address" })],
  );
  return rows[0]?.id ?? "";
}

async function win(client: Client, leadId: string, email: string | null = null, tok: string | null = null): Promise<string> {
  const { rows } = await client.query<{ id: string }>("select public.win_lead($1, 'Miller Kitchen remodel', $2, $3) as id", [leadId, email, tok]);
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("no job id");
  return id;
}

async function count(sql: string, params: unknown[]): Promise<number> {
  const { rows } = await database().admin.query<{ n: string }>(sql, params);
  return Number(rows[0]?.n ?? 0);
}

describe("win_lead", () => {
  it("makes one job with the property, customer, lead link and photos; photos stay office-only", async () => {
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId);
    const photo = await fx.file("office", { leadId });
    const jobId = await win(await fx.as(officeId), leadId);
    const { rows } = await database().admin.query<{ status: string; property_id: string; customer_id: string; lead_id: string }>(
      "select status, property_id, customer_id, lead_id from public.jobs where id = $1",
      [jobId],
    );
    const { rows: lead } = await database().admin.query<{ stage: string; property_id: string; customer_id: string; next_step: string | null }>(
      "select stage, property_id, customer_id, next_step from public.leads where id = $1",
      [leadId],
    );
    expect(rows[0]).toEqual({ status: "pre_construction", property_id: lead[0]?.property_id, customer_id: lead[0]?.customer_id, lead_id: leadId });
    expect(lead[0]?.stage).toBe("won");
    expect(lead[0]?.next_step).toBeNull();
    const { rows: file } = await database().admin.query<{ job_id: string; audience: string }>("select job_id, audience from public.files where id = $1", [photo.id]);
    expect(file[0]).toEqual({ job_id: jobId, audience: "office" });
  });

  it("winning again returns the same job and changes nothing", async () => {
    const officeId = await fx.person("office");
    const otherOffice = await fx.person("office");
    const leadId = await newLead(officeId);
    const client = await fx.as(officeId);
    const first = await win(client, leadId);
    const notices = await count("select count(*) as n from public.notifications where recipient_id = $1 and kind = 'job_created'", [otherOffice]);
    const second = await win(client, leadId);
    expect(second).toBe(first);
    expect(await count("select count(*) as n from public.jobs where lead_id = $1", [leadId])).toBe(1);
    expect(await count("select count(*) as n from public.notifications where recipient_id = $1 and kind = 'job_created'", [otherOffice])).toBe(notices);
  });

  it("concurrent win_lead calls make one job", async () => {
    const officeA = await fx.person("office");
    const officeB = await fx.person("office");
    const leadId = await newLead(officeA);
    const a = await fx.as(officeA);
    const b = await fx.as(officeB);
    await a.query("begin");
    await b.query("begin");
    const calls = [
      { client: a, result: win(a, leadId) },
      { client: b, result: win(b, leadId) },
    ];
    // Whichever gets the lead's lock first finishes; commit it so the other can go on.
    const first = await Promise.race(calls.map(async (call, i) => ({ i, id: await call.result })));
    await calls[first.i]?.client.query("commit");
    const other = calls[1 - first.i];
    const otherId = await other?.result;
    await other?.client.query("commit");
    expect(otherId).toBe(first.id);
    expect(await count("select count(*) as n from public.jobs where lead_id = $1", [leadId])).toBe(1);
  });

  it("with homeowner messages off the invite is held: no invitation and no email", async () => {
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId);
    const jobId = await win(await fx.as(officeId), leadId, "dana@example.test", token());
    const { rows } = await database().admin.query<{ invite_email: string; held: boolean }>(
      "select invite_email, invite_held_at is not null as held from public.leads where id = $1",
      [leadId],
    );
    expect(rows[0]).toEqual({ invite_email: "dana@example.test", held: true });
    expect(await count("select count(*) as n from public.invitations where job_id = $1", [jobId])).toBe(0);
    expect(await count("select count(*) as n from public.outbound_operations where recipient = 'dana@example.test'", [])).toBe(0);
  });

  it("with homeowner messages on the invite is created once", async () => {
    await messages(true);
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId, "keller@example.test");
    const jobId = await win(await fx.as(officeId), leadId, "keller@example.test", token());
    expect(await count("select count(*) as n from public.invitations where job_id = $1 and intended_role = 'homeowner'", [jobId])).toBe(1);
    expect(await count("select count(*) as n from public.outbound_operations where recipient = 'keller@example.test'", [])).toBe(1);
    const { rows } = await database().admin.query<{ held: boolean }>("select invite_held_at is not null as held from public.leads where id = $1", [leadId]);
    expect(rows[0]?.held).toBe(false);
  });

  it("a held invite is released once after switching messages on", async () => {
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId, "fisher@example.test");
    const client = await fx.as(officeId);
    const jobId = await win(client, leadId, "fisher@example.test", token());
    expect(await sqlState(client.query("select public.release_held_invite($1, $2)", [leadId, token()]))).toBe("22023");
    await messages(true);
    const released = await client.query<{ id: string | null }>("select public.release_held_invite($1, $2) as id", [leadId, token()]);
    expect(released.rows[0]?.id).not.toBeNull();
    const again = await client.query<{ id: string | null }>("select public.release_held_invite($1, $2) as id", [leadId, token()]);
    expect(again.rows[0]?.id).toBeNull();
    expect(await count("select count(*) as n from public.invitations where job_id = $1", [jobId])).toBe(1);
  });

  it("a lost lead cannot be won", async () => {
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId);
    const client = await fx.as(officeId);
    await client.query("select public.lose_lead($1, 'price', null)", [leadId]);
    expect(await sqlState(win(client, leadId))).toBe("22023");
  });

  it("crew cannot win a lead", async () => {
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId);
    expect(await sqlState(win(await fx.as(await fx.person("crew")), leadId))).toBe("42501");
  });
});
