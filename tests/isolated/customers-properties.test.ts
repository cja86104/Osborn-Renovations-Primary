// 0024 on a throwaway Postgres: customers and properties; each Phase 1 job's address and pin move to a property
// (Phase 2 spec §5, approach A). Fixtures use the superuser; access checks run as the app's roles.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addressKey } from "~/lib/job-site";
import { fixtures, sqlState } from "./support/fixtures";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let before: IsolatedDatabase | undefined;
let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
const fx = fixtures(database);

type JobRow = { id: string; line1: string | null; city: string | null; lat: number | null; lng: number | null; source: string | null };
const moved: JobRow[] = [];
let emptyJob = "";

beforeAll(async () => {
  // The move: a database at 0023 with Phase 1 jobs, then 0024 applied to it.
  before = await startIsolatedDatabase("0023");
  const db = before.admin;
  const insert = async (values: unknown[]) => {
    const { rows } = await db.query<{ id: string }>(
      `insert into public.jobs (name, address_line1, city, region, postal_code, site_lat, site_lng, site_pin_source)
       values ('Move Test', $1, $2, $3, $4, $5, $6, $7) returning id`,
      values,
    );
    const id = rows[0]?.id;
    if (id === undefined) throw new Error("job not created");
    return id;
  };
  moved.push({ id: await insert(["50 W High St", "Carlisle", "PA", "17013", 40.201506, -77.190309, "address"]), line1: "50 W High St", city: "Carlisle", lat: 40.201506, lng: -77.190309, source: "address" });
  moved.push({ id: await insert(["9 Elm St", "Enola", "PA", null, null, null, null]), line1: "9 Elm St", city: "Enola", lat: null, lng: null, source: null });
  moved.push({ id: await insert([null, null, null, null, 40.1, -77.1, "hand"]), line1: null, city: null, lat: 40.1, lng: -77.1, source: "hand" });
  emptyJob = await insert([null, null, null, null, null, null, null]);
  await db.query(await readFile(join(process.cwd(), "supabase", "migrations", "0024_customers_properties.sql"), "utf8"));
  started = await startIsolatedDatabase();
});

afterAll(async () => {
  await before?.stop();
  await started?.stop();
});

describe("moving job sites into properties", () => {
  it("moves each job site into its own property, partial sites included", async () => {
    const db = before?.admin;
    if (db === undefined) throw new Error("no database");
    for (const job of moved) {
      const { rows } = await db.query<{ line1: string | null; city: string | null; lat: string | null; lng: string | null; source: string | null }>(
        `select p.address_line1 as line1, p.city, p.site_lat as lat, p.site_lng as lng, p.site_pin_source as source
         from public.jobs j join public.properties p on p.id = j.property_id where j.id = $1`,
        [job.id],
      );
      expect(rows).toHaveLength(1);
      const row = rows[0];
      expect(row?.line1).toBe(job.line1);
      expect(row?.city).toBe(job.city);
      expect(row?.lat === null || row?.lat === undefined ? null : Number(row.lat)).toBe(job.lat);
      expect(row?.lng === null || row?.lng === undefined ? null : Number(row.lng)).toBe(job.lng);
      expect(row?.source).toBe(job.source);
    }
    const { rows: empty } = await db.query<{ property_id: string | null }>("select property_id from public.jobs where id = $1", [emptyJob]);
    expect(empty[0]?.property_id).toBeNull();
    const { rows: count } = await db.query<{ n: string }>("select count(*) as n from public.properties");
    expect(Number(count[0]?.n)).toBe(3);
  });

  it("drops the address and pin columns from jobs", async () => {
    const { rows } = await (before?.admin ?? database().admin).query(
      "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'jobs' and column_name in ('address_line1', 'site_lat', 'site_pin_source')",
    );
    expect(rows).toEqual([]);
  });
});

describe("customers and properties", () => {
  it("address_key matches the app's addressKey", async () => {
    const site = { address_line1: " 214  WALNUT st", address_line2: "Rear entrance", city: "Carlisle", region: "PA", postal_code: "17013" };
    const { rows } = await database().admin.query<{ key: string }>("select public.address_key($1, $2, $3, $4) as key", [
      site.address_line1,
      site.city,
      site.region,
      site.postal_code,
    ]);
    expect(rows[0]?.key).toBe(addressKey(site));
    const { rows: short } = await database().admin.query<{ key: string }>("select public.address_key(null, 'Carlisle', 'PA', '17013') as key");
    expect(short[0]?.key).toBe("");
  });

  it("a property stores its address_key", async () => {
    const { rows } = await database().admin.query<{ address_key: string }>(
      "insert into public.properties (address_line1, city, region, postal_code) values ('214 Walnut St', 'Carlisle', 'PA', '17013') returning address_key",
    );
    expect(rows[0]?.address_key).toBe("214 walnut st, carlisle, pa 17013");
  });

  it("a customer needs a phone or an email", async () => {
    expect(await sqlState(database().admin.query("insert into public.customers (display_name) values ('No Contact')"))).toBe("23514");
  });

  it("office can add and read customers and properties", async () => {
    const office = await fx.as(await fx.person("office"));
    const { rows } = await office.query<{ id: string }>(
      "insert into public.customers (display_name, phone) values ('Dana Miller', '7175550148') returning id",
    );
    expect(rows).toHaveLength(1);
    const { rows: property } = await office.query("insert into public.properties (customer_id, address_line1) values ($1, '1 A St') returning id", [rows[0]?.id]);
    expect(property).toHaveLength(1);
  });

  it("crew, crew lead, sub and homeowner cannot read or add customers or properties", async () => {
    await database().admin.query("insert into public.customers (display_name, email) values ('Seen By Nobody', 'x@example.test')");
    for (const role of ["crew", "crew_lead", "sub", "homeowner"] as const) {
      const client = await fx.as(await fx.person(role));
      expect((await client.query("select id from public.customers")).rows).toEqual([]);
      expect((await client.query("select id from public.properties")).rows).toEqual([]);
      expect(await sqlState(client.query("insert into public.customers (display_name, phone) values ('X', '7175550000')"))).toBe("42501");
      expect(await sqlState(client.query("insert into public.properties (address_line1) values ('X')"))).toBe("42501");
    }
  });

  it("a job member cannot read the property of their own job", async () => {
    const { rows } = await database().admin.query<{ id: string }>("insert into public.properties (address_line1) values ('2 B St') returning id");
    const jobId = await fx.job();
    await database().admin.query("update public.jobs set property_id = $1 where id = $2", [rows[0]?.id, jobId]);
    const crew = await fx.person("crew");
    await fx.member(jobId, crew);
    const client = await fx.as(crew);
    expect((await client.query("select id from public.properties")).rows).toEqual([]);
    expect((await client.query<{ property_id: string }>("select property_id from public.jobs where id = $1", [jobId])).rows[0]?.property_id).toBe(rows[0]?.id);
  });

  it("jobs.lead_id is unique", async () => {
    const constraint = await database().admin.query(
      "select 1 from pg_indexes where schemaname = 'public' and tablename = 'jobs' and indexdef ilike '%unique%lead_id%'",
    );
    expect(constraint.rows.length).toBe(1);
  });
});
