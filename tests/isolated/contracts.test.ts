// 0044 part 2 (Task 6) on a throwaway Postgres: contracts. A job won from a lead gets one contract, prepared from the
// accepted proposal (or picks agreed in person), with a payment schedule that adds up to the price; Send freezes a
// revision with its PDF and opens the signing requests; revise, withdraw and cancel void them; the executed PDF is
// stored once; Phase 5 asks contract_billing_open (plan docs/superpowers/plans/2026-12-17-phase-4-contracts.md Task 6;
// spec §7, §10).
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { renderQueuedEmail } from "~/lib/outbound/queue.server";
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
// One connection per person: every connection stays open until the throwaway Postgres stops.
const sessions = new Map<string, Promise<Client>>();
function as(userId: string): Promise<Client> {
  let session = sessions.get(userId);
  if (session === undefined) {
    session = fx.as(userId);
    sessions.set(userId, session);
  }
  return session;
}
const p = proposalSteps(database, as);
const TOTAL = 1340000; // Cabinets · Better 1,195,000 + Demolition 145,000
const SHA = "a".repeat(64);

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await admin().query(
    `insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary, trades, insurer_name, insurer_policy_number)
     values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878', array['Kitchens'], 'Keystone Mutual', 'KM-1')`,
  );
  await admin().query("insert into public.company_financial_settings (id) values (true)");
  await admin().query(
    `insert into public.contract_template_versions (number, sections) values (1, '[{"key":"0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e","title":"Scope","text":"Scope text.","initial":false},{"key":"1f1e2d3c-4b5a-4968-8778-695a4b3c2d1e","title":"Changes","text":"Changes text.","initial":true}]')`,
  );
});
afterAll(async () => {
  await started?.stop();
});
beforeEach(async () => {
  await admin().query("update public.company_lead_settings set homeowner_messages_enabled = false");
});

type Won = { owner: string; office: string; job: string; version: string; picks: Record<string, string> };

/** A lead won in person with Cabinets · Better (an in-person acceptance of a sent proposal). */
async function wonWithProposal(): Promise<Won> {
  const owner = await fx.person("owner");
  const office = await fx.person("office");
  const { estimate, version } = await p.savedVersion(office);
  const sent = await p.send(office, version, { email: `dana-${randomUUID().slice(0, 6)}@example.test` });
  const picks = await betterPicks(version);
  const lead = await p.one(admin().query<{ lead_id: string }>("select lead_id from public.estimates where id = $1", [estimate]));
  const job = await p.one(
    (await as(owner)).query<{ id: string }>("select public.win_lead(p_lead => $1, p_job_name => 'Miller Kitchen', p_in_person => $2::jsonb) as id", [
      lead.lead_id,
      JSON.stringify({ proposal: sent.proposal, picks }),
    ]),
  );
  return { owner, office, job: job.id, version, picks };
}
async function betterPicks(version: string): Promise<Record<string, string>> {
  const row = await p.one(
    admin().query<{ section: string; option: string }>(
      `select s.id as section, o.id as option from public.estimate_version_sections s join public.estimate_version_options o on o.section_id = s.id
       where s.version_id = $1 and s.name = 'Cabinets' and o.name = 'Better'`,
      [version],
    ),
  );
  return { [row.section]: row.option };
}
function draft(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    source: null,
    schedule: [
      { name: "Deposit", amount_cents: 446667, due_kind: "on_signing", due_on: null, stage: null },
      { name: "Cabinets installed", amount_cents: 446667, due_kind: "at_stage", due_on: null, stage: "Cabinets set and level" },
      { name: "Completion", amount_cents: 446666, due_kind: "on_date", due_on: "2027-03-26", stage: null },
    ],
    start_on: "2027-02-08",
    finish_on: "2027-03-26",
    signers: [{ name: "Dana Miller", email: `dana-${randomUUID().slice(0, 8)}@example.test` }],
    include_insurance: true,
    trade_partner_ids: [],
    ...over,
  };
}
async function contractPdf(): Promise<string> {
  const id = randomUUID();
  await admin().query(
    `insert into public.files (id, bucket, path, audience, status, mime_type, byte_size, sha256, document_kind)
     values ($1, 'private-files', $2, 'named_users', 'ready', 'application/pdf', 1000, $3, 'contract')`,
    [id, `${id}/contract.pdf`, SHA],
  );
  return id;
}
type Sent = { contract: string; revision: string; requests: { id: string; email: string | null; link_key: string | null; role: string }[] };
async function saveDraft(actor: string, job: string, d: Record<string, unknown>): Promise<string> {
  return (await p.one((await as(actor)).query<{ id: string }>("select public.save_contract_draft($1, $2::jsonb) as id", [job, JSON.stringify(d)]))).id;
}
async function send(actor: string, job: string, d: Record<string, unknown> = draft()): Promise<Sent> {
  const contract = await saveDraft(actor, job, d);
  const client = await fx.as(actor);
  const revision = (await p.one(client.query<{ id: string }>("select public.prepare_contract($1) as id", [contract]))).id;
  const r = await p.one(
    client.query<{ r: { requests: Sent["requests"] } }>("select public.finish_contract_send($1, $2, $3) as r", [revision, await contractPdf(), SHA]),
  );
  return { contract, revision, requests: r.r.requests };
}
async function login(email: string): Promise<{ id: string; client: Client }> {
  const id = randomUUID();
  await admin().query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
  return { id, client: await database().connectAs(id, [{ method: "otp", timestamp: 1 }]) };
}
async function signAll(sent: Sent, owner: string): Promise<void> {
  for (const r of sent.requests.filter((x) => x.role === "homeowner")) {
    const who = await login(r.email ?? "");
    await who.client.query("select public.redeem_signing_link($1)", [r.link_key]);
    await who.client.query("select public.sign_document($1, $2, 'Dana Miller', 'typed', null, $3::jsonb)", [r.id, SHA, JSON.stringify({ "1f1e2d3c-4b5a-4968-8778-695a4b3c2d1e": "DM" })]);
  }
  const ownerRequest = sent.requests.find((x) => x.role === "owner");
  await (await as(owner)).query("select public.sign_document($1, $2, 'John Osborn', 'typed')", [ownerRequest?.id, SHA]);
}
async function status(contract: string): Promise<string> {
  return (await p.one(admin().query<{ status: string }>("select status from public.contracts where id = $1", [contract]))).status;
}
async function billingOpen(job: string, actor: string): Promise<boolean> {
  return (await p.one((await as(actor)).query<{ open: boolean }>("select public.contract_billing_open($1) as open", [job]))).open;
}

describe("contracts", () => {
  it("schedule must equal the total", async () => {
    const w = await wonWithProposal();
    const off = draft({ schedule: [{ name: "Deposit", amount_cents: TOTAL - 1, due_kind: "on_signing", due_on: null, stage: null }] });
    const contract = await saveDraft(w.office, w.job, off);
    expect(await sqlState((await as(w.office)).query("select public.prepare_contract($1)", [contract]))).toBe("22023");
    const bad = [
      [{ name: "Deposit", amount_cents: TOTAL, due_kind: "on_date", due_on: null, stage: null }],
      [{ name: "Deposit", amount_cents: TOTAL, due_kind: "at_stage", due_on: null, stage: " " }],
      [{ name: " ", amount_cents: TOTAL, due_kind: "on_signing", due_on: null, stage: null }],
      [{ name: "Deposit", amount_cents: 0, due_kind: "on_signing", due_on: null, stage: null }, { name: "Rest", amount_cents: TOTAL, due_kind: "on_signing", due_on: null, stage: null }],
      [],
    ];
    for (const schedule of bad) {
      await saveDraft(w.office, w.job, draft({ schedule }));
      expect(await sqlState((await as(w.office)).query("select public.prepare_contract($1)", [contract])), JSON.stringify(schedule)).toBe("22023");
    }
    expect(await sqlState(saveDraft(w.office, w.job, draft({ finish_on: "2027-01-01" })).then((id) => (as(w.office)).then((c) => c.query("select public.prepare_contract($1)", [id]))))).toBe("22023");
  });

  it("a job made by hand can't have a contract", async () => {
    const office = await fx.person("office");
    const job = await fx.job("Hand Made");
    expect(await sqlState((await as(office)).query("select public.save_contract_draft($1, $2::jsonb)", [job, JSON.stringify(draft())]))).toBe("22023");
  });

  it("send opens one request per signer and holds emails while messages are off", async () => {
    const w = await wonWithProposal();
    const sent = await send(w.office, w.job, draft({ signers: [{ name: "Dana Miller", email: "dana-two@example.test" }, { name: "Sam Miller", email: "sam-two@example.test" }] }));
    expect(sent.requests.map((r) => r.role).sort()).toEqual(["homeowner", "homeowner", "owner"]);
    expect(await status(sent.contract)).toBe("sent");
    const row = await p.one(admin().query<{ email_held_at: string | null }>("select email_held_at from public.contracts where id = $1", [sent.contract]));
    expect(row.email_held_at).not.toBeNull();
    const queued = await admin().query("select 1 from public.outbound_operations where template = 'contract_signing' and recipient in ('dana-two@example.test', 'sam-two@example.test')");
    expect(queued.rows).toHaveLength(0);
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = true");
    await (await as(w.office)).query("select public.send_contract_emails($1)", [sent.contract]);
    const after = await admin().query<{ recipient: string; payload: Record<string, unknown> }>(
      "select recipient, payload from public.outbound_operations where template = 'contract_signing' and recipient in ('dana-two@example.test', 'sam-two@example.test') order by recipient",
    );
    expect(after.rows.map((r) => r.recipient)).toEqual(["dana-two@example.test", "sam-two@example.test"]);
    expect(JSON.stringify(after.rows[0]?.payload)).not.toMatch(/https?:/);
    const revision = await p.one(admin().query<{ total_cents: string; template_version_id: string | null }>("select total_cents::text, template_version_id from public.contract_revisions where id = $1", [sent.revision]));
    expect(revision.total_cents).toBe(String(TOTAL));
    expect(revision.template_version_id).not.toBeNull();
    const initials = await admin().query<{ initials_required: string[] }>("select initials_required from public.signing_requests where document_id = $1 and signer_role = 'homeowner'", [sent.revision]);
    expect(initials.rows[0]?.initials_required).toEqual(["1f1e2d3c-4b5a-4968-8778-695a4b3c2d1e"]);
  });

  it("revise after a signature voids every request and needs new signatures", async () => {
    const w = await wonWithProposal();
    const first = await send(w.office, w.job, draft({ signers: [{ name: "Dana Miller", email: "dana-revise@example.test" }] }));
    const dana = await login("dana-revise@example.test");
    const request = first.requests.find((r) => r.role === "homeowner");
    await dana.client.query("select public.redeem_signing_link($1)", [request?.link_key]);
    await dana.client.query("select public.sign_document($1, $2, 'Dana Miller', 'typed', null, $3::jsonb)", [request?.id, SHA, JSON.stringify({ "1f1e2d3c-4b5a-4968-8778-695a4b3c2d1e": "DM" })]);
    const second = await send(w.office, w.job, draft({ signers: [{ name: "Dana Miller", email: "dana-revise@example.test" }], start_on: "2027-02-15" }));
    expect(second.contract).toBe(first.contract);
    const old = await admin().query<{ status: string }>("select status from public.signing_requests where document_id = $1", [first.revision]);
    expect(old.rows.map((r) => r.status).sort()).toEqual(["signed", "voided"]);
    const fresh = await admin().query<{ status: string; user_id: string | null }>("select status, user_id from public.signing_requests where document_id = $1 and signer_role = 'homeowner'", [second.revision]);
    expect(fresh.rows).toEqual([{ status: "pending", user_id: dana.id }]);
    const numbers = await admin().query<{ number: number }>("select number from public.contract_revisions where contract_id = $1 order by number", [first.contract]);
    expect(numbers.rows.map((r) => r.number)).toEqual([1, 2]);
    // Dana's signature on revision 1 stands as a record, but that revision is no longer current: her page sends her on.
    const view = await p.one(dana.client.query<{ v: Record<string, unknown> }>("select public.contract_for_signer($1) as v", [request?.id]));
    expect((view.v.request as { status: string }).status).toBe("signed");
    expect(view.v.current).toBe(false);
    const newer = await p.one(admin().query<{ id: string }>("select id from public.signing_requests where document_id = $1 and signer_role = 'homeowner'", [second.revision]));
    expect(view.v.newer_request).toBe(newer.id);
    const owner1 = first.requests.find((r) => r.role === "owner");
    const ownerSign = await p.one((await as(w.owner)).query<{ r: { ok: boolean; reason: string } }>("select public.sign_document($1, $2, 'John Osborn', 'typed') as r", [owner1?.id, SHA]));
    expect(ownerSign.r).toMatchObject({ ok: false, reason: "voided" });
  });

  it("withdraw voids requests, then prepare again starts the next revision", async () => {
    const w = await wonWithProposal();
    const sent = await send(w.office, w.job);
    await (await as(w.office)).query("select public.withdraw_contract($1, 'Price changed')", [sent.contract]);
    expect(await status(sent.contract)).toBe("withdrawn");
    const requests = await admin().query<{ status: string }>("select status from public.signing_requests where document_id = $1", [sent.revision]);
    expect(requests.rows.every((r) => r.status === "voided")).toBe(true);
    const again = await send(w.office, w.job);
    expect(await status(again.contract)).toBe("sent");
  });

  it("cancel is owner only and executed only", async () => {
    const w = await wonWithProposal();
    const sent = await send(w.office, w.job);
    expect(await sqlState((await as(w.owner)).query("select public.cancel_contract($1, 'Dana', 'Selling', null)", [sent.contract]))).toBe("22023");
    await signAll(sent, w.owner);
    await admin().query("select public.finish_contract_execution($1, $2, $3)", [sent.revision, await contractPdf(), "c".repeat(64)]);
    expect(await sqlState((await as(w.office)).query("select public.cancel_contract($1, 'Dana', 'Selling', null)", [sent.contract]))).toBe("42501");
    await (await as(w.owner)).query("select public.cancel_contract($1, 'Dana Miller, by phone', 'Selling the house', 'Deposit kept')", [sent.contract]);
    const row = await p.one(admin().query<Record<string, unknown>>("select status, cancel_agreed_by, cancel_reason, cancel_settlement, cancelled_by from public.contracts where id = $1", [sent.contract]));
    expect(row).toEqual({ status: "cancelled", cancel_agreed_by: "Dana Miller, by phone", cancel_reason: "Selling the house", cancel_settlement: "Deposit kept", cancelled_by: w.owner });
    expect(await billingOpen(w.job, w.owner)).toBe(false);
  });

  it("contract_billing_open is false for draft, sent, signed, withdrawn, cancelled and true for executed", async () => {
    const w = await wonWithProposal();
    const contract = await saveDraft(w.office, w.job, draft());
    expect(await billingOpen(w.job, w.office)).toBe(false);
    const client = await fx.as(w.office);
    const revision = (await p.one(client.query<{ id: string }>("select public.prepare_contract($1) as id", [contract]))).id;
    const r = await p.one(client.query<{ r: { requests: Sent["requests"] } }>("select public.finish_contract_send($1, $2, $3) as r", [revision, await contractPdf(), SHA]));
    const sent: Sent = { contract, revision, requests: r.r.requests };
    expect(await billingOpen(w.job, w.office)).toBe(false);
    await signAll(sent, w.owner);
    expect(await status(contract)).toBe("signed");
    expect(await billingOpen(w.job, w.office)).toBe(false);
    await admin().query("select public.finish_contract_execution($1, $2, $3)", [revision, await contractPdf(), "c".repeat(64)]);
    expect(await status(contract)).toBe("executed");
    expect(await billingOpen(w.job, w.office)).toBe(true);
    const crew = await fx.as(await fx.person("crew"));
    expect(await sqlState(crew.query("select public.contract_billing_open($1)", [w.job]))).toBe("42501");
  });

  it("finish execution twice is a no-op, and the executed copy is delivered to each homeowner", async () => {
    const w = await wonWithProposal();
    const sent = await send(w.office, w.job);
    await signAll(sent, w.owner);
    const awaiting = await admin().query<{ id: string }>("select public.contracts_awaiting_execution() as id");
    expect(awaiting.rows.map((r) => r.id)).toContain(sent.revision);
    const file = await contractPdf();
    const first = await p.one(admin().query<{ done: boolean }>("select public.finish_contract_execution($1, $2, $3) as done", [sent.revision, file, "c".repeat(64)]));
    const second = await p.one(admin().query<{ done: boolean }>("select public.finish_contract_execution($1, $2, $3) as done", [sent.revision, await contractPdf(), "d".repeat(64)]));
    expect([first.done, second.done]).toEqual([true, false]);
    const row = await p.one(admin().query<{ executed_pdf_file_id: string; executed_sha256: string }>("select executed_pdf_file_id, executed_sha256 from public.contract_revisions where id = $1", [sent.revision]));
    expect(row).toEqual({ executed_pdf_file_id: file, executed_sha256: "c".repeat(64) });
    const deliveries = await admin().query<{ recipient_email: string; file_sha256: string; channel: string }>("select recipient_email, file_sha256, channel from public.document_deliveries where document_id = $1", [sent.revision]);
    const danaEmail = sent.requests.find((r) => r.role === "homeowner")?.email;
    expect(deliveries.rows).toEqual([{ recipient_email: danaEmail, file_sha256: "c".repeat(64), channel: "email" }]);
    expect(await sqlState((await as(w.owner)).query("select public.finish_contract_execution($1, $2, $3)", [sent.revision, file, "c".repeat(64)]))).toBe("42501");
  });

  it("the queued emails are ones the sender can send, once, and only while they are due (Task 7)", async () => {
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = true");
    const w = await wonWithProposal();
    const sent = await send(w.office, w.job);
    const request = sent.requests.find((r) => r.role === "homeowner");
    type Queued = { operation_key: string; recipient: string; payload: Record<string, unknown> };
    const queued = (prefix: string) =>
      p.one(admin().query<Queued>("select operation_key, recipient, payload from public.outbound_operations where starts_with(operation_key, $1)", [prefix]));
    const due = async (key: string) => (await p.one(admin().query<{ due: boolean }>("select public.homeowner_message_still_due($1) as due", [key]))).due;

    const signing = await queued(`contract:${String(request?.id)}:`);
    const email = renderQueuedEmail("contract_signing", signing.payload, "https://www.example.com");
    expect(email.text).toContain(`https://www.example.com/sign/${String(request?.link_key)}`);
    expect(JSON.stringify(signing.payload)).not.toMatch(/https?:/);
    expect(await due(signing.operation_key)).toBe(true);

    await signAll(sent, w.owner);
    expect(await due(signing.operation_key)).toBe(false);
    await admin().query("select public.finish_contract_execution($1, $2, $3)", [sent.revision, await contractPdf(), "c".repeat(64)]);
    const delivery = await p.one(admin().query<{ id: string; recipient_email: string }>("select id, recipient_email from public.document_deliveries where document_id = $1", [sent.revision]));
    const executed = await queued(`contract_executed:${delivery.id}:`);
    expect(executed.recipient).toBe(delivery.recipient_email);
    expect(executed.payload).toMatchObject({ delivery: delivery.id, companyName: "Test Renovations" });
    expect(executed.payload.title).toBe(signing.payload.title);
    // What loadExecutedCopy reads for the delivery: one signer, and the contract the link goes to.
    const read = await admin().query<{ contract_id: string }>(
      `select v.contract_id from public.document_deliveries d join public.contract_revisions v on v.id = d.document_id
       join public.signing_requests r on r.document_kind = 'contract' and r.document_id = v.id and r.signer_role = 'homeowner' and r.signer_email = d.recipient_email
       where d.id = $1 and r.signer_name is not null`,
      [delivery.id],
    );
    expect(read.rows).toEqual([{ contract_id: sent.contract }]);
    expect(await due(executed.operation_key)).toBe(true);
    // A failed copy can be sent again; a sent one can't.
    await admin().query("update public.document_deliveries set status = 'failed', attempts = 1, last_error = 'x' where id = $1", [delivery.id]);
    expect(await due(executed.operation_key)).toBe(true);
    await admin().query("update public.document_deliveries set status = 'sent', attempts = 2, last_error = null where id = $1", [delivery.id]);
    expect(await due(executed.operation_key)).toBe(false);
  });

  it("revisions and payment items can't change", async () => {
    const w = await wonWithProposal();
    const sent = await send(w.office, w.job);
    expect(await sqlState(admin().query("update public.contract_revisions set total_cents = 1 where id = $1", [sent.revision]))).toBe("42501");
    expect(await sqlState(admin().query("update public.contract_payment_items set amount_cents = 1 where revision_id = $1", [sent.revision]))).toBe("42501");
  });

  it("the warranty is the contract's last section, with initials of its own (0045)", async () => {
    await admin().query("update public.company_settings set warranty_terms = 'One year on workmanship.'");
    try {
      const w = await wonWithProposal();
      const sent = await send(w.office, w.job);
      const doc = await p.one(admin().query<{ terms: { key: string; title: string; text: string; initial: boolean }[]; warranty: string | null }>(
        "select document -> 'terms' as terms, document ->> 'warranty_terms' as warranty from public.contract_revisions where id = $1", [sent.revision],
      ));
      expect(doc.terms.map((t) => t.title)).toEqual(["Scope", "Changes", "Warranty"]);
      expect(doc.terms.at(-1)).toEqual({ key: "warranty", title: "Warranty", text: "One year on workmanship.", initial: true });
      expect(doc.warranty).toBeNull();
      const request = sent.requests.find((r) => r.role === "homeowner");
      const dana = await login(request?.email ?? "");
      await dana.client.query("select public.redeem_signing_link($1)", [request?.link_key]);
      const sign = (initials: Record<string, string>) =>
        dana.client.query("select public.sign_document($1, $2, 'Dana Miller', 'typed', null, $3::jsonb)", [request?.id, SHA, JSON.stringify(initials)]);
      const changes = { "1f1e2d3c-4b5a-4968-8778-695a4b3c2d1e": "DM" };
      expect(await sqlState(sign(changes))).toBe("22023");
      await sign({ ...changes, warranty: "DM" });
      const saved = await p.one(admin().query<{ initials: Record<string, { initials: string }> }>("select initials from public.signatures where request_id = $1", [request?.id]));
      expect(saved.initials.warranty?.initials).toBe("DM");
    } finally {
      await admin().query("update public.company_settings set warranty_terms = null");
    }
  });

  it("the signer reads their contract with no cost fields", async () => {
    const w = await wonWithProposal();
    const sent = await send(w.office, w.job, draft({ signers: [{ name: "Dana Miller", email: "dana-read@example.test" }] }));
    const request = sent.requests.find((r) => r.role === "homeowner");
    const dana = await login("dana-read@example.test");
    await dana.client.query("select public.redeem_signing_link($1)", [request?.link_key]);
    const view = await p.one(dana.client.query<{ v: Record<string, unknown> }>("select public.contract_for_signer($1) as v", [request?.id]));
    const text = JSON.stringify(view.v);
    expect(text).not.toMatch(/cost_cents|unit_cost|markup|margin|overhead/);
    expect(view.v.total_cents).toBe(TOTAL);
    expect(view.v.sha256).toBe(SHA);
    expect((view.v.sections as { name: string; options: unknown[] }[]).map((s) => [s.name, s.options.length])).toEqual([["Cabinets", 1], ["Demolition", 1]]);
    expect(view.v.parties).toMatchObject({ company: { legal_name: "Test Renovations", insurer: { name: "Keystone Mutual", policy: "KM-1" } } });
    const mine = await dana.client.query<{ request_id: string }>("select request_id from public.my_contracts()");
    expect(mine.rows.map((r) => r.request_id)).toEqual([request?.id]);
  });

  it("a staff email can't be a signer", async () => {
    const w = await wonWithProposal();
    const staffEmail = (await p.one(admin().query<{ email: string }>("select email from auth.users where id = $1", [w.office]))).email;
    const contract = await saveDraft(w.office, w.job, draft({ signers: [{ name: "Office Person", email: staffEmail }] }));
    expect(await sqlState((await as(w.office)).query("select public.prepare_contract($1)", [contract]))).toBe("22023");
  });

  it("a job won with no proposal takes in-person picks", async () => {
    const owner = await fx.person("owner");
    const { estimate, version } = await p.savedVersion(owner);
    const lead = await p.one(admin().query<{ lead_id: string }>("select lead_id from public.estimates where id = $1", [estimate]));
    const job = await p.one((await as(owner)).query<{ id: string }>("select public.win_lead(p_lead => $1, p_job_name => 'No Proposal') as id", [lead.lead_id]));
    const noSource = await saveDraft(owner, job.id, draft());
    expect(await sqlState((await as(owner)).query("select public.prepare_contract($1)", [noSource]))).toBe("22023");
    const sent = await send(owner, job.id, draft({ source: { version, picks: await betterPicks(version) } }));
    const rev = await p.one(admin().query<{ source_kind: string; in_person_by: string; total_cents: string }>("select source_kind, in_person_by, total_cents::text from public.contract_revisions where id = $1", [sent.revision]));
    expect(rev).toEqual({ source_kind: "in_person", in_person_by: owner, total_cents: String(TOTAL) });
  });

  it("tells the owner it's ready to countersign, once, when two homeowners sign at the same moment", async () => {
    const w = await wonWithProposal();
    const emails = [`dana-${randomUUID().slice(0, 8)}@example.test`, `sam-${randomUUID().slice(0, 8)}@example.test`];
    const sent = await send(w.office, w.job, draft({ signers: emails.map((email, i) => ({ name: `Signer ${String(i)}`, email })) }));
    const signers = [];
    for (const r of sent.requests.filter((x) => x.role === "homeowner")) {
      const who = await login(r.email ?? "");
      await who.client.query("select public.redeem_signing_link($1)", [r.link_key]);
      signers.push({ client: who.client, request: r.id });
    }
    const initials = JSON.stringify({ "1f1e2d3c-4b5a-4968-8778-695a4b3c2d1e": "DM" });
    const [first, second] = signers;
    if (first === undefined || second === undefined) throw new Error("fixture");
    const sign = (s: { client: Client; request: string }) => s.client.query("select public.sign_document($1, $2, 'Signer', 'typed', null, $3::jsonb)", [s.request, SHA, initials]);
    // Both signatures are in flight together: neither has been saved when the other is checked.
    await first.client.query("begin");
    await second.client.query("begin");
    await sign(first);
    const other = sign(second);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await first.client.query("commit");
    await other;
    await second.client.query("commit");
    const told = await admin().query("select 1 from public.notifications where kind = 'contract_ready_to_countersign' and entity_id = $1 and recipient_id = $2", [sent.contract, w.owner]);
    expect(told.rows).toHaveLength(1);
  });

  it("resend emails only the signer asked for, and only while they still sign", async () => {
    const w = await wonWithProposal();
    const [dana, sam] = [`dana-${randomUUID().slice(0, 8)}@example.test`, `sam-${randomUUID().slice(0, 8)}@example.test`];
    const sent = await send(w.office, w.job, draft({ signers: [{ name: "Dana Miller", email: dana }, { name: "Sam Miller", email: sam }] }));
    const samRequest = sent.requests.find((r) => r.email === sam);
    const ownerRequest = sent.requests.find((r) => r.role === "owner");
    const office = await as(w.office);
    const resend = (request: string | undefined) => office.query("select public.resend_signing_email($1)", [request]);
    expect(await sqlState(resend(samRequest?.id)), "messages off").toBe("22023");
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = true");
    await resend(samRequest?.id);
    const queued = await admin().query<{ recipient: string; operation_key: string; payload: Record<string, unknown> }>(
      "select recipient, operation_key, payload from public.outbound_operations where recipient in ($1, $2)",
      [dana, sam],
    );
    expect(queued.rows.map((r) => r.recipient)).toEqual([sam]);
    expect(queued.rows[0]?.operation_key).toMatch(new RegExp(`^contract:${samRequest?.id ?? ""}:\\d+$`));
    expect(queued.rows[0]?.payload).toMatchObject({ key: samRequest?.link_key, signerName: "Sam Miller", revision: 1 });
    expect(await sqlState(resend(samRequest?.id)), "tapped twice").toBe("22023");
    // Dana's email is still held: resending Sam's says nothing about hers.
    const held = await p.one(admin().query<{ held: boolean }>("select email_held_at is not null as held from public.contracts where id = $1", [sent.contract]));
    expect(held.held).toBe(true);
    expect(await sqlState(resend(ownerRequest?.id)), "the owner has no link").toBe("22023");
    await office.query("select public.withdraw_contract($1, 'Changed their minds')", [sent.contract]);
    expect(await sqlState(resend(samRequest?.id)), "withdrawn").toBe("22023");
  });

  it("resend of a signed copy goes to one homeowner, never twice while one is on its way", async () => {
    const w = await wonWithProposal();
    const email = `dana-${randomUUID().slice(0, 8)}@example.test`;
    await admin().query("update public.company_lead_settings set homeowner_messages_enabled = true");
    const sent = await send(w.office, w.job, draft({ signers: [{ name: "Dana Miller", email }] }));
    await signAll(sent, w.owner);
    await admin().query("select public.finish_contract_execution($1, $2, $3)", [sent.revision, await contractPdf(), SHA]);
    const delivery = await p.one(admin().query<{ id: string }>("select id from public.document_deliveries where document_id = $1", [sent.revision]));
    const copies = async () =>
      (await admin().query("select 1 from public.outbound_operations where template = 'contract_executed' and recipient = $1", [email])).rows.length;
    expect(await copies()).toBe(1);
    const office = await as(w.office);
    const resend = () => office.query("select public.resend_contract_copy($1)", [delivery.id]);
    expect(await sqlState(resend()), "already on its way").toBe("22023");
    for (const status of ["failed", "sent"]) {
      await admin().query("update public.outbound_operations set status = 'sent' where recipient = $1", [email]);
      const before = await copies();
      await admin().query("update public.document_deliveries set status = $2 where id = $1", [delivery.id, status]);
      await resend();
      expect(await copies(), status).toBe(before + 1);
      expect((await p.one(admin().query<{ status: string }>("select status from public.document_deliveries where id = $1", [delivery.id]))).status).toBe("queued");
    }
  });

  it("a job with only a contract draft can be deleted; one with a sent contract can't", async () => {
    const owner = await fx.person("owner");
    const { estimate, version } = await p.savedVersion(owner);
    const lead = await p.one(admin().query<{ lead_id: string }>("select lead_id from public.estimates where id = $1", [estimate]));
    const win = async () => (await p.one((await as(owner)).query<{ id: string }>("select public.win_lead(p_lead => $1, p_job_name => 'Deletable') as id", [lead.lead_id]))).id;
    const remove = async (job: string) => (await as(owner)).query("select public.delete_job($1)", [job]);
    const source = { version, picks: await betterPicks(version) };
    const first = await win();
    const draftId = await saveDraft(owner, first, draft({ source }));
    await remove(first);
    expect((await admin().query("select 1 from public.contracts where job_id = $1", [first])).rows).toHaveLength(0);
    // The draft named the homeowners: its history keeps that it existed, not what it said.
    const history = await admin().query<{ before: unknown; after: unknown }>("select before, after from public.audit_log where table_name = 'contracts' and row_id = $1", [draftId]);
    expect(history.rows.length).toBeGreaterThan(0);
    for (const r of history.rows) expect([r.before, r.after].filter((v) => v !== null)).toEqual([r.before, r.after].filter((v) => v !== null).map(() => ({ erased: true })));
    const second = await win();
    const sent = await send(owner, second, draft({ source }));
    expect(await sqlState(remove(second))).toBe("22023");
    await (await as(owner)).query("select public.withdraw_contract($1, 'Changed their minds')", [sent.contract]);
    expect(await sqlState(remove(second)), "a withdrawn contract is still a record").toBe("22023");
  });

  it("crew lead, crew, sub and a homeowner who isn't a signer call none", async () => {
    const w = await wonWithProposal();
    const sent = await send(w.office, w.job);
    const request = sent.requests.find((r) => r.role === "homeowner")?.id;
    for (const role of ["crew_lead", "crew", "sub", "homeowner"] as const) {
      const client = await fx.as(await fx.person(role));
      const calls: Record<string, () => Promise<unknown>> = {
        save_contract_draft: () => client.query("select public.save_contract_draft($1, '{}'::jsonb)", [w.job]),
        prepare_contract: () => client.query("select public.prepare_contract($1)", [sent.contract]),
        withdraw_contract: () => client.query("select public.withdraw_contract($1, 'x')", [sent.contract]),
        cancel_contract: () => client.query("select public.cancel_contract($1, 'x', 'x', null)", [sent.contract]),
        contract_card: () => client.query("select public.contract_card($1)", [w.job]),
        send_contract_emails: () => client.query("select public.send_contract_emails($1)", [sent.contract]),
        resend_signing_email: () => client.query("select public.resend_signing_email($1)", [request]),
        resend_contract_copy: () => client.query("select public.resend_contract_copy($1)", [request]),
        contract_for_signer: () => client.query("select public.contract_for_signer($1)", [request]),
      };
      for (const [name, call] of Object.entries(calls)) expect(await sqlState(call()), `${role} ${name}`).toBe("42501");
      for (const table of ["contracts", "contract_revisions", "contract_payment_items"]) {
        expect((await client.query(`select 1 from public.${table}`)).rows, `${role} ${table}`).toHaveLength(0);
      }
    }
  });
});
