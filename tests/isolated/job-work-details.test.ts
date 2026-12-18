// 0033 on a throwaway Postgres: a job's work details (everyone on the job reads them) and crew notes (owner, office,
// crew and trade partners on the job; never the homeowner), written only by create_job, save_job and win_lead
// (spec docs/superpowers/specs/2026-12-13-job-work-details-design.md, Chris 13 Dec 2026).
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
  await database().admin.query(
    "insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary) values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878')",
  );
});
afterAll(async () => {
  await started?.stop();
});

const SITE = JSON.stringify({});

async function createJob(client: Client, workDetails: string | null, crewNotes: string | null): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    "select public.create_job('Hall bath', 'pre_construction', $1::jsonb, p_work_details => $2, p_crew_notes => $3, p_customer_name => 'Test Client', p_phone => '7175550100') as id",
    [SITE, workDetails, crewNotes],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("no job id");
  return id;
}

async function saveJob(client: Client, jobId: string, workDetails: string | null, crewNotes: string | null): Promise<unknown> {
  return client.query("select public.save_job($1, 'Hall bath', 'pre_construction', $2::jsonb, p_work_details => $3, p_crew_notes => $4)", [
    jobId,
    SITE,
    workDetails,
    crewNotes,
  ]);
}

async function stored(jobId: string): Promise<{ workDetails: string | null; notes: string[] }> {
  const { rows: job } = await database().admin.query<{ work_details: string | null }>("select work_details from public.jobs where id = $1", [jobId]);
  const { rows: notes } = await database().admin.query<{ body: string }>("select body from public.job_crew_notes where job_id = $1", [jobId]);
  return { workDetails: job[0]?.work_details ?? null, notes: notes.map((n) => n.body) };
}

async function notesSeenBy(userId: string, jobId: string): Promise<number> {
  const { rows } = await (await fx.as(userId)).query<{ n: string }>("select count(*) as n from public.job_crew_notes where job_id = $1", [jobId]);
  return Number(rows[0]?.n ?? -1);
}

/** A job with both fields set by an office person; returns its id. */
async function jobWithBoth(): Promise<string> {
  const officeId = await fx.person("office");
  return createJob(await fx.as(officeId), "Gut and retile the hall bath", "Lockbox 4417");
}

describe("job work details and crew notes", () => {
  it("create_job and save_job set and clear both fields in one call", async () => {
    const office = await fx.as(await fx.person("office"));
    const jobId = await createJob(office, "  Gut the hall bath\nNew tub  ", " Lockbox 4417 ");
    expect(await stored(jobId)).toEqual({ workDetails: "Gut the hall bath\nNew tub", notes: ["Lockbox 4417"] });
    await saveJob(office, jobId, "Gut the hall bath", "Dog in the yard");
    expect(await stored(jobId)).toEqual({ workDetails: "Gut the hall bath", notes: ["Dog in the yard"] });
    await saveJob(office, jobId, "   ", null);
    expect(await stored(jobId)).toEqual({ workDetails: null, notes: [] });
    await saveJob(office, jobId, "\n\t\u00a0", " \n ");
    expect(await stored(jobId)).toEqual({ workDetails: null, notes: [] });
    await saveJob(office, jobId, "\n  Tile the floor\n\n", "\u00a0Lockbox\n");
    expect(await stored(jobId)).toEqual({ workDetails: "Tile the floor", notes: ["Lockbox"] });
    // JavaScript's trim() keeps U+0085 and U+001F, so Postgres must too, whatever the database locale (review #1).
    await saveJob(office, jobId, "Tile\u001f", "Lockbox 4417\u0085");
    expect(await stored(jobId)).toEqual({ workDetails: "Tile\u001f", notes: ["Lockbox 4417\u0085"] });
  });

  it("the homeowner reads work details but never crew notes", async () => {
    const jobId = await jobWithBoth();
    const homeowner = await fx.person("homeowner");
    await fx.member(jobId, homeowner);
    const { rows } = await (await fx.as(homeowner)).query<{ work_details: string | null }>("select work_details from public.jobs where id = $1", [jobId]);
    expect(rows[0]?.work_details).toBe("Gut and retile the hall bath");
    expect(await notesSeenBy(homeowner, jobId)).toBe(0);
  });

  it("crew lead, crew and trade partner on the job read crew notes; nobody else does", async () => {
    const jobId = await jobWithBoth();
    const crewLead = await fx.person("crew_lead");
    const crew = await fx.person("crew");
    const sub = await fx.person("sub");
    const outsider = await fx.person("crew");
    for (const id of [crewLead, crew, sub]) await fx.member(jobId, id);
    expect(await notesSeenBy(crewLead, jobId)).toBe(1);
    expect(await notesSeenBy(crew, jobId)).toBe(1);
    expect(await notesSeenBy(sub, jobId)).toBe(1);
    expect(await notesSeenBy(outsider, jobId)).toBe(0);
  });

  it("a crew member taken off the job and a sub whose company is removed read no crew notes", async () => {
    const jobId = await jobWithBoth();
    const crew = await fx.person("crew");
    const sub = await fx.person("sub");
    await fx.member(jobId, crew);
    await fx.member(jobId, sub);
    await database().admin.query("update public.job_members set removed_at = now() where job_id = $1 and user_id = $2", [jobId, crew]);
    await database().admin.query(
      "update public.sub_companies set status = 'removed' where id = (select sub_company_id from public.profiles where id = $1)",
      [sub],
    );
    expect(await notesSeenBy(crew, jobId)).toBe(0);
    expect(await notesSeenBy(sub, jobId)).toBe(0);
  });

  it("only owner and office write either field", async () => {
    const jobId = await jobWithBoth();
    const crew = await fx.person("crew_lead");
    const homeowner = await fx.person("homeowner");
    await fx.member(jobId, crew);
    await fx.member(jobId, homeowner);
    const crewClient = await fx.as(crew);
    expect(await sqlState(saveJob(crewClient, jobId, "Changed", "Changed"))).toBe("42501");
    expect(await sqlState(crewClient.query("insert into public.job_crew_notes (job_id, body) values ($1, 'x')", [jobId]))).toBe("42501");
    expect(await sqlState(crewClient.query("update public.job_crew_notes set body = 'x' where job_id = $1", [jobId]))).toBe("42501");
    expect(await sqlState((await fx.as(homeowner)).query("update public.jobs set work_details = 'x' where id = $1", [jobId]))).toBe("42501");
    expect(await stored(jobId)).toEqual({ workDetails: "Gut and retile the hall bath", notes: ["Lockbox 4417"] });
  });

  it("limits are counted in characters, not bytes", async () => {
    const office = await fx.as(await fx.person("office"));
    const jobId = await createJob(office, "é".repeat(4000), "😀".repeat(2000));
    expect((await stored(jobId)).workDetails).toHaveLength(4000);
    expect(await sqlState(saveJob(office, jobId, "a".repeat(4001), null))).toBe("23514");
    expect(await sqlState(saveJob(office, jobId, null, "a".repeat(2001)))).toBe("23514");
  });

  it("win_lead fills work details from the lead's description; crew notes start empty", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const { rows } = await office.query<{ id: string }>(
      `select public.create_lead(p_customer_name => 'Dana Miller', p_phone => '7175550148', p_email => null, p_address => $2,
         p_description => 'Kitchen remodel', p_source => 'repeat_customer', p_owner => $1, p_next_step => 'Call back',
         p_next_step_due => now() + interval '1 day') as id`,
      [officeId, JSON.stringify({ address_line1: "221 Walnut Bottom Rd", city: "Mechanicsburg", region: "PA" })],
    );
    const leadId = rows[0]?.id ?? "";
    const { rows: won } = await office.query<{ id: string }>("select public.win_lead($1, 'Miller Kitchen remodel') as id", [leadId]);
    expect(await stored(won[0]?.id ?? "")).toEqual({ workDetails: "Kitchen remodel", notes: [] });
  });

  it("the audit log records both, crew notes keyed by job", async () => {
    const office = await fx.as(await fx.person("office"));
    const jobId = await createJob(office, null, null);
    await saveJob(office, jobId, "New tub", "Lockbox 4417");
    const { rows: job } = await database().admin.query<{ after: { work_details?: string } }>(
      "select after from public.audit_log where table_name = 'jobs' and row_id = $1 and action = 'update' order by id desc limit 1",
      [jobId],
    );
    expect(job[0]?.after.work_details).toBe("New tub");
    const { rows: notes } = await database().admin.query<{ after: { body?: string } }>(
      "select after from public.audit_log where table_name = 'job_crew_notes' and row_id = $1 and action = 'insert'",
      [jobId],
    );
    expect(notes[0]?.after.body).toBe("Lockbox 4417");
  });
});
