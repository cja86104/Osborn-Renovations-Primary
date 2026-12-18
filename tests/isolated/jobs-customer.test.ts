// 0042 part 1 on a throwaway Postgres: every job made on New projects has a customer, and the homeowner invite goes
// out or is held as Win does (plan docs/superpowers/plans/2026-12-17-phase-4-contracts.md Task 2;
// spec docs/superpowers/specs/2026-12-17-phase-4-contracts-design.md §5).
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fixtures, sqlState } from "./support/fixtures";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";
import { proposalSteps } from "./support/proposals";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
const fx = fixtures(database);
const admin = () => database().admin;
const p = proposalSteps(database, fx.as);
const token = () => randomBytes(32).toString("base64url");
const site = JSON.stringify({ address_line1: "12 Elm St", city: "Carlisle", region: "PA", postal_code: "17013" });

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await admin().query(
    "insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary, trades) values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878', array['Kitchens'])",
  );
  await admin().query("insert into public.company_financial_settings (id) values (true)");
});
afterAll(async () => {
  await started?.stop();
});
beforeEach(async () => {
  await admin().query("update public.company_lead_settings set homeowner_messages_enabled = false");
});

type JobRow = { customer_id: string | null; property_customer: string | null; invite_email: string | null; invite_held_at: string | null };
async function jobRow(id: string): Promise<JobRow> {
  return p.one(
    admin().query<JobRow>(
      "select j.customer_id, pr.customer_id as property_customer, j.invite_email, j.invite_held_at::text from public.jobs j left join public.properties pr on pr.id = j.property_id where j.id = $1",
      [id],
    ),
  );
}
async function invitations(jobId: string): Promise<{ email: string; intended_role: string }[]> {
  return (await admin().query<{ email: string; intended_role: string }>("select email, intended_role::text from public.invitations where job_id = $1", [jobId])).rows;
}
async function newCustomerJob(actor: string, opts: { email?: string | null; invite?: boolean } = {}): Promise<string> {
  const client = await fx.as(actor);
  const email = opts.email === undefined ? "rosa@example.test" : opts.email;
  const { rows } = await client.query<{ id: string }>(
    `select public.create_job('Hall bath', 'pre_construction', $1::jsonb, p_customer_name => 'Rosa Alvarez', p_phone => '7175550148',
       p_email => $2, p_invite => $3, p_invite_token => $4) as id`,
    [site, email, opts.invite ?? true, token()],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("create_job returned nothing");
  return id;
}

describe("a job's customer", () => {
  it("create_job with a new customer saves customer, house and job together", async () => {
    const office = await fx.person("office");
    const job = await newCustomerJob(office);
    const row = await jobRow(job);
    expect(row.customer_id).not.toBeNull();
    expect(row.property_customer).toBe(row.customer_id);
    const customer = await p.one(admin().query<{ display_name: string; phone: string; email: string }>("select display_name, phone, email from public.customers where id = $1", [row.customer_id]));
    expect(customer).toEqual({ display_name: "Rosa Alvarez", phone: "7175550148", email: "rosa@example.test" });
  });

  it("create_job with an existing customer links them to the job and the new house", async () => {
    const office = await fx.person("office");
    const { customer } = await p.newLead(office, { name: "Dana Miller", email: "dana-existing@example.test" });
    const { rows } = await (await fx.as(office)).query<{ id: string }>(
      "select public.create_job('Deck', 'pre_construction', $1::jsonb, p_customer => $2) as id",
      [site, customer],
    );
    const row = await jobRow(rows[0]?.id ?? "");
    expect(row.customer_id).toBe(customer);
    expect(row.property_customer).toBe(customer);
  });

  it("create_job needs a customer", async () => {
    const office = await fx.as(await fx.person("office"));
    expect(await sqlState(office.query("select public.create_job('No One', 'pre_construction', $1::jsonb)", [site]))).toBe("22023");
  });

  it("an archived customer is refused", async () => {
    const office = await fx.person("office");
    const customer = await p.one(
      admin().query<{ id: string }>("insert into public.customers (display_name, phone, archived_at) values ('Old Client', '7175550100', now()) returning id"),
    );
    expect(await sqlState((await fx.as(office)).query("select public.create_job('Old', 'pre_construction', $1::jsonb, p_customer => $2)", [site, customer.id]))).toBe("22023");
  });

  it("invite goes out while homeowner messages are on", async () => {
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = true");
    const job = await newCustomerJob(await fx.person("office"), { email: "rosa-on@example.test" });
    expect(await invitations(job)).toEqual([{ email: "rosa-on@example.test", intended_role: "homeowner" }]);
    expect((await jobRow(job)).invite_held_at).toBeNull();
  });

  it("invite is held while they are off, and send_job_invite releases it", async () => {
    const office = await fx.person("office");
    const job = await newCustomerJob(office, { email: "rosa-held@example.test" });
    const held = await jobRow(job);
    expect(held.invite_email).toBe("rosa-held@example.test");
    expect(held.invite_held_at).not.toBeNull();
    expect(await invitations(job)).toEqual([]);
    const client = await fx.as(office);
    expect(await sqlState(client.query("select public.send_job_invite($1, $2)", [job, token()]))).toBe("22023");
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = true");
    const sent = await p.one(client.query<{ id: string | null }>("select public.send_job_invite($1, $2) as id", [job, token()]));
    expect(sent.id).not.toBeNull();
    expect(await invitations(job)).toEqual([{ email: "rosa-held@example.test", intended_role: "homeowner" }]);
    expect((await jobRow(job)).invite_held_at).toBeNull();
    const again = await p.one(client.query<{ id: string | null }>("select public.send_job_invite($1, $2) as id", [job, token()]));
    expect(again.id).toBeNull();
  });

  it("no invite without an email or when not asked", async () => {
    const office = await fx.person("office");
    const noEmail = await newCustomerJob(office, { email: null });
    const notAsked = await newCustomerJob(office, { email: "rosa-quiet@example.test", invite: false });
    for (const job of [noEmail, notAsked]) {
      expect((await jobRow(job)).invite_held_at).toBeNull();
      expect(await invitations(job)).toEqual([]);
    }
  });

  it("set_job_customer gives an older job its customer", async () => {
    const office = await fx.person("office");
    const job = await fx.job("Older Job");
    const { rows } = await (await fx.as(office)).query<{ id: string }>(
      "select public.set_job_customer($1, p_customer_name => 'Pat Lee', p_email => 'pat@example.test') as id",
      [job],
    );
    expect((await jobRow(job)).customer_id).toBe(rows[0]?.id);
  });

  it("set_job_customer is refused on a won job", async () => {
    const owner = await fx.person("owner");
    const { lead } = await p.newLead(owner, { name: "Won Client", email: "won@example.test" });
    const client = await fx.as(owner);
    const job = await p.one(client.query<{ id: string }>("select public.win_lead($1, 'Won Kitchen') as id", [lead]));
    expect(await sqlState(client.query("select public.set_job_customer($1, p_customer_name => 'Someone', p_phone => '7175550199')", [job.id]))).toBe("22023");
  });

  it("set_job_customer is refused once the homeowner joined", async () => {
    const office = await fx.person("office");
    const job = await fx.job("Joined Job");
    await fx.member(job, await fx.person("homeowner"));
    expect(
      await sqlState((await fx.as(office)).query("select public.set_job_customer($1, p_customer_name => 'Someone', p_phone => '7175550199')", [job])),
    ).toBe("22023");
  });

  it("crew lead, crew, sub and homeowner call none", async () => {
    const job = await fx.job("Refused Job");
    for (const role of ["crew_lead", "crew", "sub", "homeowner"] as const) {
      const client = await fx.as(await fx.person(role));
      expect(await sqlState(client.query("select public.create_job('X', 'pre_construction', $1::jsonb, p_customer_name => 'X', p_phone => '7175550101')", [site])), `${role} create_job`).toBe("42501");
      expect(await sqlState(client.query("select public.set_job_customer($1, p_customer_name => 'X', p_phone => '7175550101')", [job])), `${role} set_job_customer`).toBe("42501");
      expect(await sqlState(client.query("select public.send_job_invite($1, $2)", [job, token()])), `${role} send_job_invite`).toBe("42501");
    }
  });
});
