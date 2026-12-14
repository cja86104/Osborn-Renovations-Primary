// 0018 on a throwaway Postgres: job site columns, delete_job, the stricter add_job_member and the org-staff
// notifications for jobs and trade partners. Fixtures use the superuser; every assertion runs as the app's roles.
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

type Role = "owner" | "office" | "crew_lead" | "crew" | "sub" | "homeowner";

/** A signed-in person with a profile; subs get (or join) a sub company. */
async function person(role: Role, opts: { status?: "active" | "disabled"; subCompany?: string } = {}): Promise<string> {
  const db = database().admin;
  const id = randomUUID();
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@example.test`]);
  let company = opts.subCompany ?? null;
  if (role === "sub" && company === null) company = await subCompany("Pipes & Co");
  await db.query("insert into public.profiles (id, role, display_name, status, sub_company_id) values ($1, $2, $3, $4, $5)", [
    id,
    role,
    `${role} person`,
    opts.status ?? "active",
    company,
  ]);
  return id;
}

async function subCompany(name: string): Promise<string> {
  const { rows } = await database().admin.query<{ id: string }>("insert into public.sub_companies (name) values ($1) returning id", [name]);
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("sub company not created");
  return id;
}

async function job(status = "pre_construction"): Promise<string> {
  const { rows } = await database().admin.query<{ id: string }>("insert into public.jobs (name, status) values ('Site Test', $1) returning id", [
    status,
  ]);
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("job not created");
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

const SITE = {
  address_line1: "214 Walnut St",
  address_line2: "Rear entrance",
  city: "Carlisle",
  region: "PA",
  postal_code: "17013",
  site_lat: 40.201512,
  site_lng: -77.188901,
};

/** Gives a job a property (0024: the address and pin live there) and returns the property's id. */
async function siteOf(jobId: string): Promise<string> {
  const { rows } = await database().admin.query<{ id: string }>("insert into public.properties default values returning id");
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("property not created");
  await database().admin.query("update public.jobs set property_id = $1 where id = $2", [id, jobId]);
  return id;
}

describe("job site (0018; on the job's property since 0024)", () => {
  it("org staff set a job's address and pin", async () => {
    const office = await as(await person("office"));
    const id = await siteOf(await job());
    const { rowCount } = await office.query(
      `update public.properties set address_line1 = $2, address_line2 = $3, city = $4, region = $5, postal_code = $6,
         site_lat = $7, site_lng = $8 where id = $1`,
      [id, ...Object.values(SITE)],
    );
    expect(rowCount).toBe(1);
    const { rows } = await office.query(
      "select address_line1, address_line2, city, region, postal_code, site_lat::float8 as site_lat, site_lng::float8 as site_lng from public.properties where id = $1",
      [id],
    );
    expect(rows[0]).toEqual(SITE);
  });

  it("a pin needs both coordinates", async () => {
    const office = await as(await person("office"));
    const id = await siteOf(await job());
    expect(await errorCode(() => office.query("update public.properties set site_lat = 40.2 where id = $1", [id]))).toBe("23514");
  });

  it("crew cannot change a job's address", async () => {
    const crewId = await person("crew");
    const id = await siteOf(await job());
    const { rows: jobRows } = await database().admin.query<{ id: string }>("select id from public.jobs where property_id = $1", [id]);
    await database().admin.query("insert into public.job_members (job_id, user_id, job_role) values ($1, $2, 'crew')", [jobRows[0]?.id, crewId]);
    const crew = await as(crewId);
    const { rowCount } = await crew.query("update public.properties set city = 'Elsewhere' where id = $1", [id]);
    expect(rowCount).toBe(0);
    const { rows } = await database().admin.query<{ city: string | null }>("select city from public.properties where id = $1", [id]);
    expect(rows[0]?.city).toBeNull();
  });

  it("address changes are audited", async () => {
    const office = await as(await person("office"));
    const id = await siteOf(await job());
    await office.query("update public.properties set city = 'Carlisle' where id = $1", [id]);
    const { rows } = await database().admin.query<{ after: { city?: string } }>(
      "select after from public.audit_log where table_name = 'properties' and row_id = $1 and action = 'update'",
      [id],
    );
    expect(rows.some((r) => r.after.city === "Carlisle")).toBe(true);
  });
});

describe("delete_job (0018)", () => {
  it("removes an empty pre-construction job and records it", async () => {
    const office = await as(await person("office"));
    const id = await job();
    await office.query("select public.delete_job($1)", [id]);
    const { rows } = await database().admin.query("select 1 from public.jobs where id = $1", [id]);
    expect(rows).toHaveLength(0);
    const audit = await database().admin.query("select 1 from public.audit_log where table_name = 'jobs' and row_id = $1 and action = 'delete'", [id]);
    expect(audit.rows).toHaveLength(1);
  });

  it("refuses a job that ever had a member", async () => {
    const officeId = await person("office");
    const office = await as(officeId);
    const crewId = await person("crew");
    const id = await job();
    await office.query("select public.add_job_member($1, $2)", [id, crewId]);
    await office.query("select public.remove_job_member($1, $2)", [id, crewId]);
    expect(await errorCode(() => office.query("select public.delete_job($1)", [id]))).toBe("22023");
    const { rows } = await database().admin.query("select 1 from public.jobs where id = $1", [id]);
    expect(rows).toHaveLength(1);
  });

  it("refuses a scheduled job", async () => {
    const office = await as(await person("office"));
    const id = await job("scheduled");
    expect(await errorCode(() => office.query("select public.delete_job($1)", [id]))).toBe("22023");
  });

  it("refuses a job with an invitation", async () => {
    const ownerId = await person("owner");
    const id = await job();
    await database().admin.query(
      `insert into public.invitations (email, display_name, intended_role, job_id, token_hash, expires_at, invited_by)
       values ('h@example.test', 'H', 'homeowner', $1, repeat('c', 64), now() + interval '1 day', $2)`,
      [id, ownerId],
    );
    expect(await errorCode(() => as(ownerId).then((c) => c.query("select public.delete_job($1)", [id])))).toBe("22023");
  });

  it("refuses crew", async () => {
    const crew = await as(await person("crew"));
    const id = await job();
    expect(await errorCode(() => crew.query("select public.delete_job($1)", [id]))).toBe("42501");
  });

  it("reports a missing job", async () => {
    const office = await as(await person("office"));
    expect(await errorCode(() => office.query("select public.delete_job($1)", [randomUUID()]))).toBe("P0002");
  });
});

describe("add_job_member refuses people without access (0018)", () => {
  it("refuses a disabled person", async () => {
    const office = await as(await person("office"));
    const disabled = await person("crew", { status: "disabled" });
    const id = await job();
    expect(await errorCode(() => office.query("select public.add_job_member($1, $2)", [id, disabled]))).toBe("22023");
  });

  it("refuses a person at a removed company", async () => {
    const office = await as(await person("office"));
    const company = await subCompany("Removed Tile");
    const sub = await person("sub", { subCompany: company });
    await database().admin.query("update public.sub_companies set status = 'removed' where id = $1", [company]);
    const id = await job();
    expect(await errorCode(() => office.query("select public.add_job_member($1, $2)", [id, sub]))).toBe("22023");
  });

  it("still adds a person at a company marked not on a project", async () => {
    const office = await as(await person("office"));
    const company = await subCompany("Idle Electric");
    const sub = await person("sub", { subCompany: company });
    await database().admin.query("update public.sub_companies set status = 'inactive' where id = $1", [company]);
    const id = await job();
    await office.query("select public.add_job_member($1, $2)", [id, sub]);
    const { rows } = await database().admin.query("select 1 from public.job_members where job_id = $1 and user_id = $2 and removed_at is null", [id, sub]);
    expect(rows).toHaveLength(1);
  });
});

async function notificationsFor(userId: string, kind: string): Promise<{ title: string; link_path: string | null }[]> {
  const { rows } = await database().admin.query<{ title: string; link_path: string | null }>(
    "select title, link_path from public.notifications where recipient_id = $1 and kind = $2",
    [userId, kind],
  );
  return rows;
}

describe("org staff notifications (0018)", () => {
  it("job_created reaches the other org staff, not the creator", async () => {
    const creator = await person("owner");
    const otherOwner = await person("owner");
    const office = await person("office");
    const crew = await person("crew");
    const client = await as(creator);
    const { rows } = await client.query<{ id: string }>("insert into public.jobs (name) values ('Notify Kitchen') returning id");
    const id = rows[0]?.id;
    if (id === undefined) throw new Error("job not created");
    expect(await notificationsFor(otherOwner, "job_created")).toEqual(
      expect.arrayContaining([{ title: "New job: Notify Kitchen", link_path: `/office/jobs/${id}` }]),
    );
    expect((await notificationsFor(office, "job_created")).some((n) => n.link_path === `/office/jobs/${id}`)).toBe(true);
    expect((await notificationsFor(creator, "job_created")).some((n) => n.link_path === `/office/jobs/${id}`)).toBe(false);
    expect(await notificationsFor(crew, "job_created")).toHaveLength(0);
  });

  it("a job created without a signed-in person (script or fixture) notifies nobody", async () => {
    const owner = await person("owner");
    const id = await job();
    const { rows } = await database().admin.query("select 1 from public.notifications where kind = 'job_created' and entity_id = $1", [id]);
    expect(rows).toHaveLength(0);
    expect((await notificationsFor(owner, "job_created")).some((n) => n.link_path === `/office/jobs/${id}`)).toBe(false);
  });

  it("a disabled org staff member is not notified", async () => {
    const creator = await person("office");
    const disabled = await person("owner", { status: "disabled" });
    await (await as(creator)).query("insert into public.jobs (name) values ('Quiet Job')");
    expect(await notificationsFor(disabled, "job_created")).toHaveLength(0);
  });

  it("trade partner added, removed and added back notify the other org staff", async () => {
    const actorId = await person("office");
    const watcher = await person("owner");
    const actor = await as(actorId);
    // Companies are added through save_trade_partner since 0034 (no direct insert grant).
    const { rows } = await actor.query<{ id: string }>("select public.save_trade_partner(p_name => 'Keystone Plumbing', p_trade => 'Plumbing') as id");
    const id = rows[0]?.id;
    await actor.query("update public.sub_companies set status = 'removed' where id = $1", [id]);
    await actor.query("update public.sub_companies set status = 'active' where id = $1", [id]);
    await actor.query("update public.sub_companies set status = 'inactive' where id = $1", [id]);
    expect(await notificationsFor(watcher, "trade_partner_added")).toContainEqual({ title: "Trade partner added: Keystone Plumbing", link_path: "/office/trade-partners" });
    expect(await notificationsFor(watcher, "trade_partner_removed")).toContainEqual({ title: "Trade partner removed: Keystone Plumbing", link_path: "/office/trade-partners" });
    expect(await notificationsFor(watcher, "trade_partner_restored")).toContainEqual({ title: "Trade partner added back: Keystone Plumbing", link_path: "/office/trade-partners" });
    expect((await notificationsFor(watcher, "trade_partner_removed")).filter((n) => n.title.endsWith("Keystone Plumbing"))).toHaveLength(1);
    expect(await notificationsFor(actorId, "trade_partner_added")).toHaveLength(0);
  });
});

describe("review fixes (0019)", () => {
  it("a person taken off a job can be put back on it", async () => {
    const office = await as(await person("office"));
    const crewId = await person("crew");
    const id = await job();
    await office.query("select public.add_job_member($1, $2)", [id, crewId]);
    await office.query("select public.remove_job_member($1, $2)", [id, crewId]);
    await office.query("select public.add_job_member($1, $2)", [id, crewId]);
    const { rows } = await database().admin.query<{ active: string }>(
      "select count(*) filter (where removed_at is null) as active from public.job_members where job_id = $1 and user_id = $2",
      [id, crewId],
    );
    expect(rows[0]?.active).toBe("1");
  });

  it("an unknown person is reported as not found", async () => {
    const office = await as(await person("office"));
    const id = await job();
    expect(await errorCode(() => office.query("select public.add_job_member($1, $2)", [id, randomUUID()]))).toBe("P0002");
  });

  it("a job and a company with the longest allowed names still save and notify", async () => {
    const actor = await as(await person("office"));
    const watcher = await person("owner");
    const longName = "N".repeat(160);
    const created = await actor.query<{ id: string }>("insert into public.jobs (name) values ($1) returning id", [longName]);
    expect(created.rows).toHaveLength(1);
    const company = await actor.query<{ id: string }>("select public.save_trade_partner(p_name => $1) as id", [longName]);
    const companyId = company.rows[0]?.id;
    await actor.query("update public.sub_companies set status = 'removed' where id = $1", [companyId]);
    await actor.query("update public.sub_companies set status = 'active' where id = $1", [companyId]);
    for (const kind of ["job_created", "trade_partner_added", "trade_partner_removed", "trade_partner_restored"]) {
      const titles = (await notificationsFor(watcher, kind)).map((n) => n.title).filter((t) => t.includes("NNNN"));
      expect(titles, kind).toHaveLength(1);
      expect(titles[0]?.length ?? 0, kind).toBeLessThanOrEqual(160);
      expect(titles[0], kind).toMatch(/…$/);
    }
  });
});
