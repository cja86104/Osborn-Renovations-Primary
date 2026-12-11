// 0025 on a throwaway Postgres: leads, activity, site visits, lead settings and the lead functions (Phase 2 spec
// §5–§6). Fixtures use the superuser; every assertion runs as the app's roles.
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
});
afterAll(async () => {
  await started?.stop();
});

const ADDRESS = { address_line1: "221 Walnut Bottom Rd", city: "Mechanicsburg", region: "PA", postal_code: "17055" };
const TOMORROW = () => new Date(Date.now() + 86_400_000).toISOString();

type LeadInput = {
  customer?: string | null;
  name?: string;
  phone?: string | null;
  email?: string | null;
  property?: string | null;
  address?: Record<string, unknown>;
  description?: string;
  source?: string;
  referredBy?: string | null;
  sourceNote?: string | null;
  owner: string;
  nextStep?: string | null;
  nextStepDue?: string | null;
};

async function createLead(client: Client, input: LeadInput): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `select public.create_lead(p_customer => $1, p_customer_name => $2, p_phone => $3, p_email => $4, p_property => $5,
       p_address => $6, p_description => $7, p_source => $8, p_referred_by => $9, p_source_note => $10, p_owner => $11,
       p_next_step => $12, p_next_step_due => $13) as id`,
    [
      input.customer ?? null,
      input.name ?? "Dana Miller",
      input.phone === undefined ? "7175550148" : input.phone,
      input.email ?? null,
      input.property ?? null,
      JSON.stringify(input.address ?? ADDRESS),
      input.description ?? "Kitchen remodel",
      input.source ?? "repeat_customer",
      input.referredBy ?? null,
      input.sourceNote ?? null,
      input.owner,
      input.nextStep === undefined ? "Call back" : input.nextStep,
      input.nextStepDue === undefined ? TOMORROW() : input.nextStepDue,
    ],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("lead not created");
  return id;
}

async function lead(id: string) {
  const { rows } = await database().admin.query<{
    stage: string;
    owner_id: string;
    customer_id: string;
    property_id: string;
    stall_reminded_at: string | null;
    overdue_reminded_at: string | null;
    next_step: string | null;
  }>("select * from public.leads where id = $1", [id]);
  const row = rows[0];
  if (row === undefined) throw new Error("lead not found");
  return row;
}

async function activities(leadId: string): Promise<{ kind: string; body: string }[]> {
  const { rows } = await database().admin.query<{ kind: string; body: string }>(
    "select kind, body from public.lead_activities where lead_id = $1 order by created_at, id",
    [leadId],
  );
  return rows;
}

async function notificationsFor(userId: string, kind: string): Promise<number> {
  const { rows } = await database().admin.query<{ n: string }>(
    "select count(*) as n from public.notifications where recipient_id = $1 and kind = $2",
    [userId, kind],
  );
  return Number(rows[0]?.n ?? 0);
}

async function customer(name: string): Promise<string> {
  const { rows } = await database().admin.query<{ id: string }>(
    "insert into public.customers (display_name, phone) values ($1, '7175550100') returning id",
    [name],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("customer not created");
  return id;
}

describe("create_lead", () => {
  it("office adds a lead with a new customer and property; other staff are told, the actor is not", async () => {
    const officeId = await fx.person("office");
    const ownerId = await fx.person("owner");
    const id = await createLead(await fx.as(officeId), { owner: officeId });
    const row = await lead(id);
    expect(row.stage).toBe("new");
    expect(row.owner_id).toBe(officeId);
    const { rows } = await database().admin.query<{ address_line1: string; customer_id: string }>(
      "select address_line1, customer_id from public.properties where id = $1",
      [row.property_id],
    );
    expect(rows[0]).toEqual({ address_line1: ADDRESS.address_line1, customer_id: row.customer_id });
    expect(await activities(id)).toEqual([{ kind: "system", body: "Lead added" }]);
    expect(await notificationsFor(ownerId, "lead_created")).toBeGreaterThanOrEqual(1);
    expect(await notificationsFor(officeId, "lead_created")).toBe(0);
  });

  it("a referral needs a referrer that is a different customer", async () => {
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    expect(await sqlState(createLead(client, { owner: officeId, source: "referral" }))).toBe("23514");
    const self = await customer("Self Referrer");
    expect(await sqlState(createLead(client, { owner: officeId, source: "referral", customer: self, referredBy: self }))).toBe("23514");
    const ann = await customer("Ann Lopez");
    const id = await createLead(client, { owner: officeId, source: "referral", referredBy: ann });
    expect((await lead(id)).stage).toBe("new");
  });

  it("other needs a source note", async () => {
    const officeId = await fx.person("office");
    expect(await sqlState(createLead(await fx.as(officeId), { owner: officeId, source: "other" }))).toBe("23514");
  });

  it("an open lead needs a next step and a due time", async () => {
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    expect(await sqlState(createLead(client, { owner: officeId, nextStep: null }))).toBe("23514");
    expect(await sqlState(createLead(client, { owner: officeId, nextStepDue: null }))).toBe("23514");
  });

  it("the owner must be an active owner or office person", async () => {
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    expect(await sqlState(createLead(client, { owner: await fx.person("crew") }))).toBe("22023");
    expect(await sqlState(createLead(client, { owner: await fx.person("office", { status: "disabled" }) }))).toBe("22023");
  });

  it("a new property needs a street address", async () => {
    const officeId = await fx.person("office");
    expect(await sqlState(createLead(await fx.as(officeId), { owner: officeId, address: { city: "Carlisle" } }))).toBe("22023");
  });

  it("a matching property with no customer is attached to this customer", async () => {
    const officeId = await fx.person("office");
    const { rows } = await database().admin.query<{ id: string }>("insert into public.properties (address_line1) values ('7 Moved St') returning id");
    const property = rows[0]?.id ?? "";
    const id = await createLead(await fx.as(officeId), { owner: officeId, property });
    const row = await lead(id);
    expect(row.property_id).toBe(property);
    const { rows: after } = await database().admin.query<{ customer_id: string }>("select customer_id from public.properties where id = $1", [property]);
    expect(after[0]?.customer_id).toBe(row.customer_id);
  });

  it("another customer's property is copied for this customer, not taken", async () => {
    const officeId = await fx.person("office");
    const seller = await customer("Old Owner");
    const { rows } = await database().admin.query<{ id: string }>(
      "insert into public.properties (customer_id, address_line1, site_lat, site_lng, site_pin_source) values ($1, '8 Sold St', 40.2, -77.2, 'address') returning id",
      [seller],
    );
    const property = rows[0]?.id ?? "";
    const id = await createLead(await fx.as(officeId), { owner: officeId, property });
    const row = await lead(id);
    expect(row.property_id).not.toBe(property);
    const { rows: copy } = await database().admin.query<{ customer_id: string; address_line1: string; site_pin_source: string }>(
      "select customer_id, address_line1, site_pin_source from public.properties where id = $1",
      [row.property_id],
    );
    expect(copy[0]).toEqual({ customer_id: row.customer_id, address_line1: "8 Sold St", site_pin_source: "address" });
    const { rows: original } = await database().admin.query<{ customer_id: string }>("select customer_id from public.properties where id = $1", [property]);
    expect(original[0]?.customer_id).toBe(seller);
  });
});

describe("working a lead", () => {
  it("a stage change resets the stall mark and logs activity", async () => {
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    const id = await createLead(client, { owner: officeId });
    await database().admin.query("update public.leads set stall_reminded_at = now() where id = $1", [id]);
    await client.query("select public.set_lead_stage($1, 'contacted')", [id]);
    const row = await lead(id);
    expect(row.stage).toBe("contacted");
    expect(row.stall_reminded_at).toBeNull();
    expect(await activities(id)).toContainEqual({ kind: "stage", body: "Moved to Contacted" });
  });

  it("won and lost are not set through set_lead_stage", async () => {
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    const id = await createLead(client, { owner: officeId });
    expect(await sqlState(client.query("select public.set_lead_stage($1, 'won')", [id]))).toBe("22023");
    expect(await sqlState(client.query("select public.set_lead_stage($1, 'lost')", [id]))).toBe("22023");
  });

  it("a new next step clears the overdue mark", async () => {
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    const id = await createLead(client, { owner: officeId });
    await database().admin.query("update public.leads set overdue_reminded_at = now() where id = $1", [id]);
    await client.query("select public.set_lead_next_step($1, 'Send photos', $2)", [id, TOMORROW()]);
    const row = await lead(id);
    expect(row.next_step).toBe("Send photos");
    expect(row.overdue_reminded_at).toBeNull();
  });

  it("giving a lead to someone tells them", async () => {
    const officeId = await fx.person("office");
    const ownerId = await fx.person("owner");
    const client = await fx.as(officeId);
    const id = await createLead(client, { owner: officeId });
    await client.query("select public.set_lead_owner($1, $2)", [id, ownerId]);
    expect((await lead(id)).owner_id).toBe(ownerId);
    expect(await notificationsFor(ownerId, "lead_assigned")).toBe(1);
  });

  it("notes and calls are added; other kinds are refused", async () => {
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    const id = await createLead(client, { owner: officeId });
    await client.query("select public.add_lead_note($1, 'call', 'Wants white shaker cabinets')", [id]);
    expect(await activities(id)).toContainEqual({ kind: "call", body: "Wants white shaker cabinets" });
    expect(await sqlState(client.query("select public.add_lead_note($1, 'stage', 'x')", [id]))).toBe("22023");
  });

  it("booking a visit moves Contacted to Site visit; a second scheduled visit is refused", async () => {
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    const id = await createLead(client, { owner: officeId });
    await client.query("select public.set_lead_stage($1, 'contacted')", [id]);
    await client.query("select public.book_site_visit($1, $2, 60, null)", [id, TOMORROW()]);
    expect((await lead(id)).stage).toBe("site_visit");
    expect(await sqlState(client.query("select public.book_site_visit($1, $2, 60, null)", [id, TOMORROW()]))).toBe("23505");
  });

  it("lose needs a reason; Other needs a note; a lost lead's visits are cancelled", async () => {
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    const id = await createLead(client, { owner: officeId });
    await client.query("select public.book_site_visit($1, $2, 60, null)", [id, TOMORROW()]);
    expect(await sqlState(client.query("select public.lose_lead($1, null, null)", [id]))).toBe("23514");
    expect(await sqlState(client.query("select public.lose_lead($1, 'other', null)", [id]))).toBe("23514");
    await client.query("select public.lose_lead($1, 'price', 'Came in over the other bid')", [id]);
    const row = await lead(id);
    expect(row.stage).toBe("lost");
    expect(row.next_step).toBeNull();
    const { rows } = await database().admin.query<{ status: string }>("select status from public.site_visits where lead_id = $1", [id]);
    expect(rows.map((r) => r.status)).toEqual(["cancelled"]);
  });

  it("a lost lead can be reopened with a next step", async () => {
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    const id = await createLead(client, { owner: officeId });
    await client.query("select public.lose_lead($1, 'timing', null)", [id]);
    await client.query("select public.reopen_lead($1, 'Call in spring', $2)", [id, TOMORROW()]);
    const row = await lead(id);
    expect(row.stage).toBe("new");
    expect(row.next_step).toBe("Call in spring");
  });

  it("disabling a lead owner hands their open leads to the person disabling them", async () => {
    const leaver = await fx.person("office");
    const ownerId = await fx.person("owner");
    const id = await createLead(await fx.as(leaver), { owner: leaver });
    await (await fx.as(ownerId)).query("select public.set_user_status($1, 'disabled')", [leaver]);
    expect((await lead(id)).owner_id).toBe(ownerId);
    expect(await notificationsFor(ownerId, "lead_assigned")).toBeGreaterThanOrEqual(1);
  });

  it("moving a lead owner to crew hands their open leads to the owner making the change", async () => {
    const mover = await fx.person("office");
    const ownerId = await fx.person("owner");
    const id = await createLead(await fx.as(mover), { owner: mover });
    await (await fx.as(ownerId)).query("select public.set_user_role($1, 'crew')", [mover]);
    expect((await lead(id)).owner_id).toBe(ownerId);
  });
});

describe("lead settings", () => {
  it("start with the agreed waits and homeowner messages off", async () => {
    const office = await fx.as(await fx.person("office"));
    const { rows } = await office.query("select * from public.company_lead_settings");
    expect(rows[0]).toMatchObject({
      wait_new: 1,
      wait_contacted: 3,
      wait_site_visit: 1,
      wait_estimating: 5,
      wait_proposal_sent: 7,
      homeowner_messages_enabled: false,
      // 10 days since 0029 (Chris, deep review).
      proposal_nudge_days: 10,
    });
  });

  it("office can change a wait; 0 and 61 are refused", async () => {
    const office = await fx.as(await fx.person("office"));
    const { rowCount } = await office.query("update public.company_lead_settings set wait_contacted = 4");
    expect(rowCount).toBe(1);
    expect(await sqlState(office.query("update public.company_lead_settings set wait_new = 0"))).toBe("23514");
    expect(await sqlState(office.query("update public.company_lead_settings set wait_new = 61"))).toBe("23514");
    await office.query("update public.company_lead_settings set wait_contacted = 3");
  });
});

describe("only owner and office reach leads", () => {
  it("crew, crew lead, sub and homeowner see no leads, activity, visits or lead settings and cannot call a lead function", async () => {
    const officeId = await fx.person("office");
    const id = await createLead(await fx.as(officeId), { owner: officeId });
    for (const role of ["crew", "crew_lead", "sub", "homeowner"] as const) {
      const client = await fx.as(await fx.person(role));
      for (const table of ["leads", "lead_activities", "site_visits", "company_lead_settings"]) {
        expect((await client.query(`select * from public.${table}`)).rows).toEqual([]);
      }
      expect(await sqlState(client.query("select public.set_lead_stage($1, 'contacted')", [id]))).toBe("42501");
      expect(await sqlState(client.query("select public.add_lead_note($1, 'note', 'x')", [id]))).toBe("42501");
      // RLS hides the row, so the update matches nothing (no error, nothing changed).
      expect((await client.query("update public.company_lead_settings set wait_new = 2")).rowCount).toBe(0);
      const { rowCount } = await client.query("update public.leads set stage = 'won' where id = $1", [id]).catch(() => ({ rowCount: 0 }));
      expect(rowCount ?? 0).toBe(0);
    }
  });

  it("office cannot change a lead's stage by writing the row directly", async () => {
    const officeId = await fx.person("office");
    const client = await fx.as(officeId);
    const id = await createLead(client, { owner: officeId });
    expect(await sqlState(client.query("update public.leads set stage = 'won' where id = $1", [id]))).toBe("42501");
  });
});
