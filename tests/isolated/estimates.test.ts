// 0035 part 2 on a throwaway Postgres: estimates on leads, the whole-draft save with its stale-stamp guard, lines
// from the library, frozen versions and the line math. Owner and office only, at every layer
// (plan docs/superpowers/plans/2026-12-14-phase-3a-estimating.md Task 3; spec 2026-12-14-phase-3a-estimating-design.md §5–§6).
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { estimateTotals } from "../../app/lib/estimate-math";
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
    "insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary, trades) values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878', array['Roofing'])",
  );
  await database().admin.query("insert into public.company_financial_settings (id) values (true)");
  await defaultCode();
});
afterAll(async () => {
  await started?.stop();
});

const STALE = "Someone else changed this estimate. Reload to see it.";
const READ_ONLY = "This estimate can't be changed now: the lead is won or lost.";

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
const credit = (amount: number): Line => ({ kind: "credit", description: "Existing work credit", unit: "lump_sum", qty_milli: 1000, unit_cost_cents: amount, markup_bps: 0 });
const allowance = (amount: number): Line => ({ kind: "allowance", description: "Tile allowance", unit: "lump_sum", qty_milli: 1000, unit_cost_cents: amount, markup_bps: 0 });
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

async function newLead(actorId: string, ownerId: string = actorId, name = "Dana Miller"): Promise<string> {
  const { rows } = await (await fx.as(actorId)).query<{ id: string }>(
    `select public.create_lead(p_customer_name => $2, p_phone => '7175550148', p_address => $3, p_description => '  Kitchen remodel ', p_source => 'repeat_customer',
       p_owner => $1, p_next_step => 'Call back', p_next_step_due => now() + interval '1 day') as id`,
    [ownerId, name, JSON.stringify({ address_line1: "221 Walnut Bottom Rd", city: "Mechanicsburg", region: "PA" })],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("lead not created");
  return id;
}

async function start(client: Client, leadId: string): Promise<string> {
  const { rows } = await client.query<{ id: string }>("select public.start_estimate(p_lead => $1) as id", [leadId]);
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("estimate not started");
  return id;
}

async function stamp(estimateId: string): Promise<Date> {
  const { rows } = await database().admin.query<{ draft_saved_at: Date }>("select draft_saved_at from public.estimates where id = $1", [estimateId]);
  const at = rows[0]?.draft_saved_at;
  if (at === undefined) throw new Error("estimate not found");
  return at;
}

function saveDraft(
  client: Client,
  estimateId: string,
  expected: Date | null,
  sections: unknown,
  opts: { title?: string; exclusions?: string | null; notes?: string | null } = {},
): Promise<Date> {
  return client
    .query<{ at: Date }>(
      "select public.save_estimate_draft(p_estimate => $1, p_expected => $2, p_title => $3, p_sections => $4::jsonb, p_exclusions => $5, p_notes => $6) as at",
      [estimateId, expected, opts.title ?? "Kitchen remodel", JSON.stringify(sections), opts.exclusions ?? null, opts.notes ?? null],
    )
    .then(({ rows }) => {
      const at = rows[0]?.at;
      if (at === undefined) throw new Error("no stamp returned");
      return at;
    });
}

/** The draft's current stamp, or null when there is no such estimate. */
async function currentStamp(estimateId: string): Promise<Date | null> {
  const { rows } = await database().admin.query<{ draft_saved_at: Date }>("select draft_saved_at from public.estimates where id = $1", [estimateId]);
  return rows[0]?.draft_saved_at ?? null;
}

/** Saves a version; expected defaults to the draft's current stamp (the screen is up to date). */
async function saveVersion(client: Client, estimateId: string, label: string | null = null, expected?: Date | null): Promise<string> {
  const at = expected === undefined ? await currentStamp(estimateId) : expected;
  const { rows } = await client.query<{ id: string }>(
    "select public.save_estimate_version(p_estimate => $1, p_expected => $2, p_label => $3) as id",
    [estimateId, at, label],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("version not saved");
  return id;
}

/** The draft as nested plain data, in order. */
async function readDraft(estimateId: string): Promise<unknown> {
  const { rows } = await database().admin.query<{ draft: unknown }>(
    `select coalesce(jsonb_agg(jsonb_build_object(
        'name', s.name,
        'recommended', (select o.sort from public.estimate_options o where o.id = s.recommended_option_id),
        'options', (select jsonb_agg(jsonb_build_object('name', o.name, 'lines', (
            select coalesce(jsonb_agg(to_jsonb(l) - 'id' - 'option_id' order by l.sort), '[]'::jsonb) from public.estimate_lines l where l.option_id = o.id
          )) order by o.sort) from public.estimate_options o where o.section_id = s.id)
      ) order by s.sort), '[]'::jsonb) as draft
      from public.estimate_sections s where s.estimate_id = $1`,
    [estimateId],
  );
  return rows[0]?.draft;
}

/** A version's sections in the same shape as readDraft. */
async function readVersion(versionId: string): Promise<unknown> {
  const { rows } = await database().admin.query<{ draft: unknown }>(
    `select coalesce(jsonb_agg(jsonb_build_object(
        'name', s.name,
        'recommended', (select o.sort from public.estimate_version_options o where o.id = s.recommended_option_id),
        'options', (select jsonb_agg(jsonb_build_object('name', o.name, 'lines', (
            select coalesce(jsonb_agg(to_jsonb(l) - 'id' - 'option_id' - 'line_cost_cents' - 'line_price_cents' - 'cost_code_code' - 'cost_code_name'
              order by l.sort), '[]'::jsonb)
            from public.estimate_version_lines l where l.option_id = o.id
          )) order by o.sort) from public.estimate_version_options o where o.section_id = s.id)
      ) order by s.sort), '[]'::jsonb) as draft
      from public.estimate_version_sections s where s.version_id = $1`,
    [versionId],
  );
  return rows[0]?.draft;
}

async function versionRow(versionId: string): Promise<Record<string, unknown>> {
  const { rows } = await database().admin.query<Record<string, unknown>>("select * from public.estimate_versions where id = $1", [versionId]);
  const row = rows[0];
  if (row === undefined) throw new Error("version not found");
  return row;
}

async function financial(markup: number | null, overhead: number | null): Promise<void> {
  await database().admin.query("update public.company_financial_settings set default_markup_bps = $1, overhead_bps = $2", [markup, overhead]);
}

async function returnedId(run: Promise<{ rows: { id: string | null }[] }>): Promise<string> {
  const { rows } = await run;
  const id = rows[0]?.id;
  if (id === undefined || id === null) throw new Error("no id returned");
  return id;
}

let defaultCodeId: string | undefined;
/** Every library item needs a cost code (0035): items saved by these tests get one shared code unless they name their own. */
async function defaultCode(): Promise<string> {
  if (defaultCodeId !== undefined) return defaultCodeId;
  const { rows } = await database().admin.query<{ id: string }>("insert into public.cost_codes (code, name) values ('DEFAULT', 'Default code') returning id");
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("no cost code id returned");
  defaultCodeId = id;
  return id;
}

async function saveItem(client: Client, item: Record<string, unknown>, id: string | null = null): Promise<string> {
  const withCode = { cost_code_id: await defaultCode(), ...item };
  return returnedId(client.query<{ id: string | null }>("select public.save_cost_item(p_id => $1, p_item => $2::jsonb) as id", [id, JSON.stringify(withCode)]));
}

async function libraryLines(client: Client, args: { item?: string; assembly?: string; qty: number | null }): Promise<Line[]> {
  const { rows } = await client.query<{ lines: Line[] }>(
    "select public.library_lines(p_item => $1, p_assembly => $2, p_qty_milli => $3) as lines",
    [args.item ?? null, args.assembly ?? null, args.qty],
  );
  return rows[0]?.lines ?? [];
}

const SHINGLES = { kind: "material", name: "Shingles", unit: "bundle", unit_cost_cents: 3895, markup_bps: null };
const ROOFER = { kind: "labor", name: "Roofer", unit: "hour", unit_cost_cents: 0, markup_bps: 1000, labor_role: "crew" };

describe("estimates", () => {
  it("start on a New lead moves it to Estimating and logs it", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const leadId = await newLead(officeId);
    await database().admin.query("update public.leads set stage_entered_at = now() - interval '3 days', stall_reminded_at = now() where id = $1", [leadId]);
    const estimateId = await start(office, leadId);
    const { rows: est } = await database().admin.query("select lead_id, job_id, title, exclusions, notes, created_by from public.estimates where id = $1", [estimateId]);
    expect(est[0]).toEqual({ lead_id: leadId, job_id: null, title: "Kitchen remodel", exclusions: null, notes: null, created_by: officeId });
    const { rows: lead } = await database().admin.query<{ stage: string; recent: boolean; stall_reminded_at: Date | null }>(
      "select stage, stage_entered_at > now() - interval '1 minute' as recent, stall_reminded_at from public.leads where id = $1",
      [leadId],
    );
    expect(lead[0]).toEqual({ stage: "estimating", recent: true, stall_reminded_at: null });
    const { rows: log } = await database().admin.query<{ kind: string; body: string }>(
      "select kind, body from public.lead_activities where lead_id = $1 and body <> 'Lead added' order by created_at",
      [leadId],
    );
    expect(log).toEqual([
      { kind: "system", body: "Estimate started" },
      { kind: "stage", body: "Moved to Estimating" },
    ]);
    expect(await readDraft(estimateId)).toEqual([]);

    // Contacted and Site visit move too; Proposal sent stays where it is.
    for (const [stage, after] of [
      ["contacted", "estimating"],
      ["site_visit", "estimating"],
      ["proposal_sent", "proposal_sent"],
    ] as const) {
      const id = await newLead(officeId);
      await office.query("select public.set_lead_stage($1, $2)", [id, stage]);
      await start(office, id);
      const { rows } = await database().admin.query<{ stage: string }>("select stage from public.leads where id = $1", [id]);
      expect(rows[0]?.stage).toBe(after);
    }

    // A closed lead can't start one; a missing lead is not found.
    const lost = await newLead(officeId);
    await office.query("select public.lose_lead($1, 'timing')", [lost]);
    expect(await sqlState(start(office, lost))).toBe("22023");
    expect(await sqlState(start(office, crypto.randomUUID()))).toBe("P0002");
  });

  it("one estimate per lead", async () => {
    const ownerId = await fx.person("owner");
    const owner = await fx.as(ownerId);
    const leadId = await newLead(ownerId);
    await start(owner, leadId);
    expect(await sqlState(start(await fx.as(await fx.person("office")), leadId))).toBe("23505");
    const { rows } = await database().admin.query<{ n: string }>("select count(*) as n from public.estimates where lead_id = $1", [leadId]);
    expect(rows[0]?.n).toBe("1");
  });

  it("draft save with a stale stamp is refused", async () => {
    const aliceId = await fx.person("office");
    const alice = await fx.as(aliceId);
    const bob = await fx.as(await fx.person("owner"));
    const estimateId = await start(alice, await newLead(aliceId));
    const loaded = await stamp(estimateId);

    const first = [fixed("Demolition", [line({ description: "Alice's line" })])];
    const aliceSaved = await saveDraft(alice, estimateId, loaded, first, { title: " Alice's title ", exclusions: " No permits \r\n", notes: "  " });
    expect(aliceSaved.getTime()).toBeGreaterThan(loaded.getTime());
    expect((await stamp(estimateId)).getTime()).toBe(aliceSaved.getTime());

    const bobs = [fixed("Framing", [line({ description: "Bob's line" })])];
    expect(await failure(saveDraft(bob, estimateId, loaded, bobs, { title: "Bob's title" }))).toEqual({ code: "40001", message: STALE });
    expect(await failure(saveDraft(bob, estimateId, null, bobs))).toEqual({ code: "40001", message: STALE });
    // Nothing of Bob's reached the draft.
    const draft = (await readDraft(estimateId)) as { name: string; options: { lines: { description: string }[] }[] }[];
    expect(draft.map((s) => s.name)).toEqual(["Demolition"]);
    expect(draft[0]?.options[0]?.lines[0]?.description).toBe("Alice's line");
    const { rows } = await database().admin.query("select title, exclusions, notes from public.estimates where id = $1", [estimateId]);
    expect(rows[0]).toEqual({ title: "Alice's title", exclusions: "No permits", notes: null });

    // After reloading, Bob's save goes through and gets a newer stamp.
    const bobSaved = await saveDraft(bob, estimateId, aliceSaved, bobs, { title: "Bob's title" });
    expect(bobSaved.getTime()).toBeGreaterThan(aliceSaved.getTime());
    expect((await readDraft(estimateId)) as unknown[]).toHaveLength(1);
    // Two quick saves in a row still get different stamps.
    const again = await saveDraft(bob, estimateId, bobSaved, bobs, { title: "Bob's title" });
    expect(again.getTime()).toBeGreaterThan(bobSaved.getTime());
  });

  it("draft save validates kinds, units, bounds, ≤3 options and a recommended option in its own section", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const estimateId = await start(office, await newLead(officeId));
    const two = (lines: Line[]): Section => ({
      name: "Cabinets",
      recommended_option_index: 1,
      options: [
        { name: "Good", lines },
        { name: "Better", lines: [line()] },
      ],
    });
    const options = (n: number): Section => ({
      name: "Counters",
      recommended_option_index: 0,
      options: Array.from({ length: n }, (_, i) => ({ name: `Option ${String(i + 1)}`, lines: [line()] })),
    });
    const cases: [string, unknown, string][] = [
      ["unknown line kind", [fixed("A", [line({ kind: "discount" })])], "23514"],
      ["unknown unit", [fixed("A", [line({ unit: "meters" })])], "23514"],
      ["unknown item kind", [fixed("A", [line({ item_kind: "tools" })])], "23514"],
      ["item kind on an allowance", [fixed("A", [{ ...allowance(100), item_kind: "material" }])], "23514"],
      ["quantity over the bound", [fixed("A", [line({ qty_milli: 1_000_000_001 })])], "23514"],
      ["negative quantity", [fixed("A", [line({ qty_milli: -1 })])], "23514"],
      ["negative cost", [fixed("A", [line({ unit_cost_cents: -1 })])], "23514"],
      ["cost over the bound", [fixed("A", [line({ unit_cost_cents: 100_000_001 })])], "23514"],
      ["markup over the bound", [fixed("A", [line({ markup_bps: 50_001 })])], "23514"],
      ["blank description", [fixed("A", [line({ description: " \n " })])], "23514"],
      ["description over 500", [fixed("A", [line({ description: "x".repeat(501) })])], "23514"],
      ["credit with a quantity", [fixed("A", [line(), { ...credit(100), qty_milli: 2000 }])], "23514"],
      ["credit with a markup", [fixed("A", [line(), { ...credit(100), markup_bps: 100 }])], "23514"],
      ["allowance not a lump sum", [fixed("A", [{ ...allowance(100), unit: "each" }])], "23514"],
      ["special order note without special order", [fixed("A", [line({ special_order_note: "6 weeks" })])], "23514"],
      ["section name over 120", [fixed("x".repeat(121), [line()])], "23514"],
      ["blank option name", [{ name: "A", recommended_option_index: 0, options: [{ name: " ", lines: [line()] }] }], "23514"],
      ["fractional quantity", [fixed("A", [line({ qty_milli: 1.5 })])], "22023"],
      ["quantity as text", [fixed("A", [line({ qty_milli: "1000" })])], "22023"],
      ["missing cost", [fixed("A", [line({ unit_cost_cents: null })])], "22023"],
      ["missing kind", [fixed("A", [line({ kind: null })])], "22023"],
      ["missing unit", [fixed("A", [line({ unit: null })])], "22023"],
      ["cost past a whole number column", [fixed("A", [line({ unit_cost_cents: 2_147_483_648 })])], "22023"],
      ["markup past a whole number column", [fixed("A", [line({ markup_bps: 1e12 })])], "22023"],
      ["special order as text", [fixed("A", [line({ special_order: "yes" })])], "22023"],
      ["cost code not an id", [fixed("A", [line({ cost_code_id: "07" })])], "22023"],
      ["unknown line key", [fixed("A", [line({ price: 5 })])], "22023"],
      ["unknown section key", [{ ...fixed("A", [line()]), recommended: 0 }], "22023"],
      ["unknown option key", [{ name: "A", recommended_option_index: 0, options: [{ name: "Good", lines: [line()], sort: 0 }] }], "22023"],
      ["four options", [options(4)], "22023"],
      ["no options", [options(0)], "22023"],
      ["recommended past the options", [{ ...two([line()]), recommended_option_index: 2 }], "22023"],
      ["recommended below zero", [{ ...two([line()]), recommended_option_index: -1 }], "22023"],
      ["no recommended option", [{ name: "A", options: [{ name: "Good", lines: [line()] }] }], "22023"],
      ["sections not a list", { name: "A" }, "22023"],
      ["lines not a list", [{ name: "A", recommended_option_index: 0, options: [{ name: "Good", lines: line() }] }], "22023"],
      ["101 sections", Array.from({ length: 101 }, (_, i) => fixed(`S${String(i)}`, [])), "22023"],
      [
        "2,001 lines counting every option",
        [
          {
            name: "Big",
            recommended_option_index: 0,
            options: [667, 667, 667].map((n, i) => ({ name: `O${String(i)}`, lines: Array.from({ length: n }, () => line()) })),
          },
        ],
        "22023",
      ],
      ["line price over the cap", [fixed("A", [line({ qty_milli: 100_001, unit_cost_cents: 100_000_000 })])], "22003"],
    ];
    const before = await stamp(estimateId);
    for (const [label, sections, code] of cases) {
      expect({ label, code: await sqlState(saveDraft(office, estimateId, before, sections)) }).toEqual({ label, code });
    }
    expect(await sqlState(saveDraft(office, estimateId, before, [fixed("A", [line()])], { title: " " }))).toBe("23514");
    expect(await sqlState(saveDraft(office, estimateId, before, [fixed("A", [line()])], { notes: "x".repeat(4001) }))).toBe("23514");
    expect(await sqlState(saveDraft(office, crypto.randomUUID(), before, []))).toBe("P0002");
    // Nothing was saved by any of them.
    expect((await stamp(estimateId)).getTime()).toBe(before.getTime());

    // The largest allowed draft saves: 2,000 lines over four options in two sections, one exactly at the price cap,
    // 4,000-character notes.
    const big = {
      name: "Big",
      recommended_option_index: 2,
      options: [667, 667, 665].map((n, i) => ({ name: `O${String(i)}`, lines: Array.from({ length: n }, () => line()) })),
    };
    const saved = await saveDraft(office, estimateId, before, [big, fixed("Cap", [line({ qty_milli: 100_000, unit_cost_cents: 100_000_000 })])], {
      notes: "é".repeat(4000),
    });
    const { rows } = await database().admin.query<{ n: string }>(
      "select count(*) as n from public.estimate_lines l join public.estimate_options o on o.id = l.option_id join public.estimate_sections s on s.id = o.section_id where s.estimate_id = $1",
      [estimateId],
    );
    expect(rows[0]?.n).toBe("2000");

    // A two-option section keeps its recommended option; in the table, a section can't point at another section's option.
    await saveDraft(office, estimateId, saved, [two([line()]), fixed("Paint", [line()])]);
    const draft = (await readDraft(estimateId)) as { recommended: number }[];
    expect(draft.map((s) => s.recommended)).toEqual([1, 0]);
    const { rows: ids } = await database().admin.query<{ section: string; foreign_option: string }>(
      `select s1.id as section, (select o.id from public.estimate_options o where o.section_id = s2.id limit 1) as foreign_option
         from public.estimate_sections s1 join public.estimate_sections s2 on s2.estimate_id = s1.estimate_id and s2.sort = 1
        where s1.estimate_id = $1 and s1.sort = 0`,
      [estimateId],
    );
    expect(
      await sqlState(
        database().admin.query("update public.estimate_sections set recommended_option_id = $2 where id = $1", [ids[0]?.section, ids[0]?.foreign_option]),
      ),
    ).toBe("23503");
  });

  it("credit larger than its option is refused", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const estimateId = await start(office, await newLead(officeId));
    const before = await stamp(estimateId);
    const tooBig = [fixed("Demolition", [line({ unit_cost_cents: 10000 }), credit(10001)])];
    expect(await failure(saveDraft(office, estimateId, before, tooBig))).toEqual({ code: "22023", message: "A credit can't be more than the option's price." });
    // A credit on its own is refused too; one equal to the option's price is allowed (price 0).
    expect(await sqlState(saveDraft(office, estimateId, before, [fixed("Demolition", [credit(1)])]))).toBe("22023");
    await saveDraft(office, estimateId, before, [fixed("Demolition", [line({ unit_cost_cents: 10000 }), credit(10000)])]);
  });

  it("library lines copy today's price, labor rate and default markup", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    await financial(2000, null);
    await database().admin.query(
      `insert into public.labor_rates (role, rate_cents_per_hour, effective_from) values
         ('crew', 4100, public.company_today() - 30), ('crew', 4500, public.company_today() - 1), ('crew', 9900, public.company_today() + 10)`,
    );
    const shingles = await saveItem(office, SHINGLES);
    const roofer = await saveItem(office, ROOFER);
    const crewLeadHours = await saveItem(office, { ...ROOFER, name: "Crew lead", labor_role: "crew_lead" });

    expect(await libraryLines(office, { item: shingles, qty: 30000 })).toEqual([
      line({
        item_kind: "material",
        description: "Shingles",
        unit: "bundle",
        qty_milli: 30000,
        unit_cost_cents: 3895,
        markup_bps: 2000,
        source_item_id: shingles,
      }),
    ]);
    expect(await libraryLines(office, { item: roofer, qty: 8000 })).toEqual([
      line({ item_kind: "labor", description: "Roofer", unit: "hour", qty_milli: 8000, unit_cost_cents: 4500, markup_bps: 1000, source_item_id: roofer }),
    ]);

    const assembly = await returnedId(
      office.query<{ id: string | null }>("select public.save_assembly(p_assembly => $1::jsonb, p_items => $2::jsonb) as id", [
        JSON.stringify({ name: "Reroof", unit: "square" }),
        JSON.stringify([
          { cost_item_id: shingles, qty_per_unit_milli: 3000 },
          { cost_item_id: roofer, qty_per_unit_milli: 333 },
        ]),
      ]),
    );
    const lines = await libraryLines(office, { assembly, qty: 1500 });
    expect(lines).toHaveLength(2);
    const group = lines[0]?.assembly_group;
    expect(typeof group).toBe("string");
    expect(lines).toEqual([
      line({ description: "Shingles", qty_milli: 4500, unit_cost_cents: 3895, markup_bps: 2000, source_item_id: shingles, source_assembly_id: assembly, assembly_group: group ?? null }),
      // 333 × 1.5 = 499.5 → 500, half up.
      line({
        item_kind: "labor",
        description: "Roofer",
        unit: "hour",
        qty_milli: 500,
        unit_cost_cents: 4500,
        markup_bps: 1000,
        source_item_id: roofer,
        source_assembly_id: assembly,
        assembly_group: group ?? null,
      }),
    ]);
    // Each addition gets its own group.
    expect((await libraryLines(office, { assembly, qty: 1000 }))[0]?.assembly_group).not.toBe(group);
    // The lines save as they come.
    const estimateId = await start(office, await newLead(officeId));
    await saveDraft(office, estimateId, await stamp(estimateId), [fixed("Roof", lines)]);

    // No default markup set: 0.
    await financial(null, null);
    expect((await libraryLines(office, { item: shingles, qty: 1000 }))[0]?.markup_bps).toBe(0);
    // An item archived since it went into the assembly comes along at its saved cost, marked.
    await office.query("select public.set_cost_item_archived($1, true)", [shingles]);
    const marked = await libraryLines(office, { assembly, qty: 1000 });
    expect(marked[0]).toMatchObject({ source_item_id: shingles, unit_cost_cents: 3895, archived_source: true });
    expect(marked[1]).toMatchObject({ archived_source: false });

    // Refusals: an archived item or assembly, no rate for the role, neither or both, quantity out of range.
    expect(await sqlState(libraryLines(office, { item: shingles, qty: 1000 }))).toBe("22023");
    expect(await sqlState(libraryLines(office, { item: crewLeadHours, qty: 1000 }))).toBe("22023");
    expect(await sqlState(libraryLines(office, { qty: 1000 }))).toBe("22023");
    expect(await sqlState(libraryLines(office, { item: roofer, assembly, qty: 1000 }))).toBe("22023");
    expect(await sqlState(libraryLines(office, { item: roofer, qty: -1 }))).toBe("22023");
    expect(await sqlState(libraryLines(office, { item: roofer, qty: 1_000_000_001 }))).toBe("22023");
    expect(await sqlState(libraryLines(office, { item: roofer, qty: null }))).toBe("22023");
    expect(await sqlState(libraryLines(office, { assembly, qty: 400_000_000 }))).toBe("22023");
    expect(await sqlState(libraryLines(office, { item: crypto.randomUUID(), qty: 1000 }))).toBe("P0002");
    await office.query("select public.set_assembly_archived($1, true)", [assembly]);
    expect(await sqlState(libraryLines(office, { assembly, qty: 1000 }))).toBe("22023");

    // A labor rate past a line's cost limit ($1,000,000.00 a unit) is refused by name, not copied.
    await database().admin.query("insert into public.labor_rates (role, rate_cents_per_hour, effective_from) values ('office', 100000001, public.company_today())");
    const officeHours = await saveItem(office, { ...ROOFER, name: "Office hours", labor_role: "office" });
    expect(await failure(libraryLines(office, { item: officeHours, qty: 1000 }))).toEqual({
      code: "22023",
      message: "That labor rate is over the line cost limit.",
    });
  });

  it("save version numbers 1, 2 and freezes settings", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const estimateId = await start(office, await newLead(officeId));
    // Nothing to freeze yet.
    expect(await sqlState(saveVersion(office, estimateId))).toBe("22023");
    await financial(2000, 1000);
    const cabinets: Section = {
      name: "Cabinets",
      recommended_option_index: 1,
      options: [
        { name: "Good", lines: [line({ unit_cost_cents: 10000 })] },
        { name: "Better", lines: [line({ qty_milli: 2000, unit_cost_cents: 7500, markup_bps: 2000 })] },
      ],
    };
    const tile = fixed("Tile", [allowance(50000), credit(5000)]);
    await saveDraft(office, estimateId, await stamp(estimateId), [cabinets, tile], { title: "Miller kitchen", exclusions: "No permits", notes: "Gate code 1234" });

    const v1 = await saveVersion(office, estimateId, "  First pass ");
    expect(await versionRow(v1)).toMatchObject({
      estimate_id: estimateId,
      number: 1,
      label: "First pass",
      saved_by: officeId,
      title: "Miller kitchen",
      exclusions: "No permits",
      notes: "Gate code 1234",
      default_markup_bps: 2000,
      overhead_bps: 1000,
      cost_cents: "65000",
      price_cents: "63000",
      low_price_cents: "55000",
      high_price_cents: "63000",
    });
    // Postgres's totals are the TypeScript ones.
    const ts = estimateTotals(
      [cabinets, tile].map((s) => ({
        recommendedOptionIndex: s.recommended_option_index,
        options: s.options.map((o) => ({
          lines: o.lines.map((l) => ({
            kind: l.kind as "item" | "allowance" | "credit",
            qtyMilli: Number(l.qty_milli),
            unitCostCents: Number(l.unit_cost_cents),
            markupBps: Number(l.markup_bps),
          })),
        })),
      })),
      1000,
    );
    expect(ts).toMatchObject({ costCents: 65000, priceCents: 63000, lowPriceCents: 55000, highPriceCents: 63000 });
    const { rows: options } = await database().admin.query(
      `select o.name, o.cost_cents, o.price_cents from public.estimate_version_options o
         join public.estimate_version_sections s on s.id = o.section_id where s.version_id = $1 order by s.sort, o.sort`,
      [v1],
    );
    expect(options).toEqual([
      { name: "Good", cost_cents: "10000", price_cents: "10000" },
      { name: "Better", cost_cents: "15000", price_cents: "18000" },
      { name: "Scope", cost_cents: "50000", price_cents: "45000" },
    ]);
    const { rows: lines } = await database().admin.query(
      `select l.kind, l.line_cost_cents, l.line_price_cents from public.estimate_version_lines l
         join public.estimate_version_options o on o.id = l.option_id join public.estimate_version_sections s on s.id = o.section_id
        where s.version_id = $1 order by s.sort, o.sort, l.sort`,
      [v1],
    );
    expect(lines).toEqual([
      { kind: "item", line_cost_cents: "10000", line_price_cents: "10000" },
      { kind: "item", line_cost_cents: "15000", line_price_cents: "18000" },
      { kind: "allowance", line_cost_cents: "50000", line_price_cents: "50000" },
      { kind: "credit", line_cost_cents: "0", line_price_cents: "-5000" },
    ]);
    expect(await readVersion(v1)).toEqual(await readDraft(estimateId));

    await financial(3000, null);
    // A version needs a change since the last one (branch review M-7).
    await saveDraft(office, estimateId, await stamp(estimateId), [cabinets, tile], { title: "Miller kitchen v2", exclusions: "No permits", notes: "Gate code 1234" });
    const v2 = await saveVersion(await fx.as(await fx.person("owner")), estimateId);
    expect(await versionRow(v2)).toMatchObject({ number: 2, label: null, default_markup_bps: 3000, overhead_bps: null });
    expect(await versionRow(v1)).toMatchObject({ number: 1, default_markup_bps: 2000, overhead_bps: 1000 });
    expect(await sqlState(saveVersion(office, crypto.randomUUID()))).toBe("P0002");
    await saveDraft(office, estimateId, await stamp(estimateId), [cabinets, tile], { title: "Miller kitchen v3" });
    expect(await sqlState(saveVersion(office, estimateId, "x".repeat(121)))).toBe("23514");
  });

  it("versions keep their prices when the library changes", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    await financial(null, null);
    const item = await saveItem(office, { ...SHINGLES, markup_bps: 2500 });
    const estimateId = await start(office, await newLead(officeId));
    // 12.5 bundles at $38.95 = $486.875 → $486.88; 25% markup → $608.60.
    await saveDraft(office, estimateId, await stamp(estimateId), [fixed("Roof", await libraryLines(office, { item, qty: 12500 }))]);
    const v1 = await saveVersion(office, estimateId);
    const frozen = async () =>
      (
        await database().admin.query<Record<string, unknown>>(
          `select l.unit_cost_cents, l.markup_bps, l.line_cost_cents, l.line_price_cents, v.cost_cents, v.price_cents
             from public.estimate_version_lines l join public.estimate_version_options o on o.id = l.option_id
             join public.estimate_version_sections s on s.id = o.section_id join public.estimate_versions v on v.id = s.version_id
            where v.id = $1`,
          [v1],
        )
      ).rows;
    const before = await frozen();
    expect(before).toEqual([{ unit_cost_cents: 3895, markup_bps: 2500, line_cost_cents: "48688", line_price_cents: "60860", cost_cents: "48688", price_cents: "60860" }]);

    await saveItem(office, { ...SHINGLES, unit_cost_cents: 5000, markup_bps: 4000 }, item);
    await financial(5000, 2000);
    expect(await frozen()).toEqual(before);
    // The draft keeps the price it copied too.
    const draft = (await readDraft(estimateId)) as { options: { lines: { unit_cost_cents: number; markup_bps: number }[] }[] }[];
    expect(draft[0]?.options[0]?.lines[0]).toMatchObject({ unit_cost_cents: 3895, markup_bps: 2500 });
  });

  it("versions can't be updated or deleted, even by the owner role", async () => {
    const ownerId = await fx.person("owner");
    const owner = await fx.as(ownerId);
    const estimateId = await start(owner, await newLead(ownerId));
    await saveDraft(owner, estimateId, await stamp(estimateId), [fixed("Roof", [line()])]);
    const versionId = await saveVersion(owner, estimateId);
    const admin = database().admin;
    const child = `(select s.id from public.estimate_version_sections s where s.version_id = '${versionId}')`;
    const changes = [
      `update public.estimate_versions set label = 'changed' where id = '${versionId}'`,
      `delete from public.estimate_versions where id = '${versionId}'`,
      `update public.estimate_version_sections set name = 'changed' where version_id = '${versionId}'`,
      `delete from public.estimate_version_sections where version_id = '${versionId}'`,
      `update public.estimate_version_options set name = 'changed' where section_id in ${child}`,
      `delete from public.estimate_version_options where section_id in ${child}`,
      `update public.estimate_version_lines set unit_cost_cents = 1 where option_id in (select o.id from public.estimate_version_options o where o.section_id in ${child})`,
      `delete from public.estimate_version_lines where option_id in (select o.id from public.estimate_version_options o where o.section_id in ${child})`,
      // Deleting the estimate would take its versions with it.
      `delete from public.estimates where id = '${estimateId}'`,
    ];
    // Even the database superuser is refused by the trigger.
    for (const sql of changes) expect({ sql, code: await sqlState(admin.query(sql)) }).toEqual({ sql, code: "P0001" });
    // Signed-in owners have no write grants at all.
    for (const sql of changes) expect({ sql, code: await sqlState(owner.query(sql)) }).toEqual({ sql, code: "42501" });
    expect(await sqlState(owner.query("insert into public.estimate_versions (estimate_id, number) values ($1, 9)", [estimateId]))).toBe("42501");
    expect(await sqlState(owner.query("insert into public.estimates (lead_id, title) values ($1, 'x')", [await newLead(ownerId)]))).toBe("42501");
    expect(await sqlState(owner.query("update public.estimates set title = 'x' where id = $1", [estimateId]))).toBe("42501");
    expect(await versionRow(versionId)).toMatchObject({ label: null, number: 1 });

    // Only with the erase flag on, for one transaction (set inside delete_customer, Task 4), do they go.
    await admin.query("begin");
    try {
      await admin.query("select set_config('app.erasing_customer', 'on', true)");
      await admin.query(`delete from public.estimates where id = '${estimateId}'`);
      const { rows } = await admin.query("select 1 from public.estimate_versions where id = $1", [versionId]);
      expect(rows).toEqual([]);
    } finally {
      await admin.query("rollback");
    }
    expect(await versionRow(versionId)).toMatchObject({ number: 1 });
  });

  it("copy version to draft restores it", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const estimateId = await start(office, await newLead(officeId));
    const first: Section[] = [
      {
        name: "Cabinets",
        recommended_option_index: 1,
        options: [
          { name: "Good", lines: [line({ special_order: true, special_order_note: "Six weeks", assembly_group: "g1" })] },
          { name: "Better", lines: [line({ unit_cost_cents: 20000 }), credit(500)] },
        ],
      },
      fixed("Tile", [allowance(30000)]),
    ];
    const firstSaved = await saveDraft(office, estimateId, await stamp(estimateId), first, { title: "Version one", exclusions: "No permits", notes: "Dog in yard" });
    const firstDraft = await readDraft(estimateId);
    const v1 = await saveVersion(office, estimateId);
    const changed = await saveDraft(office, estimateId, await stamp(estimateId), [fixed("Paint", [line({ description: "Paint" })])], { title: "Changed" });

    // Copying over a draft someone else saved since the screen loaded is refused, and nothing changes.
    expect(await failure(office.query("select public.copy_version_to_draft(p_version => $1, p_expected => $2)", [v1, firstSaved]))).toEqual({
      code: "40001",
      message: STALE,
    });
    expect((await stamp(estimateId)).getTime()).toBe(changed.getTime());
    const { rows } = await office.query<{ at: Date }>("select public.copy_version_to_draft(p_version => $1, p_expected => $2) as at", [v1, changed]);
    const restored = rows[0]?.at;
    expect(restored?.getTime()).toBeGreaterThan(changed.getTime());
    expect((await stamp(estimateId)).getTime()).toBe(restored?.getTime());
    expect(await readDraft(estimateId)).toEqual(firstDraft);
    const { rows: est } = await database().admin.query("select title, exclusions, notes from public.estimates where id = $1", [estimateId]);
    expect(est[0]).toEqual({ title: "Version one", exclusions: "No permits", notes: "Dog in yard" });
    // A save from before the copy is now stale; the version itself is untouched.
    expect(await sqlState(saveDraft(office, estimateId, changed, []))).toBe("40001");
    expect(await readVersion(v1)).toEqual(firstDraft);
    expect(await sqlState(office.query("select public.copy_version_to_draft($1, now())", [crypto.randomUUID()]))).toBe("P0002");
  });

  it("draft is read-only once the lead is Won or Lost, editable again after reopen", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const leadId = await newLead(officeId);
    const estimateId = await start(office, leadId);
    await saveDraft(office, estimateId, await stamp(estimateId), [fixed("Roof", [line()])]);
    const versionId = await saveVersion(office, estimateId);

    const refusedAll = async () => {
      const current = await stamp(estimateId);
      expect(await failure(saveDraft(office, estimateId, current, [fixed("Roof", [line({ description: "Later" })])]))).toEqual({
        code: "22023",
        message: READ_ONLY,
      });
      expect(await failure(saveVersion(office, estimateId))).toEqual({ code: "22023", message: READ_ONLY });
      expect(await failure(office.query("select public.copy_version_to_draft($1, $2)", [versionId, current]))).toEqual({ code: "22023", message: READ_ONLY });
      expect((await stamp(estimateId)).getTime()).toBe(current.getTime());
    };

    await office.query("select public.lose_lead($1, 'timing')", [leadId]);
    await refusedAll();
    await office.query("select public.reopen_lead($1, 'Call in spring', now() + interval '1 day')", [leadId]);
    await saveDraft(office, estimateId, await stamp(estimateId), [fixed("Roof", [line({ description: "After reopen" })])]);
    await saveVersion(office, estimateId);

    await office.query("select public.win_lead($1, 'Miller Kitchen')", [leadId]);
    await refusedAll();
  });

  it("nobody but owner and office reads or writes estimates", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const leadId = await newLead(officeId);
    const estimateId = await start(office, leadId);
    await saveDraft(office, estimateId, await stamp(estimateId), [fixed("Roof", [line()])]);
    const versionId = await saveVersion(office, estimateId);
    const item = await saveItem(office, SHINGLES);
    const freshLead = await newLead(officeId);
    const tables = [
      "estimates",
      "estimate_sections",
      "estimate_options",
      "estimate_lines",
      "estimate_versions",
      "estimate_version_sections",
      "estimate_version_options",
      "estimate_version_lines",
    ];
    // Owner and office read them.
    for (const table of tables) {
      const { rows } = await office.query<{ n: string }>(`select count(*) as n from public.${table}`);
      expect({ table, some: Number(rows[0]?.n) > 0 }).toEqual({ table, some: true });
    }

    const jobId = await fx.job();
    const people = [
      await fx.person("crew_lead"),
      await fx.person("crew"),
      await fx.person("sub"),
      await fx.person("homeowner"),
      await fx.person("office", { status: "disabled" }),
      await fx.person("owner", { status: "disabled" }),
    ];
    for (const id of people.slice(0, 4)) await fx.member(jobId, id);
    for (const id of people) {
      const client = await fx.as(id);
      for (const table of tables) {
        const { rows } = await client.query<{ n: string }>(`select count(*) as n from public.${table}`);
        expect({ id, table, n: rows[0]?.n }).toEqual({ id, table, n: "0" });
      }
      const calls: [string, unknown[]][] = [
        ["select public.start_estimate(p_lead => $1)", [freshLead]],
        ["select public.save_estimate_draft(p_estimate => $1, p_expected => now(), p_title => 'x', p_sections => '[]'::jsonb)", [estimateId]],
        ["select public.library_lines(p_item => $1, p_qty_milli => 1000)", [item]],
        ["select public.save_estimate_version(p_estimate => $1, p_expected => now())", [estimateId]],
        ["select public.copy_version_to_draft(p_version => $1, p_expected => now())", [versionId]],
        ["select public.estimate_line_price('item', 1000, 100, 0)", []],
        ["select public.estimate_line_cost(1000, 100)", []],
      ];
      for (const [sql, params] of calls) {
        expect({ id, sql, code: await sqlState(client.query(sql, params)) }).toEqual({ id, sql, code: "42501" });
      }
      const { message } = await failure(client.query("select public.start_estimate(p_lead => $1)", [freshLead]));
      expect(message).toBe("Only owner or office can work with estimates.");
    }
    const { rows } = await database().admin.query<{ n: string }>("select count(*) as n from public.estimates where lead_id = $1", [freshLead]);
    expect(rows[0]?.n).toBe("0");
  });

  it("starting notifies other owners and office; saving a version notifies the lead owner when someone else saved", async () => {
    const ownerId = await fx.person("owner");
    const leadOwnerId = await fx.person("office");
    const otherId = await fx.person("office");
    const disabledOwner = await fx.person("owner", { status: "disabled" });
    const disabledOffice = await fx.person("office", { status: "disabled" });
    const leadId = await newLead(leadOwnerId, leadOwnerId, "Pat Keller");
    const owner = await fx.as(ownerId);
    const estimateId = await start(owner, leadId);
    const notes = async (kind: string) =>
      (
        await database().admin.query<{ recipient_id: string; title: string; link_path: string; entity_type: string }>(
          "select recipient_id, title, link_path, entity_type from public.notifications where kind = $1 and entity_id = $2 order by recipient_id",
          [kind, estimateId],
        )
      ).rows;
    const started = await notes("estimate_started");
    expect(started.map((n) => n.recipient_id).sort()).toEqual(expect.arrayContaining([leadOwnerId, otherId].sort()));
    expect(started.map((n) => n.recipient_id)).not.toContain(ownerId);
    // Disabled owner and office people are not told.
    expect(started.map((n) => n.recipient_id)).not.toContain(disabledOwner);
    expect(started.map((n) => n.recipient_id)).not.toContain(disabledOffice);
    expect(started[0]).toMatchObject({ title: "Estimate started: Pat Keller", link_path: `/office/leads/${leadId}/estimate`, entity_type: "estimate" });

    await saveDraft(owner, estimateId, await stamp(estimateId), [fixed("Roof", [line()])]);
    await saveVersion(owner, estimateId);
    expect(await notes("estimate_version_saved")).toEqual([
      { recipient_id: leadOwnerId, title: "Version 1 saved: Pat Keller", link_path: `/office/leads/${leadId}/estimate`, entity_type: "estimate" },
    ]);
    // The lead owner saving their own version is not told about it (a changed draft: an unchanged one is refused, M-7).
    const leadOwner = await fx.as(leadOwnerId);
    await saveDraft(leadOwner, estimateId, await stamp(estimateId), [fixed("Roof", [line({ description: "Changed" })])]);
    await saveVersion(leadOwner, estimateId);
    expect(await notes("estimate_version_saved")).toHaveLength(1);
  });

  it("an estimate on a lead whose description is only blank characters is titled Estimate", async () => {
    const officeId = await fx.person("office");
    const leadId = await newLead(officeId);
    await database().admin.query("update public.leads set description = E'\\t\\u00a0\\u3000' where id = $1", [leadId]);
    const estimateId = await start(await fx.as(officeId), leadId);
    const { rows } = await database().admin.query("select title from public.estimates where id = $1", [estimateId]);
    expect(rows[0]).toEqual({ title: "Estimate" });
  });

  it("saving a version of a draft someone else saved since is refused", async () => {
    const aliceId = await fx.person("office");
    const alice = await fx.as(aliceId);
    const bob = await fx.as(await fx.person("owner"));
    const estimateId = await start(alice, await newLead(aliceId));
    const seen = await saveDraft(alice, estimateId, await stamp(estimateId), [fixed("Roof", [line()])]);
    await saveDraft(bob, estimateId, seen, [fixed("Roof", [line({ description: "Bob's change" })])]);
    expect(await failure(saveVersion(alice, estimateId, null, seen))).toEqual({ code: "40001", message: STALE });
    expect(await failure(saveVersion(alice, estimateId, null, null))).toEqual({ code: "40001", message: STALE });
    const { rows } = await database().admin.query<{ n: string }>("select count(*) as n from public.estimate_versions where estimate_id = $1", [estimateId]);
    expect(rows[0]?.n).toBe("0");
    // With the current stamp it saves, and the draft's stamp doesn't move.
    const current = await stamp(estimateId);
    await saveVersion(alice, estimateId, null, current);
    expect((await stamp(estimateId)).getTime()).toBe(current.getTime());
  });

  it("deleting the login that saved a version keeps the version, with no saver", async () => {
    const leadOwnerId = await fx.person("office");
    const saverId = await fx.person("office");
    const estimateId = await start(await fx.as(leadOwnerId), await newLead(leadOwnerId));
    const saver = await fx.as(saverId);
    await saveDraft(saver, estimateId, await stamp(estimateId), [fixed("Roof", [line()])]);
    const versionId = await saveVersion(saver, estimateId);
    await saver.end();
    const before = await versionRow(versionId);
    expect(before.saved_by).toBe(saverId);
    await database().admin.query("delete from auth.users where id = $1", [saverId]);
    const after = await versionRow(versionId);
    expect(after).toEqual({ ...before, saved_by: null });
    // Any other change is still refused, a saver given back included.
    const admin = database().admin;
    expect(await sqlState(admin.query("update public.estimate_versions set saved_by = $2 where id = $1", [versionId, leadOwnerId]))).toBe("P0001");
    expect(await sqlState(admin.query("update public.estimate_versions set label = 'x', saved_by = null where id = $1", [versionId]))).toBe("P0001");
    expect(await sqlState(admin.query("update public.estimate_versions set saved_by = null where id = $1", [versionId]))).toBe("P0001");
  });

  it("an estimate deleted while a save waits for it is reported gone, not changed (branch review M-3)", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const estimateId = await start(office, await newLead(officeId));
    const before = await stamp(estimateId);
    // A superuser connection holds the estimate's row, so the save waits on it after its first, unlocked read.
    const locker = await fx.as(officeId);
    await locker.query("reset role");
    await locker.query("begin");
    let saving: Promise<{ code: string | null; message: string | null }> | undefined;
    try {
      await locker.query("select 1 from public.estimates where id = $1 for update", [estimateId]);
      saving = failure(saveDraft(office, estimateId, before, [fixed("Roof", [line()])]));
      await waitForLockWait("save_estimate_draft");
      await locker.query("delete from public.estimates where id = $1", [estimateId]);
      await locker.query("commit");
    } catch (error) {
      await locker.query("rollback");
      throw error;
    }
    expect(await saving).toEqual({ code: "P0002", message: "Estimate not found" });
  });

  it("saving a version of a draft the same as the latest version is refused (branch review M-7)", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const estimateId = await start(office, await newLead(officeId));
    await saveDraft(office, estimateId, await stamp(estimateId), [fixed("Roof", [line()])]);
    await saveVersion(office, estimateId);
    // A second tap with the same stamp, and a later save with nothing changed, are both refused.
    expect(await failure(saveVersion(office, estimateId))).toEqual({ code: "22023", message: "Nothing has changed since version 1." });
    const versionCount = async () => {
      const { rows } = await database().admin.query<{ n: string }>("select count(*) as n from public.estimate_versions where estimate_id = $1", [estimateId]);
      return Number(rows[0]?.n);
    };
    expect(await versionCount()).toBe(1);
    // Saving the same draft again (a new stamp, the same content) changes nothing that a version would show.
    await saveDraft(office, estimateId, await stamp(estimateId), [fixed("Roof", [line()])]);
    expect(await failure(saveVersion(office, estimateId))).toEqual({ code: "22023", message: "Nothing has changed since version 1." });
    // A change to the title alone is a change.
    await saveDraft(office, estimateId, await stamp(estimateId), [fixed("Roof", [line()])], { title: "Roof only" });
    await saveVersion(office, estimateId);
    expect(await failure(saveVersion(office, estimateId))).toEqual({ code: "22023", message: "Nothing has changed since version 2." });
    expect(await versionCount()).toBe(2);
  });

  it("version lines keep their cost code's code and name as they were when saved (branch review M-8)", async () => {
    const officeId = await fx.person("office");
    const office = await fx.as(officeId);
    const code = `M8${crypto.randomUUID().slice(0, 6)}`;
    const { rows: codes } = await database().admin.query<{ id: string }>(
      "insert into public.cost_codes (code, name) values ($1, 'Roofing labor') returning id",
      [code],
    );
    const codeId = codes[0]?.id ?? "";
    const estimateId = await start(office, await newLead(officeId));
    await saveDraft(office, estimateId, await stamp(estimateId), [
      fixed("Roof", [line({ cost_code_id: codeId }), line({ description: "No code", cost_code_id: null })]),
    ]);
    const v1 = await saveVersion(office, estimateId);
    await database().admin.query("update public.cost_codes set code = $2, name = 'Renamed' where id = $1", [codeId, `${code}X`]);
    const { rows } = await database().admin.query(
      `select l.cost_code_id, l.cost_code_code, l.cost_code_name from public.estimate_version_lines l
         join public.estimate_version_options o on o.id = l.option_id join public.estimate_version_sections s on s.id = o.section_id
        where s.version_id = $1 order by l.sort`,
      [v1],
    );
    expect(rows).toEqual([
      { cost_code_id: codeId, cost_code_code: code, cost_code_name: "Roofing labor" },
      { cost_code_id: null, cost_code_code: null, cost_code_name: null },
    ]);
    // The snapshot isn't part of what a version says: the unchanged draft is still the same as version 1.
    expect(await failure(saveVersion(office, estimateId))).toEqual({ code: "22023", message: "Nothing has changed since version 1." });
  });
});

/** Waits until a session running `fn` waits on a row lock (at most 5 s). */
async function waitForLockWait(fn: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const { rows } = await database().admin.query<{ n: string }>(
      "select count(*) as n from pg_stat_activity where wait_event_type = 'Lock' and query like $1 and pid <> pg_backend_pid()",
      [`%${fn}%`],
    );
    if (Number(rows[0]?.n) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`No session running ${fn} waited on a lock`);
}
