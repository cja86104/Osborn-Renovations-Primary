// 0035 part 3 on a throwaway Postgres: Win carries the estimate to the job (saving unsaved changes as a version first),
// deleting the job unlinks it, deleting the customer erases their estimates past the version lock, and templates
// (plan docs/superpowers/plans/2026-12-14-phase-3a-estimating.md Task 4; spec 2026-12-14-phase-3a-estimating-design.md §5.6–§5.7).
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
const admin = () => database().admin;

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await admin().query(
    "insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary, trades) values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878', array['Roofing'])",
  );
  await admin().query("insert into public.company_financial_settings (id) values (true)");
  await defaultCode();
});
afterAll(async () => {
  await started?.stop();
});
beforeEach(async () => {
  await admin().query("update public.company_lead_settings set homeowner_messages_enabled = false");
  await admin().query("update public.company_financial_settings set default_markup_bps = null, overhead_bps = null");
});

type Line = Record<string, string | number | boolean | null>;
type Option = { name: string; lines: Line[] };
type Section = { name: string; recommended_option_index: number; options: Option[] };

function line(over: Line = {}): Line {
  return {
    kind: "item",
    item_kind: "material",
    description: "Architectural shingles",
    unit: "bundle",
    qty_milli: 1000,
    unit_cost_cents: 10000,
    markup_bps: 0,
    cost_code_id: defaultCodeId ?? null,
    special_order: false,
    special_order_note: null,
    source_item_id: null,
    source_assembly_id: null,
    assembly_group: null,
    archived_source: false,
    ...over,
  };
}
const credit = (amount: number): Line => line({ kind: "credit", item_kind: null, description: "Existing work credit", unit: "lump_sum", unit_cost_cents: amount });
const allowance = (amount: number): Line => line({ kind: "allowance", item_kind: null, description: "Tile allowance", unit: "lump_sum", unit_cost_cents: amount });
const fixed = (name: string, lines: Line[]): Section => ({ name, recommended_option_index: 0, options: [{ name: "Scope", lines }] });

async function failure(run: Promise<unknown>): Promise<{ code: string | null; message: string | null }> {
  try {
    await run;
    return { code: null, message: null };
  } catch (error) {
    const e = error as { code?: unknown; message?: unknown };
    return { code: typeof e.code === "string" ? e.code : "unknown", message: typeof e.message === "string" ? e.message : null };
  }
}

async function count(sql: string, params: unknown[] = []): Promise<number> {
  const { rows } = await admin().query<{ n: string }>(sql, params);
  return Number(rows[0]?.n ?? 0);
}

async function firstId(run: Promise<{ rows: { id: string | null }[] }>): Promise<string> {
  const { rows } = await run;
  const id = rows[0]?.id;
  if (id === undefined || id === null) throw new Error("no id returned");
  return id;
}

async function newLead(actorId: string, opts: { name?: string; street?: string } = {}): Promise<{ lead: string; customer: string }> {
  const lead = await firstId(
    (await fx.as(actorId)).query<{ id: string }>(
      `select public.create_lead(p_customer_name => $2, p_phone => '7175550148', p_address => $3, p_description => 'Kitchen remodel',
         p_source => 'repeat_customer', p_owner => $1, p_next_step => 'Call back', p_next_step_due => now() + interval '1 day') as id`,
      [actorId, opts.name ?? "Dana Miller", JSON.stringify({ address_line1: opts.street ?? "221 Walnut Bottom Rd", city: "Mechanicsburg", region: "PA" })],
    ),
  );
  const { rows } = await admin().query<{ customer_id: string }>("select customer_id from public.leads where id = $1", [lead]);
  return { lead, customer: rows[0]?.customer_id ?? "" };
}

function start(client: Client, leadId: string, templateId: string | null = null): Promise<string> {
  return firstId(client.query<{ id: string }>("select public.start_estimate(p_lead => $1, p_template => $2) as id", [leadId, templateId]));
}

async function stamp(estimateId: string): Promise<Date> {
  const { rows } = await admin().query<{ draft_saved_at: Date }>("select draft_saved_at from public.estimates where id = $1", [estimateId]);
  const at = rows[0]?.draft_saved_at;
  if (at === undefined) throw new Error("estimate not found");
  return at;
}

async function saveDraft(client: Client, estimateId: string, sections: Section[], title = "Kitchen remodel"): Promise<void> {
  await client.query(
    "select public.save_estimate_draft(p_estimate => $1, p_expected => $2, p_title => $3, p_sections => $4::jsonb, p_exclusions => 'No permits', p_notes => 'Dog in yard')",
    [estimateId, await stamp(estimateId), title, JSON.stringify(sections)],
  );
}

async function saveVersion(client: Client, estimateId: string): Promise<string> {
  return firstId(
    client.query<{ id: string }>("select public.save_estimate_version(p_estimate => $1, p_expected => $2) as id", [estimateId, await stamp(estimateId)]),
  );
}

function win(client: Client, leadId: string): Promise<string> {
  return firstId(client.query<{ id: string }>("select public.win_lead($1, 'Miller Kitchen') as id", [leadId]));
}

async function versions(estimateId: string): Promise<{ number: number; label: string | null; title: string; price_cents: string }[]> {
  const { rows } = await admin().query<{ number: number; label: string | null; title: string; price_cents: string }>(
    "select number, label, title, price_cents from public.estimate_versions where estimate_id = $1 order by number",
    [estimateId],
  );
  return rows;
}

async function linkedJob(estimateId: string): Promise<string | null> {
  const { rows } = await admin().query<{ job_id: string | null }>("select job_id from public.estimates where id = $1", [estimateId]);
  return rows[0]?.job_id ?? null;
}

/** The draft as nested plain data, in order, without row ids (the template body's form). */
async function readDraft(estimateId: string): Promise<Section[]> {
  const { rows } = await admin().query<{ draft: Section[] }>(
    `select coalesce(jsonb_agg(jsonb_build_object(
        'name', s.name,
        'recommended_option_index', (select o.sort from public.estimate_options o where o.id = s.recommended_option_id),
        'options', (select jsonb_agg(jsonb_build_object('name', o.name, 'lines', (
            select coalesce(jsonb_agg(to_jsonb(l) - 'id' - 'option_id' - 'sort' order by l.sort), '[]'::jsonb) from public.estimate_lines l where l.option_id = o.id
          )) order by o.sort) from public.estimate_options o where o.section_id = s.id)
      ) order by s.sort), '[]'::jsonb) as draft
      from public.estimate_sections s where s.estimate_id = $1`,
    [estimateId],
  );
  return rows[0]?.draft ?? [];
}

let defaultCodeId: string | undefined;
/** Every library item needs a cost code (0035): items saved by these tests get one shared code unless they name their own. */
async function defaultCode(): Promise<string> {
  if (defaultCodeId !== undefined) return defaultCodeId;
  const { rows } = await admin().query<{ id: string }>("insert into public.cost_codes (code, name) values ('DEFAULT', 'Default code') returning id");
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("no cost code id returned");
  defaultCodeId = id;
  return id;
}

async function saveItem(client: Client, item: Record<string, unknown>, id: string | null = null): Promise<string> {
  const withCode = { cost_code_id: await defaultCode(), ...item };
  return firstId(client.query<{ id: string | null }>("select public.save_cost_item(p_id => $1, p_item => $2::jsonb) as id", [id, JSON.stringify(withCode)]));
}

async function libraryLines(client: Client, args: { item?: string; assembly?: string; qty: number }): Promise<Line[]> {
  const { rows } = await client.query<{ lines: Line[] }>("select public.library_lines(p_item => $1, p_assembly => $2, p_qty_milli => $3) as lines", [
    args.item ?? null,
    args.assembly ?? null,
    args.qty,
  ]);
  return rows[0]?.lines ?? [];
}

type TemplateArgs = {
  id?: string | null;
  name?: string | null;
  trade?: string | null;
  fromEstimate?: string | null;
  fromVersion?: string | null;
  body?: unknown;
  /** The draft stamp sent with fromEstimate; left out, the draft's current one (the screen is up to date). */
  expected?: Date | null;
};
async function saveTemplate(client: Client, args: TemplateArgs): Promise<string> {
  let expected = args.expected ?? null;
  if (args.expected === undefined && args.fromEstimate) {
    const { rows } = await admin().query<{ at: Date }>("select draft_saved_at as at from public.estimates where id = $1", [args.fromEstimate]);
    expected = rows[0]?.at ?? null;
  }
  return firstId(
    client.query<{ id: string | null }>(
      `select public.save_estimate_template(p_id => $1, p_name => $2, p_trade => $3, p_from_estimate => $4, p_from_version => $5, p_body => $6::jsonb,
         p_expected => $7) as id`,
      [
        args.id ?? null,
        args.name === undefined ? "Reroof" : args.name,
        args.trade ?? null,
        args.fromEstimate ?? null,
        args.fromVersion ?? null,
        args.body === undefined ? null : JSON.stringify(args.body),
        expected,
      ],
    ),
  );
}

async function templateBody(templateId: string): Promise<Section[]> {
  const { rows } = await admin().query<{ body: Section[] }>("select body from public.estimate_templates where id = $1", [templateId]);
  const body = rows[0]?.body;
  if (body === undefined) throw new Error("template not found");
  return body;
}

const SHINGLES = { kind: "material", name: "Shingles", unit: "bundle", unit_cost_cents: 3895, markup_bps: null };
const ROOFER = { kind: "labor", name: "Roofer", unit: "hour", unit_cost_cents: 0, markup_bps: 1000, labor_role: "crew" };

describe("win carries the estimate to the job", () => {
  it("win with unsaved changes saves a version and links the job", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const { lead } = await newLead(officeId);
    const estimateId = await start(office, lead);
    await saveDraft(office, estimateId, [fixed("Roof", [line()])], "First");
    await saveVersion(office, estimateId);
    // Changed after version 1 and never saved as a version.
    await saveDraft(office, estimateId, [fixed("Roof", [line({ unit_cost_cents: 25000 })])], "Changed");

    const jobId = await win(office, lead);
    expect(await linkedJob(estimateId)).toBe(jobId);
    expect(await versions(estimateId)).toEqual([
      { number: 1, label: null, title: "First", price_cents: "10000" },
      { number: 2, label: "Saved when the lead was won", title: "Changed", price_cents: "25000" },
    ]);
    const { rows } = await admin().query<{ saved_by: string }>("select saved_by from public.estimate_versions where estimate_id = $1 and number = 2", [estimateId]);
    expect(rows[0]?.saved_by).toBe(officeId);
  });

  it("win with no version yet freezes the draft first", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const { lead } = await newLead(officeId);
    const estimateId = await start(office, lead);
    await saveDraft(office, estimateId, [fixed("Roof", [line(), allowance(5000)])]);
    await win(office, lead);
    expect(await versions(estimateId)).toEqual([{ number: 1, label: "Saved when the lead was won", title: "Kitchen remodel", price_cents: "15000" }]);
  });

  it("win with the draft the same as the latest version saves nothing", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const { lead } = await newLead(officeId);
    const estimateId = await start(office, lead);
    await saveDraft(office, estimateId, [fixed("Roof", [line()])]);
    await saveVersion(office, estimateId);
    const jobId = await win(office, lead);
    expect(await linkedJob(estimateId)).toBe(jobId);
    expect((await versions(estimateId)).map((v) => v.number)).toEqual([1]);
  });

  it("win after starting again from an older version saves the draft as a new version", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const { lead } = await newLead(officeId);
    const estimateId = await start(office, lead);
    await saveDraft(office, estimateId, [fixed("Roof", [line()])], "One");
    const v1 = await saveVersion(office, estimateId);
    await saveDraft(office, estimateId, [fixed("Roof", [line({ unit_cost_cents: 20000 })])], "Two");
    await saveVersion(office, estimateId);
    await office.query("select public.copy_version_to_draft($1, $2)", [v1, await stamp(estimateId)]);
    await win(office, lead);
    expect((await versions(estimateId)).map((v) => [v.number, v.title, v.price_cents])).toEqual([
      [1, "One", "10000"],
      [2, "Two", "20000"],
      [3, "One", "10000"],
    ]);
  });

  it("win with no lines links the job and saves nothing", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const { lead } = await newLead(officeId);
    const estimateId = await start(office, lead);
    // A section with an empty option is still no lines.
    await saveDraft(office, estimateId, [fixed("Roof", [])]);
    const jobId = await win(office, lead);
    expect(await linkedJob(estimateId)).toBe(jobId);
    expect(await versions(estimateId)).toEqual([]);
  });

  it("win without an estimate is unchanged", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const { lead } = await newLead(officeId);
    const jobId = await win(office, lead);
    expect(await count("select count(*) as n from public.jobs where id = $1 and lead_id = $2", [jobId, lead])).toBe(1);
    expect(await count("select count(*) as n from public.estimates where lead_id = $1", [lead])).toBe(0);
  });

  it("repeat win returns the same job and saves nothing more", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const { lead } = await newLead(officeId);
    const estimateId = await start(office, lead);
    await saveDraft(office, estimateId, [fixed("Roof", [line()])]);
    const jobId = await win(office, lead);
    const before = await versions(estimateId);
    const auditBefore = await count("select count(*) as n from public.audit_log where table_name in ('estimates', 'estimate_versions')");
    expect(await win(office, lead)).toBe(jobId);
    expect(await versions(estimateId)).toEqual(before);
    expect(before).toHaveLength(1);
    expect(await linkedJob(estimateId)).toBe(jobId);
    expect(await count("select count(*) as n from public.audit_log where table_name in ('estimates', 'estimate_versions')")).toBe(auditBefore);
  });

  it("deleting the job unlinks the estimate; winning again links the new job", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const { lead } = await newLead(officeId);
    const estimateId = await start(office, lead);
    await saveDraft(office, estimateId, [fixed("Roof", [line()])]);
    const firstJob = await win(office, lead);
    expect(await linkedJob(estimateId)).toBe(firstJob);

    await office.query("select public.delete_job($1)", [firstJob]);
    expect(await linkedJob(estimateId)).toBeNull();
    expect(await count("select count(*) as n from public.estimate_versions where estimate_id = $1", [estimateId])).toBe(1);

    const secondJob = await win(office, lead);
    expect(secondJob).not.toBe(firstJob);
    expect(await linkedJob(estimateId)).toBe(secondJob);
    // The draft was already saved as version 1 at the first Win: nothing more.
    expect((await versions(estimateId)).map((v) => v.number)).toEqual([1]);
  });
});

describe("deleting a customer", () => {
  it("deleting the customer removes their estimates and versions and erases audit details", async () => {
    const ownerId = await fx.person("owner");
    const otherOffice = await fx.person("office");
    const owner = await fx.as(ownerId);
    const { lead, customer } = await newLead(ownerId, { name: "Xavier Quillfeather", street: "4 Juniper Hollow" });
    const estimateId = await start(owner, lead);
    await owner.query(
      "select public.save_estimate_draft(p_estimate => $1, p_expected => $2, p_title => 'Quillfeather attic', p_sections => $3::jsonb, p_exclusions => 'Quillfeather pays the dumpster', p_notes => 'Gate code 5512')",
      [estimateId, await stamp(estimateId), JSON.stringify([fixed("Attic", [line({ description: "Quillfeather insulation" })])])],
    );
    const versionId = await saveVersion(owner, estimateId);
    await owner.query("select public.lose_lead($1, 'timing')", [lead]);
    // The other office person was told the estimate started; the notice names the customer.
    expect(await count("select count(*) as n from public.notifications where recipient_id = $1 and entity_id = $2", [otherOffice, estimateId])).toBe(1);

    await owner.query("select public.delete_customer($1, 'Xavier Quillfeather')", [customer]);

    expect(await count("select count(*) as n from public.estimates where id = $1", [estimateId])).toBe(0);
    expect(await count("select count(*) as n from public.estimate_versions where id = $1", [versionId])).toBe(0);
    expect(await count("select count(*) as n from public.estimate_version_sections where version_id = $1", [versionId])).toBe(0);
    expect(await count("select count(*) as n from public.estimate_sections where estimate_id = $1", [estimateId])).toBe(0);
    expect(await count("select count(*) as n from public.leads where id = $1", [lead])).toBe(0);
    expect(await count("select count(*) as n from public.notifications where entity_id = $1", [estimateId])).toBe(0);

    for (const needle of ["Quillfeather", "Gate code 5512", "Juniper Hollow"]) {
      expect(await count("select count(*) as n from public.audit_log where before::text ilike $1 or after::text ilike $1", [`%${needle}%`]), needle).toBe(0);
    }
    const { rows } = await admin().query<{ table_name: string; action: string; before: unknown; after: unknown }>(
      "select table_name, action, before, after from public.audit_log where (table_name = 'estimates' and row_id = $1) or (table_name = 'estimate_versions' and row_id = $2)",
      [estimateId, versionId],
    );
    // Rows stay with who and when: the estimate's insert, saves and delete, the version's insert and delete.
    expect(rows.filter((r) => r.action === "delete").map((r) => r.table_name).sort()).toEqual(["estimate_versions", "estimates"]);
    for (const row of rows) for (const value of [row.before, row.after]) if (value !== null) expect(value).toEqual({ erased: true });
  });

  it("deleting the customer removes the notification emails about them", async () => {
    const ownerId = await fx.person("owner");
    const mailed = await fx.person("office");
    const appOff = await fx.person("office");
    for (const id of [mailed, appOff]) {
      await admin().query("insert into public.profile_contacts (profile_id, email) values ($1, $2)", [id, `${id}@example.test`]);
    }
    // This person reads nothing in the app, so their emails have no notification row to be found by.
    await admin().query("insert into public.notification_prefs (user_id, kind, in_app, email) values ($1, 'estimate_started', false, true), ($1, 'lead_created', false, true)", [appOff]);
    const owner = await fx.as(ownerId);
    const { lead, customer } = await newLead(ownerId, { name: "Wilhelmina Thorncastle", street: "6 Birch Gate" });
    const other = await newLead(ownerId, { name: "Otto Fenn", street: "12 Cedar Way" });
    await start(owner, lead);
    await start(owner, other.lead);
    const about = (needle: string) =>
      count("select count(*) as n from public.outbound_operations where template = 'notification' and payload ->> 'title' like $1", [`%${needle}%`]);
    // Lead added and estimate started, to both office people.
    expect(await about("Thorncastle")).toBe(4);
    // One already went out: removed as well, as 0031 removes sent homeowner emails.
    await admin().query(
      "update public.outbound_operations set status = 'sent', sent_at = now() where id = (select id from public.outbound_operations where payload ->> 'title' like '%Thorncastle%' limit 1)",
    );
    await owner.query("select public.lose_lead($1, 'timing')", [lead]);

    await owner.query("select public.delete_customer($1, 'Wilhelmina Thorncastle')", [customer]);
    expect(await about("Thorncastle")).toBe(0);
    // Another customer's emails stay.
    expect(await about("Otto Fenn")).toBe(4);
  });

  it("deleting a customer locks their leads before their estimates, as a save does", async () => {
    const ownerId = await fx.person("owner");
    const deleter = await fx.as(ownerId);
    const { lead, customer } = await newLead(ownerId, { name: "Nell Ashby", street: "2 Mill Rd" });
    const estimateId = await start(deleter, lead);
    // Two more database connections (signed-in sessions can't lock rows directly): one takes the first step of an
    // estimate save (estimate_lock_for_change: the lead, shared), the other then tries the save's next step.
    const saver = await fx.as(ownerId);
    await saver.query("reset role");
    const next = await fx.as(ownerId);
    await next.query("reset role");
    await saver.query("begin");
    try {
      await saver.query("select 1 from public.leads where id = $1 for share", [lead]);
      let finished = false;
      const deleting = deleter.query("select public.delete_customer($1, 'Nell Ashby')", [customer]).finally(() => {
        finished = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(finished).toBe(false);
      // delete_customer waits on the lead and has not touched the estimate, so the save's next step (the estimate)
      // can still be taken: no deadlock.
      await next.query("begin");
      try {
        const { rows } = await next.query("select id from public.estimates where id = $1 for update nowait", [estimateId]);
        expect(rows).toHaveLength(1);
      } finally {
        await next.query("rollback");
      }
      await saver.query("commit");
      await deleting;
    } catch (error) {
      await saver.query("rollback");
      throw error;
    }
    expect(await count("select count(*) as n from public.estimates where id = $1", [estimateId])).toBe(0);
  });

  it("nobody can switch the erase flag on through any granted function", async () => {
    const ownerId = await fx.person("owner");
    const owner = await fx.as(ownerId);
    const { lead } = await newLead(ownerId);
    const estimateId = await start(owner, lead);
    await saveDraft(owner, estimateId, [fixed("Roof", [line()])]);
    const versionId = await saveVersion(owner, estimateId);

    // A signed-in owner can set the flag in their own transaction, but has no grant to change or delete a version.
    const attempts = [
      `delete from public.estimate_versions where id = '${versionId}'`,
      `update public.estimate_versions set price_cents = 1 where id = '${versionId}'`,
      `delete from public.estimate_version_lines where option_id in (select o.id from public.estimate_version_options o
         join public.estimate_version_sections s on s.id = o.section_id where s.version_id = '${versionId}')`,
      `delete from public.estimates where id = '${estimateId}'`,
    ];
    for (const sql of attempts) {
      await owner.query("begin");
      try {
        await owner.query("select set_config('app.erasing_customer', 'on', true)");
        expect({ sql, code: await sqlState(owner.query(sql)) }).toEqual({ sql, code: "42501" });
      } finally {
        await owner.query("rollback");
      }
    }
    // The trigger function itself can't be called.
    expect(await sqlState(owner.query("select public.refuse_version_change()"))).not.toBeNull();

    // Only delete_customer switches the flag on, and the trigger is the only reader.
    const { rows } = await admin().query<{ name: string }>(
      "select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosrc like '%erasing_customer%' order by 1",
    );
    // 0038's proposal and acceptance freezes read it too (Phase 3B).
    expect(rows.map((r) => r.name)).toEqual(["delete_customer", "refuse_acceptance_change", "refuse_proposal_change", "refuse_version_change"]);
    for (const fn of ["refuse_version_change", "refuse_proposal_change", "refuse_acceptance_change"]) {
      const { rows: grants } = await admin().query<{ ok: boolean }>(
        `select has_function_privilege('authenticated', 'public.${fn}()', 'execute') as ok`,
      );
      expect({ fn, ok: grants[0]?.ok }).toEqual({ fn, ok: false });
    }

    // The flag doesn't outlive delete_customer's own delete: later in the same transaction versions are locked again.
    const other = await newLead(ownerId, { name: "Mara Voss", street: "19 Elm Row" });
    await owner.query("select public.lose_lead($1, 'timing')", [other.lead]);
    await admin().query("begin");
    try {
      await admin().query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: ownerId, role: "authenticated", amr: [{ method: "password", timestamp: 1 }] })]);
      await admin().query("select public.delete_customer($1, 'Mara Voss')", [other.customer]);
      const { rows: flag } = await admin().query<{ value: string | null }>("select current_setting('app.erasing_customer', true) as value");
      expect(flag[0]?.value).not.toBe("on");
      expect(await sqlState(admin().query(`delete from public.estimate_versions where id = '${versionId}'`))).toBe("P0001");
    } finally {
      await admin().query("rollback");
    }
    expect(await count("select count(*) as n from public.estimate_versions where id = $1", [versionId])).toBe(1);
  });
});

describe("templates", () => {
  it("a template from a draft reprices library lines and keeps typed costs", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    await admin().query("update public.company_financial_settings set default_markup_bps = 2000");
    await admin().query("insert into public.labor_rates (role, rate_cents_per_hour, effective_from) values ('crew', 4500, public.company_today() - 10)");
    const shingles = await saveItem(office, SHINGLES);
    const roofer = await saveItem(office, ROOFER);
    const assembly = await firstId(
      office.query<{ id: string | null }>("select public.save_assembly(p_assembly => $1::jsonb, p_items => $2::jsonb) as id", [
        JSON.stringify({ name: "Reroof", unit: "square" }),
        JSON.stringify([{ cost_item_id: shingles, qty_per_unit_milli: 3000 }]),
      ]),
    );
    const assemblyLines = await libraryLines(office, { assembly, qty: 2000 });
    const rooferLines = await libraryLines(office, { item: roofer, qty: 8000 });
    const typed = line({ description: "Haul away", unit: "each", unit_cost_cents: 12345, markup_bps: 1500 });
    const draft: Section[] = [
      {
        name: "Roof",
        recommended_option_index: 1,
        options: [
          { name: "Good", lines: [...assemblyLines, ...rooferLines] },
          { name: "Better", lines: [typed, allowance(30000), credit(500)] },
        ],
      },
    ];
    const { lead } = await newLead(officeId);
    const estimateId = await start(office, lead);
    await saveDraft(office, estimateId, draft);
    const templateId = await saveTemplate(office, { name: "  Reroof, two squares ", trade: "Roofing", fromEstimate: estimateId });
    const { rows: saved } = await admin().query("select name, trade, created_by from public.estimate_templates where id = $1", [templateId]);
    expect(saved[0]).toEqual({ name: "Reroof, two squares", trade: "Roofing", created_by: officeId });
    expect(await templateBody(templateId)).toEqual(await readDraft(estimateId));

    // The library moves on: new shingle price and markup, a new crew rate, a new default markup.
    await saveItem(office, { ...SHINGLES, unit_cost_cents: 4200, markup_bps: 2500 }, shingles);
    await admin().query("insert into public.labor_rates (role, rate_cents_per_hour, effective_from) values ('crew', 5000, public.company_today())");
    await admin().query("update public.company_financial_settings set default_markup_bps = 3000");
    await saveItem(office, { ...ROOFER, markup_bps: null }, roofer);

    const { lead: second } = await newLead(officeId, { name: "Lee Park", street: "5 Oak St" });
    const fromTemplate = await start(office, second, templateId);
    const copied = await readDraft(fromTemplate);
    const group = assemblyLines[0]?.assembly_group ?? null;
    expect(copied).toEqual([
      {
        name: "Roof",
        recommended_option_index: 1,
        options: [
          {
            name: "Good",
            lines: [
              line({ description: "Shingles", qty_milli: 6000, unit_cost_cents: 4200, markup_bps: 2500, source_item_id: shingles, source_assembly_id: assembly, assembly_group: group }),
              line({ item_kind: "labor", description: "Roofer", unit: "hour", qty_milli: 8000, unit_cost_cents: 5000, markup_bps: 3000, source_item_id: roofer }),
            ],
          },
          { name: "Better", lines: [typed, allowance(30000), credit(500)] },
        ],
      },
    ]);
    // Starting from a template still moves the lead to Estimating and keeps the lead's title.
    const { rows } = await admin().query("select e.title, l.stage from public.estimates e join public.leads l on l.id = e.lead_id where e.id = $1", [fromTemplate]);
    expect(rows[0]).toEqual({ title: "Kitchen remodel", stage: "estimating" });
    // The template itself is unchanged.
    expect(await templateBody(templateId)).toEqual(draft);
  });

  it("archived source items are kept at their saved cost and marked", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const shingles = await saveItem(office, { ...SHINGLES, name: "Archived shingles", markup_bps: 1200 });
    const nails = await saveItem(office, { ...SHINGLES, name: "Nails", unit: "each", unit_cost_cents: 900, markup_bps: 500 });
    const lines = [...(await libraryLines(office, { item: shingles, qty: 3000 })), ...(await libraryLines(office, { item: nails, qty: 1000 }))];
    const templateId = await saveTemplate(office, { body: [fixed("Roof", lines)] });

    await saveItem(office, { ...SHINGLES, name: "Archived shingles", unit_cost_cents: 9999, markup_bps: 4000 }, shingles);
    await office.query("select public.set_cost_item_archived($1, true)", [shingles]);
    await saveItem(office, { ...SHINGLES, name: "Nails", unit: "each", unit_cost_cents: 950, markup_bps: 500 }, nails);

    const { lead } = await newLead(officeId);
    const estimateId = await start(office, lead, templateId);
    const copied = (await readDraft(estimateId))[0]?.options[0]?.lines;
    expect(copied).toEqual([
      line({ description: "Archived shingles", qty_milli: 3000, unit_cost_cents: 3895, markup_bps: 1200, source_item_id: shingles, archived_source: true }),
      line({ description: "Nails", unit: "each", unit_cost_cents: 950, markup_bps: 500, source_item_id: nails }),
    ]);

    // Restored: priced from the library again, and no longer marked.
    await office.query("select public.set_cost_item_archived($1, false)", [shingles]);
    const { lead: again } = await newLead(officeId, { name: "Ana Ruiz", street: "8 Pine Ct" });
    const restored = (await readDraft(await start(office, again, templateId)))[0]?.options[0]?.lines[0];
    expect(restored).toMatchObject({ unit_cost_cents: 9999, markup_bps: 4000, archived_source: false });
  });

  it("library lines whose item changed unit or kind keep their saved cost and are marked", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    await admin().query("insert into public.labor_rates (role, rate_cents_per_hour, effective_from) values ('office', 7000, public.company_today() - 3)");
    const shingles = await saveItem(office, { ...SHINGLES, name: "Unit shingles", markup_bps: 1000 });
    const helper = await saveItem(office, { ...ROOFER, name: "Kind helper", unit_cost_cents: 2500, labor_role: null });
    const lines = [...(await libraryLines(office, { item: shingles, qty: 10000 })), ...(await libraryLines(office, { item: helper, qty: 4000 }))];
    const templateId = await saveTemplate(office, { body: [fixed("Roof", lines)] });

    // Shingles are now sold by the square at $120; the helper becomes a subcontract by the hour.
    await saveItem(office, { ...SHINGLES, name: "Unit shingles", unit: "square", unit_cost_cents: 12000, markup_bps: 3000 }, shingles);
    await saveItem(office, { kind: "subcontract", name: "Kind helper", unit: "hour", unit_cost_cents: 9000, markup_bps: 0 }, helper);

    const { lead } = await newLead(officeId);
    const copied = (await readDraft(await start(office, lead, templateId)))[0]?.options[0]?.lines;
    expect(copied).toEqual([
      line({ description: "Unit shingles", qty_milli: 10000, unit_cost_cents: 3895, markup_bps: 1000, source_item_id: shingles, archived_source: true }),
      line({ item_kind: "labor", description: "Kind helper", unit: "hour", qty_milli: 4000, unit_cost_cents: 2500, markup_bps: 1000, source_item_id: helper, archived_source: true }),
    ]);

    // An hourly labor item that stays labor by the hour is repriced from its role's rate, as library_lines does.
    await saveItem(office, { ...ROOFER, name: "Kind helper", unit_cost_cents: 2500, labor_role: "office", markup_bps: 1000 }, helper);
    const { lead: again } = await newLead(officeId, { name: "Kai Moss", street: "4 Fern St" });
    const repriced = (await readDraft(await start(office, again, templateId)))[0]?.options[0]?.lines[1];
    expect(repriced).toMatchObject({ unit_cost_cents: 7000, markup_bps: 1000, archived_source: false });
  });

  it("a template from a version keeps the version's lines; editing replaces it; deleting removes it", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const { lead } = await newLead(officeId);
    const estimateId = await start(office, lead);
    const first = [fixed("Paint", [line({ description: "Primer" })])];
    await saveDraft(office, estimateId, first);
    const versionId = await saveVersion(office, estimateId);
    await saveDraft(office, estimateId, [fixed("Paint", [line({ description: "Changed later" })])]);

    const templateId = await saveTemplate(office, { name: "Paint", fromVersion: versionId });
    expect(await templateBody(templateId)).toEqual(first);
    const { rows: before } = await admin().query<{ updated_at: Date }>("select updated_at from public.estimate_templates where id = $1", [templateId]);

    const edited = [fixed("Paint", [line({ description: "Primer" }), line({ description: "Topcoat" })])];
    expect(await saveTemplate(office, { id: templateId, name: "Paint, two coats", body: edited })).toBe(templateId);
    expect(await templateBody(templateId)).toEqual(edited);
    const { rows: after } = await admin().query<{ name: string; updated_at: Date }>("select name, updated_at from public.estimate_templates where id = $1", [templateId]);
    expect(after[0]?.name).toBe("Paint, two coats");
    expect(after[0]?.updated_at.getTime()).toBeGreaterThanOrEqual(before[0]?.updated_at.getTime() ?? Infinity);

    await office.query("select public.delete_estimate_template($1)", [templateId]);
    expect(await count("select count(*) as n from public.estimate_templates where id = $1", [templateId])).toBe(0);
    expect(await sqlState(office.query("select public.delete_estimate_template($1)", [templateId]))).toBe("P0002");
    expect(await sqlState(saveTemplate(office, { id: templateId, body: edited }))).toBe("P0002");
    expect(await sqlState(start(office, (await newLead(officeId, { name: "Ida Kim", street: "3 Ash Ln" })).lead, templateId))).toBe("P0002");
  });

  it("template saves check the source, the name, the trade and the body", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const { lead } = await newLead(officeId);
    const estimateId = await start(office, lead);
    await saveDraft(office, estimateId, [fixed("Roof", [line()])]);
    const versionId = await saveVersion(office, estimateId);
    const body = [fixed("Roof", [line()])];
    const before = await count("select count(*) as n from public.estimate_templates");

    const refused: [string, TemplateArgs, string][] = [
      ["no source", {}, "22023"],
      ["two sources", { fromEstimate: estimateId, body }, "22023"],
      ["draft and version", { fromEstimate: estimateId, fromVersion: versionId }, "22023"],
      ["unknown estimate", { fromEstimate: crypto.randomUUID() }, "P0002"],
      ["draft without its stamp", { fromEstimate: estimateId, expected: null }, "22023"],
      ["stamp with a body", { body, expected: new Date() }, "22023"],
      ["stamp with a version", { fromVersion: versionId, expected: new Date() }, "22023"],
      ["unknown version", { fromVersion: crypto.randomUUID() }, "P0002"],
      ["blank name", { name: "   ", body }, "23514"],
      ["no name", { name: null, body }, "23514"],
      ["long name", { name: "x".repeat(121), body }, "23514"],
      ["trade not the company's", { trade: "Plumbing", body }, "22023"],
      ["body not a list", { body: { name: "Roof" } }, "22023"],
      ["no lines", { body: [fixed("Roof", [])] }, "22023"],
      ["empty", { body: [] }, "22023"],
      ["unknown section key", { body: [{ ...fixed("Roof", [line()]), notes: "x" }] }, "22023"],
      ["unknown line key", { body: [fixed("Roof", [{ ...line(), markup: 5 }])] }, "22023"],
      ["four options", { body: [{ name: "Roof", recommended_option_index: 0, options: [1, 2, 3, 4].map((n) => ({ name: `O${String(n)}`, lines: [line()] })) }] }, "22023"],
      ["recommended outside", { body: [{ ...fixed("Roof", [line()]), recommended_option_index: 1 }] }, "22023"],
      ["bad kind", { body: [fixed("Roof", [line({ kind: "discount" })])] }, "22023"],
      ["bad unit", { body: [fixed("Roof", [line({ unit: "pallet" })])] }, "22023"],
      ["item kind on an allowance", { body: [fixed("Roof", [{ ...allowance(100), item_kind: "material" }])] }, "22023"],
      ["negative quantity", { body: [fixed("Roof", [line({ qty_milli: -1 })])] }, "22023"],
      ["fractional cost", { body: [fixed("Roof", [line({ unit_cost_cents: 1.5 })])] }, "22023"],
      ["cost over the limit", { body: [fixed("Roof", [line({ unit_cost_cents: 100_000_001 })])] }, "22023"],
      ["markup over the limit", { body: [fixed("Roof", [line({ markup_bps: 50_001 })])] }, "22023"],
      ["credit with a quantity", { body: [fixed("Roof", [line(), { ...credit(100), qty_milli: 2000 }])] }, "22023"],
      ["allowance by the hour", { body: [fixed("Roof", [{ ...allowance(100), unit: "hour" }])] }, "22023"],
      ["credit over the option", { body: [fixed("Roof", [line({ unit_cost_cents: 100 }), credit(101)])] }, "22023"],
      ["blank description", { body: [fixed("Roof", [line({ description: "  " })])] }, "22023"],
      ["special order note without special order", { body: [fixed("Roof", [line({ special_order_note: "Six weeks" })])] }, "22023"],
      ["unknown source item", { body: [fixed("Roof", [line({ source_item_id: crypto.randomUUID() })])] }, "22023"],
      ["unknown cost code", { body: [fixed("Roof", [line({ cost_code_id: crypto.randomUUID() })])] }, "22023"],
      ["blank option name", { body: [{ name: "Roof", recommended_option_index: 0, options: [{ name: " ", lines: [line()] }] }] }, "22023"],
      ["101 sections", { body: Array.from({ length: 101 }, (_, i) => fixed(`S${String(i)}`, [line()])) }, "22023"],
      ["2,001 lines", { body: [fixed("Roof", Array.from({ length: 2001 }, () => line()))] }, "22023"],
    ];
    for (const [what, args, code] of refused) {
      expect({ what, code: await sqlState(saveTemplate(office, args)) }).toEqual({ what, code });
    }
    expect(await count("select count(*) as n from public.estimate_templates")).toBe(before);

    // At the limits: 120-character name, 2,000 lines, three options, text trimmed, special order with a note.
    const id = await saveTemplate(office, {
      name: "y".repeat(120),
      body: [
        { name: " Roof ", recommended_option_index: 2, options: ["Good", "Better", "Best"].map((name) => ({ name, lines: [line({ description: " Shingles\r\n" })] })) },
        fixed("Bulk", Array.from({ length: 1997 }, () => line({ special_order: true, special_order_note: "Six weeks" }))),
      ],
    });
    const saved = await templateBody(id);
    expect(saved[0]?.name).toBe("Roof");
    expect(saved[0]?.options[0]?.lines[0]?.description).toBe("Shingles");
    expect(saved[1]?.options[0]?.lines).toHaveLength(1997);
  });

  it("nobody but owner and office reads or writes templates", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const templateId = await saveTemplate(office, { body: [fixed("Roof", [line()])] });
    const { lead } = await newLead(officeId);
    const people = [
      await fx.person("crew_lead"),
      await fx.person("crew"),
      await fx.person("sub"),
      await fx.person("homeowner"),
      await fx.person("office", { status: "disabled" }),
      await fx.person("owner", { status: "disabled" }),
    ];
    for (const id of people) {
      const client = await fx.as(id);
      const { rows } = await client.query<{ n: string }>("select count(*) as n from public.estimate_templates");
      expect({ id, n: rows[0]?.n }).toEqual({ id, n: "0" });
      const calls: [string, unknown[]][] = [
        ["select public.save_estimate_template(p_name => 'x', p_body => $1::jsonb)", [JSON.stringify([fixed("Roof", [line()])])]],
        ["select public.save_estimate_template(p_id => $1, p_name => 'x', p_body => $2::jsonb)", [templateId, JSON.stringify([fixed("Roof", [line()])])]],
        ["select public.delete_estimate_template($1)", [templateId]],
        ["select public.start_estimate(p_lead => $1, p_template => $2)", [lead, templateId]],
        ["insert into public.estimate_templates (name, body) values ('x', '[]')", []],
        ["update public.estimate_templates set name = 'x'", []],
        ["delete from public.estimate_templates", []],
      ];
      for (const [sql, params] of calls) {
        expect({ id, sql, code: await sqlState(client.query(sql, params)) }).toEqual({ id, sql, code: "42501" });
      }
    }
    // Office reads it, and a signed-in office person can't write the table directly either.
    expect((await office.query("select id from public.estimate_templates where id = $1", [templateId])).rows).toHaveLength(1);
    expect(await sqlState(office.query("update public.estimate_templates set name = 'x' where id = $1", [templateId]))).toBe("42501");
    expect(await count("select count(*) as n from public.estimate_templates where id = $1 and name = 'Reroof'", [templateId])).toBe(1);
  });

  it("a template whose labor role has no rate any more can't start an estimate", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    await admin().query("insert into public.labor_rates (role, rate_cents_per_hour, effective_from) values ('crew_lead', 6000, public.company_today())");
    const lead = await saveItem(office, { ...ROOFER, name: "Crew lead hours", labor_role: "crew_lead" });
    const templateId = await saveTemplate(office, { body: [fixed("Roof", await libraryLines(office, { item: lead, qty: 1000 }))] });
    await admin().query("delete from public.labor_rates where role = 'crew_lead'");
    const { lead: leadId } = await newLead(officeId);
    expect(await failure(start(office, leadId, templateId))).toEqual({
      code: "22023",
      message: "This template can't be used: section 1, option 1, line 1 (\"Crew lead hours\"): Set a labor rate for that role first.",
    });
    expect(await count("select count(*) as n from public.estimates where lead_id = $1", [leadId])).toBe(0);
  });

  it("a template line or option that can't be priced today is named (branch review M-10)", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    // Line 2 of option 2 goes over the price cap once its item costs $1,000,000.00 a unit.
    const bulk = await saveItem(office, { ...SHINGLES, name: "Bulk shingles", unit_cost_cents: 1 });
    const bulkLines = await libraryLines(office, { item: bulk, qty: 1000000000 });
    const cheap = [line({ description: "Typed line", cost_code_id: null })];
    const capped = await saveTemplate(office, {
      name: "Capped",
      body: [
        fixed("Roof", cheap),
        { name: "Gutters", recommended_option_index: 0, options: [{ name: "Basic", lines: cheap }, { name: "Bulk", lines: [...cheap, ...bulkLines] }] },
      ],
    });
    await saveItem(office, { ...SHINGLES, name: "Bulk shingles", unit_cost_cents: 100000000 }, bulk);
    const first = await newLead(officeId);
    expect(await failure(start(office, first.lead, capped))).toEqual({
      code: "22023",
      message: "This template can't be used: section 2, option 2, line 2 (\"Bulk shingles\"): A line's price can't be more than $100,000,000.00.",
    });

    // An option whose credit is more than its repriced lines.
    const board = await saveItem(office, { ...SHINGLES, name: "Fascia board", unit_cost_cents: 10000 });
    const credited = await saveTemplate(office, {
      name: "Credited",
      body: [fixed("Trim", [...(await libraryLines(office, { item: board, qty: 1000 })), credit(5000)])],
    });
    await saveItem(office, { ...SHINGLES, name: "Fascia board", unit_cost_cents: 1000 }, board);
    const second = await newLead(officeId, { name: "Ivy Crane", street: "8 Orchard Ln" });
    expect(await failure(start(office, second.lead, credited))).toEqual({
      code: "22023",
      message: "This template can't be used: section 1, option 1 (\"Scope\"): A credit can't be more than the option's price.",
    });
    expect(await count("select count(*) as n from public.estimates where lead_id = any ($1::uuid[])", [[first.lead, second.lead]])).toBe(0);
  });

  it("a template from a draft someone saved since is refused before anything is saved (re-review, concern 3)", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const { lead } = await newLead(officeId, { name: "Rhea Dunn", street: "4 Quarry St" });
    const estimateId = await start(office, lead);
    await saveDraft(office, estimateId, [fixed("Roof", [line()])]);
    const seen = await stamp(estimateId);
    await saveDraft(office, estimateId, [fixed("Roof", [line({ description: "Someone else's change" })])]);
    const before = await count("select count(*) as n from public.estimate_templates");
    expect(await failure(saveTemplate(office, { name: "Stale", fromEstimate: estimateId, expected: seen }))).toEqual({
      code: "40001",
      message: "Someone else changed this estimate. Reload to see it.",
    });
    expect(await count("select count(*) as n from public.estimate_templates")).toBe(before);
    // With the current stamp it saves the current draft.
    const id = await saveTemplate(office, { name: "Current", fromEstimate: estimateId });
    expect((await templateBody(id))[0]?.options[0]?.lines[0]?.description).toBe("Someone else's change");
    // A template save holds the draft still: a draft save waits for it to finish.
    const holder = await fx.as(officeId);
    await holder.query("begin");
    try {
      await holder.query(
        "select public.save_estimate_template(p_name => 'Held', p_from_estimate => $1, p_expected => $2)",
        [estimateId, await stamp(estimateId)],
      );
      let finished = false;
      const saving = saveDraft(office, estimateId, [fixed("Roof", [line({ description: "After" })])]).finally(() => {
        finished = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(finished).toBe(false);
      await holder.query("commit");
      await saving;
    } catch (error) {
      await holder.query("rollback");
      throw error;
    }
  });
});
