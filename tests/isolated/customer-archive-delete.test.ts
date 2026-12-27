// Customers · Archive and Delete (Chris, 10 Dec 2026; migration 0031; spec 2026-12-10-customer-archive-delete-design.md).
// Throwaway Postgres.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fixtures, sqlState } from "./support/fixtures";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
const fx = fixtures(database);
const admin = () => database().admin;

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await admin().query(
    "insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary) values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878')",
  );
});
afterAll(async () => {
  await started?.stop();
});
beforeEach(async () => {
  await admin().query("update public.company_lead_settings set homeowner_messages_enabled = false");
});

type NewLead = { lead: string; customer: string; property: string };

/** A lead for a new customer, added by `actor`; `name`, `phone` and `email` make the customer easy to find later. */
async function newLead(
  actor: string,
  opts: { name?: string; phone?: string; email?: string | null; referredBy?: string; street?: string } = {},
): Promise<NewLead> {
  const { rows } = await (await fx.as(actor)).query<{ id: string }>(
    `select public.create_lead(p_customer_name => $1, p_phone => $2, p_email => $3,
       p_address => jsonb_build_object('address_line1', $7::text, 'city', 'Boiling Springs', 'region', 'PA', 'postal_code', '17007'),
       p_description => 'Basement finish', p_source => $4, p_referred_by => $5, p_owner => $6, p_next_step => 'Call back',
       p_next_step_due => now() + interval '2 days') as id`,
    [
      opts.name ?? "Dana Miller",
      opts.phone ?? "7175550148",
      opts.email ?? null,
      opts.referredBy === undefined ? "repeat_customer" : "referral",
      opts.referredBy ?? null,
      actor,
      opts.street ?? "77 Quarry Rd",
    ],
  );
  const lead = rows[0]?.id ?? "";
  const ids = await admin().query<{ customer_id: string; property_id: string }>("select customer_id, property_id from public.leads where id = $1", [lead]);
  return { lead, customer: ids.rows[0]?.customer_id ?? "", property: ids.rows[0]?.property_id ?? "" };
}

async function lose(actor: string, lead: string): Promise<void> {
  await (await fx.as(actor)).query("select public.lose_lead($1, 'timing')", [lead]);
}

async function count(sql: string, params: unknown[]): Promise<number> {
  const { rows } = await admin().query<{ n: string }>(sql, params);
  return Number(rows[0]?.n ?? 0);
}

describe("archive_customer and restore_customer", () => {
  it("office archives a customer whose leads are all closed, and restores them", async () => {
    const office = await fx.person("office");
    const { lead, customer } = await newLead(office);
    await lose(office, lead);
    await (await fx.as(office)).query("select public.archive_customer($1)", [customer]);
    const archived = await admin().query<{ archived_at: string | null; archived_by: string | null }>(
      "select archived_at, archived_by from public.customers where id = $1",
      [customer],
    );
    expect(archived.rows[0]?.archived_at).not.toBeNull();
    expect(archived.rows[0]?.archived_by).toBe(office);
    await (await fx.as(office)).query("select public.restore_customer($1)", [customer]);
    const restored = await admin().query<{ archived_at: string | null }>("select archived_at from public.customers where id = $1", [customer]);
    expect(restored.rows[0]?.archived_at).toBeNull();
  });

  it("is refused while the customer has an open lead", async () => {
    const office = await fx.person("office");
    const { customer } = await newLead(office);
    expect(await sqlState((await fx.as(office)).query("select public.archive_customer($1)", [customer]))).toBe("22023");
  });

  it("crew cannot archive or restore", async () => {
    const office = await fx.person("office");
    const { lead, customer } = await newLead(office);
    await lose(office, lead);
    const crew = await fx.as(await fx.person("crew"));
    expect(await sqlState(crew.query("select public.archive_customer($1)", [customer]))).toBe("42501");
    expect(await sqlState(crew.query("select public.restore_customer($1)", [customer]))).toBe("42501");
  });

  it("nobody sets the archive columns by writing the customer row", async () => {
    const office = await fx.person("office");
    const { customer } = await newLead(office);
    expect(await sqlState((await fx.as(office)).query("update public.customers set archived_at = now() where id = $1", [customer]))).toBe("42501");
  });

  it("a new lead for an archived customer is refused until they are restored", async () => {
    const office = await fx.person("office");
    const { lead, customer } = await newLead(office);
    await lose(office, lead);
    const client = await fx.as(office);
    await client.query("select public.archive_customer($1)", [customer]);
    const again = `select public.create_lead(p_customer => $1, p_property => $2, p_description => 'Deck', p_source => 'repeat_customer',
       p_owner => $3, p_next_step => 'Call back', p_next_step_due => now() + interval '1 day')`;
    const property = (await admin().query<{ id: string }>("select id from public.properties where customer_id = $1", [customer])).rows[0]?.id;
    expect(await sqlState(client.query(again, [customer, property, office]))).toBe("22023");
    await client.query("select public.restore_customer($1)", [customer]);
    expect(await sqlState(client.query(again, [customer, property, office]))).toBeNull();
  });
});

describe("delete_customer", () => {
  it("office cannot delete a customer", async () => {
    const office = await fx.person("office");
    const { lead, customer } = await newLead(office);
    await lose(office, lead);
    expect(await sqlState((await fx.as(office)).query("select public.delete_customer($1, 'Dana Miller')", [customer]))).toBe("42501");
  });

  it("the typed name must match, or nothing changes", async () => {
    const owner = await fx.person("owner");
    const { lead, customer } = await newLead(owner);
    await lose(owner, lead);
    expect(await sqlState((await fx.as(owner)).query("select public.delete_customer($1, 'Someone Else')", [customer]))).toBe("22023");
    expect(await count("select count(*) as n from public.customers where id = $1", [customer])).toBe(1);
  });

  it("is refused while the customer has a job won from a lead", async () => {
    const owner = await fx.person("owner");
    const { lead, customer } = await newLead(owner);
    await (await fx.as(owner)).query("select public.win_lead($1, 'Miller Basement')", [lead]);
    expect(await sqlState((await fx.as(owner)).query("select public.delete_customer($1, 'Dana Miller')", [customer]))).toBe("22023");
  });

  it("is refused while a job sits at one of their houses", async () => {
    const owner = await fx.person("owner");
    const { lead, customer, property } = await newLead(owner);
    await lose(owner, lead);
    await admin().query("insert into public.jobs (name, property_id) values ('Older Job', $1)", [property]);
    expect(await sqlState((await fx.as(owner)).query("select public.delete_customer($1, 'Dana Miller')", [customer]))).toBe("22023");
  });

  it("removes everything about them and wipes their details from the audit log", async () => {
    const owner = await fx.person("owner");
    await fx.person("office"); // so create_lead has someone to tell
    const name = "Zebulon Quixote";
    const email = "zebulon.quixote@example.test";
    const phone = "7175550177";
    // An address no other test uses, so the audit check below sees only this customer's history.
    const { lead, customer, property } = await newLead(owner, { name, phone, email, street: "908 Zephyr Ln" });
    const client = await fx.as(owner);
    const visit = (await client.query<{ id: string }>("select public.book_site_visit($1, now() + interval '3 days', 60, 'Gate code 4417') as id", [lead]))
      .rows[0]?.id;
    await client.query("select public.add_lead_note($1, 'note', 'Wants a wet bar near the stairs')", [lead]);
    const photo = await fx.file("office", { leadId: lead });
    await admin().query(
      "insert into public.outbound_operations (operation_key, channel, recipient, template, payload) values ($1, 'email', $2, 'visit_confirmation', '{}')",
      [`visit_confirmation:${visit ?? ""}:1`, email],
    );
    await lose(owner, lead);

    const { rows } = await client.query<{ paths: string[] }>("select public.delete_customer($1, '  zebulon   QUIXOTE ') as paths", [customer]);
    expect(rows[0]?.paths).toContain(photo.path);

    expect(await count("select count(*) as n from public.customers where id = $1", [customer])).toBe(0);
    expect(await count("select count(*) as n from public.properties where id = $1", [property])).toBe(0);
    expect(await count("select count(*) as n from public.leads where id = $1", [lead])).toBe(0);
    expect(await count("select count(*) as n from public.lead_activities where lead_id = $1", [lead])).toBe(0);
    expect(await count("select count(*) as n from public.site_visits where lead_id = $1", [lead])).toBe(0);
    expect(await count("select count(*) as n from public.files where id = $1", [photo.id])).toBe(0);
    expect(await count("select count(*) as n from public.notifications where entity_id = $1", [lead])).toBe(0);
    expect(await count("select count(*) as n from public.outbound_operations where recipient = $1", [email])).toBe(0);

    // Nothing personal is left anywhere in the audit log; the rows themselves stay, with who and when.
    for (const needle of [name, email, phone, "908 Zephyr Ln", "Gate code 4417", "wet bar"]) {
      expect(await count("select count(*) as n from public.audit_log where before::text ilike $1 or after::text ilike $1", [`%${needle}%`]), needle).toBe(0);
    }
    expect(await count("select count(*) as n from public.audit_log where table_name = 'customers' and row_id = $1 and action = 'delete'", [customer])).toBe(1);
    const erased = await admin().query<{ before: unknown; after: unknown }>(
      "select before, after from public.audit_log where (table_name = 'customers' and row_id = $1) or (table_name = 'leads' and row_id = $2)",
      [customer, lead],
    );
    expect(erased.rows.length).toBeGreaterThanOrEqual(4);
    for (const row of erased.rows) {
      for (const value of [row.before, row.after]) if (value !== null) expect(value).toEqual({ erased: true });
    }
  });

  it("other customers' leads that name them as the referrer become source Other", async () => {
    const owner = await fx.person("owner");
    const referrer = await newLead(owner, { name: "Ann Lopez", phone: "7175550111" });
    await lose(owner, referrer.lead);
    const referred = await newLead(owner, { name: "Ben Ortiz", phone: "7175550122", referredBy: referrer.customer });
    await (await fx.as(owner)).query("select public.delete_customer($1, 'Ann Lopez')", [referrer.customer]);
    const { rows } = await admin().query<{ source: string; source_note: string | null; referred_by_customer_id: string | null }>(
      "select source, source_note, referred_by_customer_id from public.leads where id = $1",
      [referred.lead],
    );
    expect(rows[0]).toEqual({ source: "other", source_note: "Referral (customer removed)", referred_by_customer_id: null });
  });
});

// Chris's test run, 26 Dec 2026: Delete timed out once the history had grown, because it read all of it.
describe("deleting a customer with a long history", () => {
  it("finds their history by the index instead of reading all of it", async () => {
    const owner = await fx.person("owner");
    const { customer } = await newLead(owner, { name: "Long History" });
    await admin().query(
      `insert into public.audit_log (actor_type, table_name, row_id, action, after)
       select 'system', (array['customers', 'leads', 'files', 'proposals', 'proposal_recipients', 'estimates'])[1 + g % 6], gen_random_uuid()::text, 'insert', '{"a": 1}'
       from generate_series(1, 60000) g`,
    );
    await admin().query("vacuum analyze public.audit_log");
    const pages = async () => {
      // This session's own counts reach the statistics view once it is idle; ask for them now.
      const { rows } = await admin().query<{ n: string }>("select seq_tup_read::text as n from pg_stat_user_tables where relname = 'audit_log'");
      return Number(rows[0]?.n);
    };
    const client = await fx.as(owner);
    const before = await pages();
    await client.query("select public.delete_customer($1, 'Long History')", [customer]);
    await client.query("select pg_stat_force_next_flush()");
    await client.query("select 1");
    expect((await pages()) - before).toBe(0);
  });
});

