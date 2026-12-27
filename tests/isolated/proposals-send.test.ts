import { randomUUID } from "node:crypto";
// 0038 part 1 on a throwaway Postgres: sending a saved version as a proposal, replacing, withdrawing, reviving, the
// held email and the settings (plan docs/superpowers/plans/2026-12-15-phase-3b-proposals.md Task 2;
// spec docs/superpowers/specs/2026-12-15-phase-3b-proposals-design.md §6–§7).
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

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await admin().query(
    "insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary, trades, warranty_terms, payment_terms) values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878', array['Kitchens'], 'One year on workmanship.', 'Due on receipt.')",
  );
  await admin().query("insert into public.company_financial_settings (id) values (true)");
  await admin().query(
    "insert into public.company_identifiers (label, value, show_on_documents, sort_order) values ('PA HIC', 'PA000001', true, 1), ('EIN', '00-0000000', false, 2)",
  );
});
afterAll(async () => {
  await started?.stop();
});
beforeEach(async () => {
  await admin().query("update public.company_lead_settings set homeowner_messages_enabled = false, proposal_price_view = 'option_totals', proposal_expiry_days = 30");
});

async function today(): Promise<string> {
  return (await p.one(admin().query<{ d: string }>("select public.company_today()::text as d"))).d;
}

describe("sending a proposal", () => {
  it("settings defaults are option_totals and 30 days", async () => {
    const row = await p.one(admin().query<{ v: string; d: number }>("select proposal_price_view as v, proposal_expiry_days as d from public.company_lead_settings"));
    expect(row).toEqual({ v: "option_totals", d: 30 });
    expect(await sqlState(admin().query("update public.company_lead_settings set proposal_expiry_days = 181"))).toBe("23514");
    expect(await sqlState(admin().query("update public.company_lead_settings set proposal_price_view = 'everything'"))).toBe("23514");
  });

  it("office sends a version and the lead moves to Proposal sent", async () => {
    const office = await fx.person("office");
    const { version } = await p.savedVersion(office);
    const sent = await p.send(office, version, { schedule: "  1/3 deposit  ", timing: "Start mid-February" });
    expect(sent.key).toMatch(/^[0-9a-f]{64}$/);
    const row = await p.proposalRow(sent.proposal);
    expect(row.status).toBe("open");
    expect(row.price_view).toBe("option_totals");
    expect(row.payment_schedule).toBe("1/3 deposit");
    expect(row.timing).toBe("Start mid-February");
    expect(row.warranty_terms).toBe("One year on workmanship.");
    expect(row.payment_terms).toBe("Due on receipt.");
    expect(row.identifiers).toEqual([{ label: "PA HIC", value: "PA000001" }]);
    expect(row.recipient_email).toBe("dana@example.test");
    expect(row.pdf_file_id).toBe(sent.file);
    expect(row.sent_at).not.toBeNull();
    const expires = await p.one(admin().query<{ d: string }>("select (public.company_today() + 30)::text as d"));
    expect((await p.one(admin().query<{ d: string }>("select expires_on::text as d from public.proposals where id = $1", [sent.proposal]))).d).toBe(expires.d);
    const lead = await p.one(
      admin().query<{ stage: string }>("select l.stage from public.leads l join public.estimates e on e.lead_id = l.id join public.proposals x on x.estimate_id = e.id where x.id = $1", [sent.proposal]),
    );
    expect(lead.stage).toBe("proposal_sent");
  });

  it("uses the price view the sender chose", async () => {
    const owner = await fx.person("owner");
    const { version } = await p.savedVersion(owner);
    const sent = await p.send(owner, version, { priceView: "line_items" });
    expect((await p.proposalRow(sent.proposal)).price_view).toBe("line_items");
  });

  it("a newer send replaces the open proposal and revokes its link", async () => {
    const office = await fx.person("office");
    const first = await p.savedVersion(office);
    const one = await p.send(office, first.version);
    const second = await p.savedVersion(office, first.estimate, "Kitchen remodel, revised");
    const two = await p.send(office, second.version);
    const old = await p.proposalRow(one.proposal);
    expect(old.status).toBe("replaced");
    expect(old.replaced_by).toBe(two.proposal);
    expect((await p.proposalRow(two.proposal)).status).toBe("open");
  });

  it("a newer send replaces an accepted proposal and keeps its acceptance", async () => {
    const office = await fx.person("office");
    const first = await p.savedVersion(office);
    const one = await p.send(office, first.version);
    await admin().query(
      `insert into public.proposal_acceptances (proposal_id, kind, picks, total_cents, accepted_by, email, typed_name)
       values ($1, 'homeowner', '{}'::jsonb, 1340000, $2, 'dana@example.test', 'Dana Miller')`,
      [one.proposal, office],
    );
    await admin().query("update public.proposals set status = 'accepted' where id = $1", [one.proposal]);
    const second = await p.savedVersion(office, first.estimate, "Kitchen remodel, revised");
    await p.send(office, second.version);
    expect((await p.proposalRow(one.proposal)).status).toBe("replaced");
    const kept = await p.one(admin().query<{ n: string }>("select count(*) as n from public.proposal_acceptances where proposal_id = $1", [one.proposal]));
    expect(Number(kept.n)).toBe(1);
  });

  it("only the latest version can be sent", async () => {
    const office = await fx.person("office");
    const first = await p.savedVersion(office);
    await p.savedVersion(office, first.estimate, "Kitchen remodel, revised");
    const client = await fx.as(office);
    expect(await sqlState(p.prepare(client, first.version))).toBe("22023");
  });

  it("a won or lost lead can't be sent a proposal", async () => {
    const office = await fx.person("office");
    const { estimate, version } = await p.savedVersion(office);
    const client = await fx.as(office);
    const { lead_id } = await p.one(admin().query<{ lead_id: string }>("select lead_id from public.estimates where id = $1", [estimate]));
    await client.query("select public.lose_lead(p_lead => $1, p_reason => 'price')", [lead_id]);
    expect(await sqlState(p.prepare(client, version))).toBe("22023");
  });

  it("refuses an email that belongs to a staff or trade partner account", async () => {
    const office = await fx.person("office");
    const crew = await fx.person("crew");
    const { version } = await p.savedVersion(office);
    const client = await fx.as(office);
    expect(await sqlState(p.prepare(client, version, { email: `${crew}@example.test` }))).toBe("22023");
    expect(await sqlState(p.prepare(client, version, { email: "not-an-email" }))).toBe("22023");
  });

  it("refuses an expiry in the past and text that is too long", async () => {
    const office = await fx.person("office");
    const { version } = await p.savedVersion(office);
    const client = await fx.as(office);
    expect(await sqlState(p.prepare(client, version, { expiresOn: "2000-01-01" }))).toBe("22023");
    expect(await sqlState(p.prepare(client, version, { schedule: "x".repeat(1001) }))).toBe("22023");
    expect(await sqlState(p.prepare(client, version, { timing: "x".repeat(301) }))).toBe("22023");
  });

  it("finish needs a ready estimate PDF", async () => {
    const office = await fx.person("office");
    const { version } = await p.savedVersion(office);
    const client = await fx.as(office);
    const proposal = await p.prepare(client, version);
    const photo = await fx.file("office");
    expect(await sqlState(p.finish(client, proposal, photo.id))).toBe("22023");
  });

  it("frozen columns can't change", async () => {
    const office = await fx.person("office");
    const { version } = await p.savedVersion(office);
    const sent = await p.send(office, version);
    expect(await sqlState(admin().query("update public.proposals set price_view = 'line_items' where id = $1", [sent.proposal]))).not.toBeNull();
    expect(await sqlState(admin().query("update public.proposals set payment_schedule = 'changed' where id = $1", [sent.proposal]))).not.toBeNull();
    expect(await sqlState(admin().query("delete from public.proposals where id = $1", [sent.proposal]))).not.toBeNull();
  });

  it("crew lead, crew, sub and homeowner call none", async () => {
    const office = await fx.person("office");
    const { version } = await p.savedVersion(office);
    const sent = await p.send(office, version);
    const { lead_id } = await p.one(admin().query<{ lead_id: string }>("select lead_id from public.proposals where id = $1", [sent.proposal]));
    for (const role of ["crew_lead", "crew", "sub", "homeowner"] as const) {
      const client = await fx.as(await fx.person(role));
      expect(await sqlState(p.prepare(client, version)), role).toBe("42501");
      expect(await sqlState(client.query("select public.withdraw_proposal($1)", [sent.proposal])), role).toBe("42501");
      expect(await sqlState(client.query("select public.revive_proposal($1, current_date + 5)", [sent.proposal])), role).toBe("42501");
      expect(await sqlState(client.query("select public.send_proposal_email($1)", [sent.proposal])), role).toBe("42501");
      expect(await sqlState(client.query("select public.proposal_card($1)", [lead_id])), role).toBe("42501");
      const { rows } = await client.query("select id from public.proposals");
      expect(rows, role).toHaveLength(0);
    }
  });

  it("email is held while homeowner messages are off", async () => {
    const office = await fx.person("office");
    const { version } = await p.savedVersion(office);
    const sent = await p.send(office, version);
    const row = await p.proposalRow(sent.proposal);
    expect(row.email_held_at).not.toBeNull();
    const queued = await p.one(admin().query<{ n: string }>("select count(*) as n from public.outbound_operations where template = 'proposal' and operation_key like $1", [`proposal:${sent.proposal}:%`]));
    expect(Number(queued.n)).toBe(0);
    expect(await sqlState((await fx.as(office)).query("select public.send_proposal_email($1)", [sent.proposal]))).toBe("22023");
  });

  it("email is queued with no link while homeowner messages are on, and Send email queues it again", async () => {
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = true");
    const office = await fx.person("office");
    const { version } = await p.savedVersion(office);
    const sent = await p.send(office, version);
    const op = await p.one(
      admin().query<{ recipient: string; payload: Record<string, unknown> }>(
        "select recipient, payload from public.outbound_operations where template = 'proposal' and operation_key like $1",
        [`proposal:${sent.proposal}:%`],
      ),
    );
    expect(op.recipient).toBe("dana@example.test");
    expect(op.payload.key).toBe(sent.key);
    expect(JSON.stringify(op.payload)).not.toMatch(/https?:|\/proposal\//);
    expect((await p.proposalRow(sent.proposal)).email_held_at).toBeNull();
    await new Promise((r) => setTimeout(r, 1100));
    await (await fx.as(office)).query("select public.send_proposal_email($1)", [sent.proposal]);
    const all = await p.one(admin().query<{ n: string }>("select count(*) as n from public.outbound_operations where template = 'proposal' and operation_key like $1", [`proposal:${sent.proposal}:%`]));
    expect(Number(all.n)).toBe(2);
  });

  it("withdraw closes an open proposal", async () => {
    const office = await fx.person("office");
    const { version } = await p.savedVersion(office);
    const sent = await p.send(office, version);
    await (await fx.as(office)).query("select public.withdraw_proposal($1)", [sent.proposal]);
    expect((await p.proposalRow(sent.proposal)).status).toBe("withdrawn");
    expect(await sqlState((await fx.as(office)).query("select public.withdraw_proposal($1)", [sent.proposal]))).toBe("22023");
  });

  it("revive needs an expired proposal and a date from today", async () => {
    const office = await fx.person("office");
    const { version } = await p.savedVersion(office);
    const sent = await p.send(office, version);
    const client = await fx.as(office);
    expect(await sqlState(client.query("select public.revive_proposal($1, public.company_today() + 10)", [sent.proposal]))).toBe("22023");
    await admin().query("alter table public.proposals disable trigger proposals_frozen");
    await admin().query("update public.proposals set expires_on = public.company_today() - 1 where id = $1", [sent.proposal]);
    await admin().query("alter table public.proposals enable trigger proposals_frozen");
    expect(await sqlState(client.query("select public.revive_proposal($1, public.company_today() - 1)", [sent.proposal]))).toBe("22023");
    await client.query("select public.revive_proposal($1, public.company_today() + 10)", [sent.proposal]);
    const row = await p.one(admin().query<{ d: string; revived: Date | null }>("select expires_on::text as d, revived_at as revived from public.proposals where id = $1", [sent.proposal]));
    expect(row.revived).not.toBeNull();
    expect(row.d).toBe((await p.one(admin().query<{ d: string }>("select (public.company_today() + 10)::text as d"))).d);
    expect(await today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("preparing proposals are invisible to proposal_card and swept after an hour", async () => {
    const office = await fx.person("office");
    const { estimate, version } = await p.savedVersion(office);
    const client = await fx.as(office);
    const proposal = await p.prepare(client, version);
    const { lead_id } = await p.one(admin().query<{ lead_id: string }>("select lead_id from public.estimates where id = $1", [estimate]));
    const card = await p.one(client.query<{ card: unknown }>("select public.proposal_card($1) as card", [lead_id]));
    expect(card.card).toBeNull();
    const orphan = await p.pdf(office);
    await admin().query("alter table public.proposals disable trigger proposals_frozen");
    await admin().query("update public.proposals set created_at = now() - interval '2 hours' where id = $1", [proposal]);
    await admin().query("alter table public.proposals enable trigger proposals_frozen");
    await admin().query("update public.files set created_at = now() - interval '2 hours' where id = $1", [orphan.id]);
    // An estimate PDF someone filed on a job, or shared with a person, isn't what a Send left behind (0048).
    const filed = randomUUID();
    const shared = randomUUID();
    const job = await fx.job("Filed estimate");
    const homeowner = await fx.person("homeowner");
    for (const [id, onJob] of [[filed, job], [shared, null]] as const) {
      await admin().query(
        `insert into public.files (id, bucket, path, job_id, audience, status, mime_type, byte_size, sha256, document_kind, created_at)
         values ($1, 'private-files', $2, $3, 'named_users', 'ready', 'application/pdf', 10, $4, 'estimate', now() - interval '2 hours')`,
        [id, `${id}/original`, onJob, "a".repeat(64)],
      );
    }
    await admin().query("insert into public.file_grants (file_id, user_id) values ($1, $2)", [shared, homeowner]);
    const swept = await p.one(admin().query<{ paths: string[] }>("select public.sweep_preparing_proposals() as paths"));
    expect(swept.paths).toContain(orphan.path);
    expect(swept.paths).not.toContain(`${filed}/original`);
    expect(swept.paths).not.toContain(`${shared}/original`);
    const left = await p.one(admin().query<{ n: string }>("select count(*) as n from public.proposals where id = $1", [proposal]));
    expect(Number(left.n)).toBe(0);
    // 0039: the record stays until the stored object is gone (objects first, then records), then is forgotten.
    const fileLeft = async () => Number((await p.one(admin().query<{ n: string }>("select count(*) as n from public.files where id = $1", [orphan.id]))).n);
    expect(await fileLeft()).toBe(1);
    const sent = await p.send(office, (await p.savedVersion(office)).version);
    const live = await p.one(admin().query<{ path: string }>("select f.path from public.files f join public.proposals x on x.pdf_file_id = f.id where x.id = $1", [sent.proposal]));
    const forgot = await p.one(admin().query<{ n: number }>("select public.forget_swept_proposal_pdfs($1::text[]) as n", [[orphan.path, live.path]]));
    expect(forgot.n).toBe(1);
    expect(await fileLeft()).toBe(0);
    expect(Number((await p.one(admin().query<{ n: string }>("select count(*) as n from public.files where path = $1", [live.path]))).n)).toBe(1);
    expect(await sqlState(client.query("select public.forget_swept_proposal_pdfs($1::text[])", [[orphan.path]]))).toBe("42501");
  });

  it("proposal_card shows the latest proposal for owner and office", async () => {
    const office = await fx.person("office");
    const { estimate, version } = await p.savedVersion(office);
    const sent = await p.send(office, version);
    const { lead_id } = await p.one(admin().query<{ lead_id: string }>("select lead_id from public.estimates where id = $1", [estimate]));
    const { card } = await p.one((await fx.as(office)).query<{ card: Record<string, unknown> }>("select public.proposal_card($1) as card", [lead_id]));
    expect(card.id).toBe(sent.proposal);
    expect(card.status).toBe("open");
    expect(card.expired).toBe(false);
    expect(card.version_number).toBe(1);
    expect(card.link_key).toBe(sent.key);
    expect(card.email_held).toBe(true);
    expect(card.acceptance).toBeNull();
    expect(card.events).toEqual([]);
  });

  it("discard removes only a preparing proposal, and only for its sender", async () => {
    const office = await fx.person("office");
    const other = await fx.person("office");
    const { version } = await p.savedVersion(office);
    const proposal = await p.prepare(await fx.as(office), version);
    expect(await sqlState((await fx.as(other)).query("select public.discard_proposal($1)", [proposal]))).toBe("42501");
    await (await fx.as(office)).query("select public.discard_proposal($1)", [proposal]);
    const left = await p.one(admin().query<{ n: string }>("select count(*) as n from public.proposals where id = $1", [proposal]));
    expect(Number(left.n)).toBe(0);
  });
});
