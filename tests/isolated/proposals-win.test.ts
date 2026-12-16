// 0038 part 3 on a throwaway Postgres: Win carries the accepted proposal (or one agreed in person), the homeowner
// joins the job without an invitation, deleting the customer erases their proposals and PDFs, and homeowner emails
// about a proposal stop when it closes (plan docs/superpowers/plans/2026-12-15-phase-3b-proposals.md Task 4).
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { defaultPicks, shapeProposalView } from "~/lib/proposals";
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

async function count(sql: string, params: unknown[] = []): Promise<number> {
  return Number((await p.one(admin().query<{ n: string }>(sql, params))).n);
}

async function leadOf(estimate: string): Promise<{ lead: string; customer: string }> {
  const row = await p.one(admin().query<{ lead_id: string; customer_id: string }>(
    "select e.lead_id, l.customer_id from public.estimates e join public.leads l on l.id = e.lead_id where e.id = $1",
    [estimate],
  ));
  return { lead: row.lead_id, customer: row.customer_id };
}

/** A sent proposal opened by its homeowner (a login signed in by email link). */
async function opened(email: string) {
  const office = await fx.person("office");
  const { estimate, version } = await p.savedVersion(office);
  const sent = await p.send(office, version, { email });
  const id = randomUUID();
  await admin().query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
  const home = await database().connectAs(id, [{ method: "otp", timestamp: 1 }]);
  await home.query("select public.redeem_proposal_link($1)", [sent.key]);
  const view = shapeProposalView((await p.one(home.query<{ v: unknown }>("select public.proposal_for_homeowner($1) as v", [sent.proposal]))).v);
  return { office, estimate, version, ...sent, ...(await leadOf(estimate)), home, homeId: id, view };
}

function win(client: Client, lead: string, inPerson: unknown = null, inviteEmail: string | null = null): Promise<string> {
  return p
    .one(
      client.query<{ id: string }>(
        "select public.win_lead(p_lead => $1, p_job_name => 'Miller Kitchen', p_invite_email => $2, p_invite_token => $3, p_in_person => $4::jsonb) as id",
        [lead, inviteEmail, inviteEmail === null ? null : "A".repeat(43), inPerson === null ? null : JSON.stringify(inPerson)],
      ),
    )
    .then((r) => r.id);
}

describe("Win, delete and email with proposals", () => {
  it("win carries the accepted proposal's picks", async () => {
    const o = await opened("w1@example.test");
    const cab = o.view.sections[0];
    if (cab === undefined) throw new Error("fixture");
    const picks = { [cab.id]: cab.options[2]?.id ?? "" };
    await o.home.query("select public.accept_proposal($1, $2::jsonb, $3, 'Dana Miller')", [o.proposal, JSON.stringify(picks), 1680000 + 145000]);
    // A change to the draft after acceptance is not frozen into a version by Win: the job carries what was accepted.
    const client = await fx.as(o.office);
    await p.changeDraft(o.office, o.estimate, "Changed after");
    const before = await count("select count(*) as n from public.estimate_versions where estimate_id = $1", [o.estimate]);
    const job = await win(client, o.lead);
    expect(await count("select count(*) as n from public.estimate_versions where estimate_id = $1", [o.estimate])).toBe(before);
    expect((await p.one(admin().query<{ job_id: string }>("select job_id from public.estimates where id = $1", [o.estimate]))).job_id).toBe(job);
    expect((await p.proposalRow(o.proposal)).status).toBe("accepted");
    expect((await p.one(admin().query<{ job_id: string | null }>("select job_id from public.files where id = $1", [o.file]))).job_id).toBe(job);
    const card = (await p.one(client.query<{ c: { acceptance: { total_cents: number; picks: Record<string, string> } } }>("select public.proposal_card($1) as c", [o.lead]))).c;
    expect(card.acceptance.total_cents).toBe(1825000);
    expect(card.acceptance.picks).toEqual(picks);
  });

  it("the recipient joins the job without an invitation", async () => {
    const o = await opened("w2@example.test");
    await o.home.query("select public.accept_proposal($1, $2::jsonb, $3, 'Dana Miller')", [o.proposal, JSON.stringify(defaultPicks(o.view)), 1340000]);
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = true");
    const job = await win(await fx.as(o.office), o.lead, null, "w2@example.test");
    expect(await count("select count(*) as n from public.job_members where job_id = $1 and user_id = $2 and removed_at is null", [job, o.homeId])).toBe(1);
    expect(await count("select count(*) as n from public.invitations where email = 'w2@example.test'")).toBe(0);
    // The homeowner can still read the PDF now that it belongs to the job.
    const ok = await p.one(o.home.query<{ ok: boolean }>("select public.can_read_file($1) as ok", [o.file]));
    expect(ok.ok).toBe(true);
  });

  it("win in person records who and when", async () => {
    const o = await opened("w3@example.test");
    const client = await fx.as(o.office);
    expect(await sqlState(win(client, o.lead))).toBe("22023");
    const cab = o.view.sections[0];
    if (cab === undefined) throw new Error("fixture");
    const picks = { [cab.id]: cab.options[0]?.id ?? "" };
    expect(await sqlState(win(client, o.lead, { proposal: o.proposal, picks: {} }))).toBe("22023");
    await win(client, o.lead, { proposal: o.proposal, picks });
    const row = await p.one(admin().query<{ kind: string; accepted_by: string; total: string; typed_name: string | null }>(
      "select kind, accepted_by, total_cents as total, typed_name from public.proposal_acceptances where proposal_id = $1",
      [o.proposal],
    ));
    expect(row).toEqual({ kind: "in_person", accepted_by: o.office, total: String(840000 + 145000), typed_name: null });
    expect((await p.proposalRow(o.proposal)).status).toBe("accepted");
  });

  it("win in person can name an older proposal; the open one is withdrawn", async () => {
    const o = await opened("w4@example.test");
    const second = await p.savedVersion(o.office, o.estimate, "Kitchen remodel, revised");
    const newer = await p.send(o.office, second.version, { email: "w4@example.test" });
    await win(await fx.as(o.office), o.lead, { proposal: o.proposal, picks: defaultPicks(o.view) });
    expect((await p.proposalRow(o.proposal)).status).toBe("accepted");
    expect((await p.proposalRow(newer.proposal)).status).toBe("withdrawn");
  });

  it("win with nothing sent works as before", async () => {
    const office = await fx.person("office");
    const { estimate } = await p.savedVersion(office);
    const client = await fx.as(office);
    await p.changeDraft(office, estimate, "Changed");
    const { lead } = await leadOf(estimate);
    await win(client, lead);
    expect(await count("select count(*) as n from public.estimate_versions where estimate_id = $1", [estimate])).toBe(2);
  });

  it("deleting the customer removes the proposal and returns its PDF path", async () => {
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = true");
    const o = await opened("w5@example.test");
    await o.home.query("select public.accept_proposal($1, $2::jsonb, $3, 'Dana Miller')", [o.proposal, JSON.stringify(defaultPicks(o.view)), 1340000]);
    await o.home.query("select public.ask_proposal_question($1, 'When can you start?')", [o.proposal]);
    const { path } = await p.one(admin().query<{ path: string }>("select path from public.files where id = $1", [o.file]));
    const owner = await fx.as(await fx.person("owner"));
    const { paths } = await p.one(owner.query<{ paths: string[] }>("select public.delete_customer($1, 'Dana Miller') as paths", [o.customer]));
    expect(paths).toContain(path);
    expect(await count("select count(*) as n from public.proposals where id = $1", [o.proposal])).toBe(0);
    expect(await count("select count(*) as n from public.proposal_acceptances where proposal_id = $1", [o.proposal])).toBe(0);
    expect(await count("select count(*) as n from public.files where id = $1", [o.file])).toBe(0);
    expect(await count("select count(*) as n from public.outbound_operations where template = 'proposal' and operation_key like $1", [`proposal:${o.proposal}:%`])).toBe(0);
    expect(await count(
      "select count(*) as n from public.audit_log where table_name in ('proposals', 'proposal_acceptances', 'proposal_events', 'proposal_recipients') and split_part(row_id, ':', 1) in (select $1::text union select id::text from public.proposal_events) and (before is not null and before <> '{\"erased\": true}'::jsonb or after is not null and after <> '{\"erased\": true}'::jsonb)",
      [o.proposal],
    )).toBe(0);
    expect(await count("select count(*) as n from public.audit_log where table_name = 'proposals' and row_id = $1", [o.proposal])).toBeGreaterThan(0);
  });

  it("a withdrawn or expired proposal's queued email is withdrawn", async () => {
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = true");
    const office = await fx.person("office");
    const { version } = await p.savedVersion(office);
    const sent = await p.send(office, version, { email: "w6@example.test" });
    const { key } = await p.one(admin().query<{ key: string }>("select operation_key as key from public.outbound_operations where operation_key like $1", [`proposal:${sent.proposal}:%`]));
    const due = async () => (await p.one(admin().query<{ due: boolean }>("select public.homeowner_message_still_due($1) as due", [key]))).due;
    expect(await due()).toBe(true);
    await admin().query("update public.proposals set expires_on = public.company_today() - 1 where id = $1", [sent.proposal]);
    expect(await due()).toBe(false);
    await admin().query("update public.proposals set expires_on = public.company_today() + 5 where id = $1", [sent.proposal]);
    expect(await due()).toBe(true);
    await (await fx.as(office)).query("select public.withdraw_proposal($1)", [sent.proposal]);
    expect(await due()).toBe(false);
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = false");
    expect(await due()).toBe(false);
  });

  it("no nudge after accept or decline", async () => {
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = true");
    const o = await opened("w7@example.test");
    const { epoch } = await p.one(admin().query<{ epoch: string }>("select floor(extract(epoch from stage_entered_at))::bigint as epoch from public.leads where id = $1", [o.lead]));
    const nudgeKey = `proposal_nudge:${o.lead}:${epoch}`;
    const due = async () => (await p.one(admin().query<{ due: boolean }>("select public.homeowner_message_still_due($1) as due", [nudgeKey]))).due;
    expect(await due()).toBe(true);
    await o.home.query("select public.decline_proposal($1)", [o.proposal]);
    expect(await due()).toBe(false);
  });
});
