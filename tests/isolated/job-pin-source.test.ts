// 0021 on a throwaway Postgres: site_pin_source records how a pin was set (spec 2026-12-10 §5). Since 0024 the pin
// and its source live on the job's property (Phase 2 spec §5); the rules are the same.
// Fixtures use the superuser; every assertion runs as the app's roles.
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let started: IsolatedDatabase | undefined;

function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}

beforeAll(async () => {
  started = await startIsolatedDatabase();
});

afterAll(async () => {
  await started?.stop();
});

async function person(role: "office" | "crew"): Promise<string> {
  const db = database().admin;
  const id = randomUUID();
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@example.test`]);
  await db.query("insert into public.profiles (id, role, display_name) values ($1, $2, $3)", [id, role, `${role} person`]);
  return id;
}

/** A job's property (0024), the row that holds the pin. */
async function job(): Promise<string> {
  const { rows } = await database().admin.query<{ id: string }>("insert into public.properties (address_line1) values ('9 Pin St') returning id");
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("property not created");
  await database().admin.query("insert into public.jobs (name, property_id) values ('Pin Source Test', $1)", [id]);
  return id;
}

async function as(userId: string): Promise<Client> {
  return database().connectAs(userId);
}

async function errorCode(run: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await run();
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return undefined;
}

async function storedSource(id: string): Promise<string | null | undefined> {
  const { rows } = await database().admin.query<{ site_pin_source: string | null }>(
    "select site_pin_source from public.properties where id = $1",
    [id],
  );
  return rows[0]?.site_pin_source;
}

describe("property pin source (0021, on properties since 0024)", () => {
  it("office saves a pin with its source", async () => {
    const office = await as(await person("office"));
    const id = await job();
    const { rowCount } = await office.query(
      "update public.properties set site_lat = 40.2015, site_lng = -77.1889, site_pin_source = 'hand' where id = $1",
      [id],
    );
    expect(rowCount).toBe(1);
    expect(await storedSource(id)).toBe("hand");
  });

  it("office creates a property with its pin and source", async () => {
    const office = await as(await person("office"));
    const { rows } = await office.query<{ id: string }>(
      "insert into public.properties (address_line1, site_lat, site_lng, site_pin_source) values ('1 Created St', 39.1847, -78.1653, 'address') returning id",
    );
    const id = rows[0]?.id;
    expect(id).toBeDefined();
    expect(await storedSource(id ?? "")).toBe("address");
  });

  it("refuses a source that isn't address or hand", async () => {
    const office = await as(await person("office"));
    const id = await job();
    expect(
      await errorCode(() =>
        office.query("update public.properties set site_lat = 40.2015, site_lng = -77.1889, site_pin_source = 'gps' where id = $1", [id]),
      ),
    ).toBe("23514");
  });

  it("refuses a source without a pin", async () => {
    const office = await as(await person("office"));
    const id = await job();
    expect(await errorCode(() => office.query("update public.properties set site_pin_source = 'address' where id = $1", [id]))).toBe("23514");
  });

  it("refuses removing the pin but keeping its source", async () => {
    const office = await as(await person("office"));
    const id = await job();
    await office.query("update public.properties set site_lat = 40.2015, site_lng = -77.1889, site_pin_source = 'address' where id = $1", [id]);
    expect(
      await errorCode(() => office.query("update public.properties set site_lat = null, site_lng = null where id = $1", [id])),
    ).toBe("23514");
  });

  it("an existing pin with no recorded source is allowed (pins saved before 10 Dec)", async () => {
    const office = await as(await person("office"));
    const id = await job();
    const { rowCount } = await office.query("update public.properties set site_lat = 40.2015, site_lng = -77.1889 where id = $1", [id]);
    expect(rowCount).toBe(1);
    expect(await storedSource(id)).toBeNull();
  });

  it("crew cannot change it", async () => {
    const crewId = await person("crew");
    const id = await job();
    const { rows: jobRows } = await database().admin.query<{ id: string }>("select id from public.jobs where property_id = $1", [id]);
    await database().admin.query("insert into public.job_members (job_id, user_id, job_role) values ($1, $2, 'crew')", [jobRows[0]?.id, crewId]);
    const crew = await as(crewId);
    const { rowCount } = await crew.query(
      "update public.properties set site_lat = 40.2015, site_lng = -77.1889, site_pin_source = 'hand' where id = $1",
      [id],
    );
    expect(rowCount).toBe(0);
    expect(await storedSource(id)).toBeNull();
  });

  it("changes are audited", async () => {
    const office = await as(await person("office"));
    const id = await job();
    await office.query("update public.properties set site_lat = 40.2015, site_lng = -77.1889, site_pin_source = 'address' where id = $1", [id]);
    const { rows } = await database().admin.query<{ after: { site_pin_source?: string } }>(
      "select after from public.audit_log where table_name = 'properties' and row_id = $1 and action = 'update'",
      [id],
    );
    expect(rows.some((r) => r.after.site_pin_source === "address")).toBe(true);
  });
});
