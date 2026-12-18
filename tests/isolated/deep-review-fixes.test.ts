// Phase 2 deep review (10 Dec 2026, migration 0029): each finding pinned by a test before its fix. Throwaway Postgres.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addressKey } from "~/lib/job-site";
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

async function newLead(actorId: string, ownerId: string = actorId): Promise<string> {
  const { rows } = await (await fx.as(actorId)).query<{ id: string }>(
    `select public.create_lead(p_customer_name => 'Ray Keller', p_phone => '7175550199',
       p_address => '{"address_line1":"14 Pine St","city":"Carlisle"}', p_description => 'Bathroom', p_source => 'repeat_customer',
       p_owner => $1, p_next_step => 'Call back', p_next_step_due => now() + interval '30 days') as id`,
    [ownerId],
  );
  return rows[0]?.id ?? "";
}

async function leadRow(id: string) {
  const { rows } = await database().admin.query<{ stage: string; owner_id: string }>("select stage, owner_id from public.leads where id = $1", [id]);
  const row = rows[0];
  if (row === undefined) throw new Error("lead not found");
  return row;
}

async function activity(leadId: string): Promise<string[]> {
  const { rows } = await database().admin.query<{ body: string }>(
    "select body from public.lead_activities where lead_id = $1 order by created_at",
    [leadId],
  );
  return rows.map((r) => r.body);
}

describe("deep review: row rules check the role once per query, not once per row", () => {
  const tables = ["audit_log", "audit_field_policy", "customers", "properties", "leads", "lead_activities", "site_visits", "company_lead_settings"];

  it("every rule on these tables wraps its role check in a sub-select", async () => {
    const { rows } = await database().admin.query<{ tablename: string; policyname: string; qual: string | null; with_check: string | null }>(
      "select tablename, policyname, qual, with_check from pg_policies where schemaname = 'public' and tablename = any($1)",
      [tables],
    );
    expect(rows.length).toBeGreaterThanOrEqual(tables.length);
    for (const row of rows) {
      for (const expression of [row.qual, row.with_check]) {
        if (expression === null) continue;
        // What is left once every "( SELECT fn() AS fn)" is removed must not call the role functions directly.
        const bare = expression.replace(/\(\s*SELECT\s+(?:public\.)?(?:is_org_staff|app_role)\(\)\s+AS\s+\w+\)/g, "");
        expect(bare, `${row.tablename}.${row.policyname}`).not.toMatch(/(?:is_org_staff|app_role)\(\)/);
      }
    }
  });

  it("crew reading the audit log gets a plan that checks the role once", async () => {
    const crew = await fx.as(await fx.person("crew"));
    const { rows } = await crew.query<{ "QUERY PLAN": string }>("explain select id from public.audit_log limit 1");
    const plan = rows.map((r) => r["QUERY PLAN"]).join("\n");
    expect(plan).toMatch(/InitPlan/);
  });
});

describe("deep review: an open lead always has an owner who can open leads", () => {
  it("reopening a lost lead whose owner has since been disabled gives it to the person reopening", async () => {
    const owner = await fx.person("owner");
    const leaver = await fx.person("office");
    const reopener = await fx.person("office");
    const id = await newLead(leaver);
    await (await fx.as(leaver)).query("select public.lose_lead($1, 'timing')", [id]);
    await (await fx.as(owner)).query("select public.set_user_status($1, 'disabled')", [leaver]);
    expect((await leadRow(id)).owner_id).toBe(leaver);
    await (await fx.as(reopener)).query("select public.reopen_lead($1, 'Call in spring', now() + interval '1 day')", [id]);
    const row = await leadRow(id);
    expect(row.stage).toBe("new");
    expect(row.owner_id).toBe(reopener);
    expect((await activity(id)).some((b) => b.startsWith("Given to"))).toBe(true);
  });

  it("reopening keeps an owner who can still open leads", async () => {
    const owner = await fx.person("office");
    const reopener = await fx.person("office");
    const id = await newLead(owner);
    await (await fx.as(owner)).query("select public.lose_lead($1, 'timing')", [id]);
    await (await fx.as(reopener)).query("select public.reopen_lead($1, 'Call in spring', now() + interval '1 day')", [id]);
    expect((await leadRow(id)).owner_id).toBe(owner);
  });

  it("an owner can't move themselves to crew while they own open leads", async () => {
    await fx.person("owner");
    const me = await fx.person("owner");
    await newLead(me);
    expect(await sqlState((await fx.as(me)).query("select public.set_user_role($1, 'crew')", [me]))).toBe("22023");
    const { rows } = await database().admin.query<{ role: string }>("select role from public.profiles where id = $1", [me]);
    expect(rows[0]?.role).toBe("owner");
  });

  it("an owner can't disable themselves while they own open leads", async () => {
    await fx.person("owner");
    const me = await fx.person("owner");
    await newLead(me);
    expect(await sqlState((await fx.as(me)).query("select public.set_user_status($1, 'disabled')", [me]))).toBe("22023");
  });

  it("with no open leads the same change goes through", async () => {
    await fx.person("owner");
    const me = await fx.person("owner");
    await (await fx.as(me)).query("select public.set_user_role($1, 'crew')", [me]);
    const { rows } = await database().admin.query<{ role: string }>("select role from public.profiles where id = $1", [me]);
    expect(rows[0]?.role).toBe("crew");
  });
});

describe("deep review: Win cancels a booked site visit", () => {
  it("the visit is cancelled and the activity says why", async () => {
    const office = await fx.person("office");
    const id = await newLead(office);
    const client = await fx.as(office);
    await client.query("select public.book_site_visit($1, now() + interval '3 days')", [id]);
    await client.query("select public.win_lead($1, 'Keller Bathroom')", [id]);
    const { rows } = await database().admin.query<{ status: string }>("select status from public.site_visits where lead_id = $1", [id]);
    expect(rows.map((r) => r.status)).toEqual(["cancelled"]);
    expect(await activity(id)).toContain("Site visit cancelled: the lead was won");
  });
});

describe("deep review: a won lead whose job was deleted can be won again", () => {
  it("Win after the job was deleted makes a new job", async () => {
    const office = await fx.person("office");
    const id = await newLead(office);
    const client = await fx.as(office);
    const first = (await client.query<{ job: string }>("select public.win_lead($1, 'Keller Bathroom') as job", [id])).rows[0]?.job;
    await client.query("select public.delete_job($1)", [first]);
    expect((await leadRow(id)).stage).toBe("won");
    const second = (await client.query<{ job: string }>("select public.win_lead($1, 'Keller Bathroom') as job", [id])).rows[0]?.job;
    expect(second).toBeDefined();
    expect(second).not.toBe(first);
  });
});

describe("deep review: changing a visit without notes keeps its notes", () => {
  it("Done with no notes keeps them; an empty note clears them", async () => {
    const office = await fx.person("office");
    const id = await newLead(office);
    const client = await fx.as(office);
    const visit = (
      await client.query<{ id: string }>("select public.book_site_visit($1, now() + interval '3 days', 60, 'Gate code 12') as id", [id])
    ).rows[0]?.id;
    await client.query("select public.update_site_visit($1, 'done')", [visit]);
    const kept = await database().admin.query<{ notes: string | null }>("select notes from public.site_visits where id = $1", [visit]);
    expect(kept.rows[0]?.notes).toBe("Gate code 12");
    await client.query("select public.update_site_visit($1, 'done', null, '')", [visit]);
    const cleared = await database().admin.query<{ notes: string | null }>("select notes from public.site_visits where id = $1", [visit]);
    expect(cleared.rows[0]?.notes).toBeNull();
  });
});

describe("deep review: proposal nudge after 10 days by default", () => {
  it("a new installation starts at 10 days", async () => {
    const { rows } = await database().admin.query<{ days: number; fallback: string }>(
      `select s.proposal_nudge_days as days, c.column_default as fallback
       from public.company_lead_settings s, information_schema.columns c
       where c.table_schema = 'public' and c.table_name = 'company_lead_settings' and c.column_name = 'proposal_nudge_days'`,
    );
    expect(rows[0]?.days).toBe(10);
    expect(rows[0]?.fallback).toBe("10");
  });
});

describe("deep review: a new job and its house are saved together", () => {
  const site = { address_line1: "50 W High St", city: "Carlisle", region: "PA", postal_code: "17013", site_lat: 40.2015, site_lng: -77.1903, site_pin_source: "address" };

  it("office creates a job with its house in one call", async () => {
    const office = await fx.as(await fx.person("office"));
    const { rows } = await office.query<{ id: string }>("select public.create_job('High St Porch', 'scheduled', $1, p_customer_name => 'Test Client', p_phone => '7175550100') as id", [JSON.stringify(site)]);
    const job = await database().admin.query<{ name: string; status: string; city: string; site_lat: string }>(
      "select j.name, j.status, p.city, p.site_lat from public.jobs j join public.properties p on p.id = j.property_id where j.id = $1",
      [rows[0]?.id],
    );
    expect(job.rows[0]).toMatchObject({ name: "High St Porch", status: "scheduled", city: "Carlisle" });
    expect(Number(job.rows[0]?.site_lat)).toBeCloseTo(40.2015);
  });

  it("a job with no address gets no house", async () => {
    const office = await fx.as(await fx.person("office"));
    const { rows } = await office.query<{ id: string }>("select public.create_job('Bare Job', 'pre_construction', '{}', p_customer_name => 'Test Client', p_phone => '7175550100') as id");
    const job = await database().admin.query<{ property_id: string | null }>("select property_id from public.jobs where id = $1", [rows[0]?.id]);
    expect(job.rows[0]?.property_id).toBeNull();
  });

  it("a refused job leaves no house behind", async () => {
    const office = await fx.as(await fx.person("office"));
    const before = Number((await database().admin.query<{ n: string }>("select count(*) as n from public.properties")).rows[0]?.n);
    expect(await sqlState(office.query("select public.create_job('Bad Status', 'not_a_status', $1, p_customer_name => 'Test Client', p_phone => '7175550100')", [JSON.stringify(site)]))).toBe("23514");
    const after = Number((await database().admin.query<{ n: string }>("select count(*) as n from public.properties")).rows[0]?.n);
    expect(after).toBe(before);
  });

  it("crew cannot create a job", async () => {
    const crew = await fx.as(await fx.person("crew"));
    expect(await sqlState(crew.query("select public.create_job('Crew Job', 'pre_construction', '{}')"))).toBe("42501");
  });

  it("nobody moves a job to another house by writing the job row directly", async () => {
    const office = await fx.as(await fx.person("office"));
    const jobId = await fx.job();
    const { rows } = await database().admin.query<{ id: string }>("insert into public.properties (address_line1) values ('1 Elm St') returning id");
    expect(await sqlState(office.query("update public.jobs set property_id = $1 where id = $2", [rows[0]?.id, jobId]))).toBe("42501");
  });
});

describe("deep review: the database's house key matches the app's for unusual spaces and letters", () => {
  const cases = [
    { name: "a tab inside the street", site: { address_line1: "214\tWalnut St", city: "Carlisle", region: "PA", postal_code: "17013" } },
    { name: "a no-break space inside the street", site: { address_line1: "214 Walnut St", city: "Carlisle", region: "PA", postal_code: "17013" } },
    { name: "no-break spaces around the town", site: { address_line1: "214 Walnut St", city: " Carlisle ", region: "PA", postal_code: "17013" } },
    { name: "a town of only special spaces", site: { address_line1: "214 Walnut St", city: " ", region: "PA", postal_code: "" } },
    { name: "accented capitals", site: { address_line1: "12 ÉCOLE Rd", city: "Mont Alto", region: "PA", postal_code: "17237" } },
  ];
  for (const c of cases) {
    it(c.name, async () => {
      const { rows } = await database().admin.query<{ key: string }>("select public.address_key($1, $2, $3, $4) as key", [
        c.site.address_line1,
        c.site.city,
        c.site.region,
        c.site.postal_code,
      ]);
      expect(rows[0]?.key).toBe(addressKey({ ...c.site, address_line2: null }));
    });
  }
});
