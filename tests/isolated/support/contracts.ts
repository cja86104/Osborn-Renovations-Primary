// Shared steps for the Phase 5A payment tests (plan docs/superpowers/plans/2026-12-28-phase-5a-payments.md): a job won
// from a lead whose contract is sent, signed and executed the way the app does it, and an invoice sent the way the
// server sends one (prepare, PDF, finish).
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import type { fixtures } from "./fixtures";
import type { IsolatedDatabase } from "./postgres";
import type { proposalSteps } from "./proposals";

/** Cabinets · Better 1,195,000 + Demolition 145,000: the kitchen every fixture here sells. */
export const CONTRACT_TOTAL = 1340000;
export const SHA = "a".repeat(64);
const INITIALED = "1f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";

export type ScheduleItem = { name: string; amount_cents: number; due_kind: "on_signing" | "on_date" | "at_stage"; due_on: string | null; stage: string | null };
export const SCHEDULE: ScheduleItem[] = [
  { name: "Deposit", amount_cents: 446667, due_kind: "on_signing", due_on: null, stage: null },
  { name: "Cabinets installed", amount_cents: 446667, due_kind: "at_stage", due_on: null, stage: "Cabinets set and level" },
  { name: "Completion", amount_cents: 446666, due_kind: "on_date", due_on: "2999-03-26", stage: null },
];

export type Homeowner = { id: string; email: string; client: Client };
export type SentContract = { owner: string; office: string; job: string; contract: string; revision: string; requests: { id: string; email: string | null; link_key: string | null; role: string }[] };
export type ExecutedContract = SentContract & { homeowners: Homeowner[] };

export function contractSteps(
  database: () => IsolatedDatabase,
  fx: ReturnType<typeof fixtures>,
  p: ReturnType<typeof proposalSteps>,
  as: (userId: string) => Promise<Client>,
) {
  const admin = () => database().admin;

  /** The company, its settings and a contract template, once per database. */
  async function company(): Promise<void> {
    await admin().query(
      `insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary, trades, insurer_name, insurer_policy_number)
       values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878', array['Kitchens'], 'Keystone Mutual', 'KM-1')`,
    );
    await admin().query("insert into public.company_financial_settings (id) values (true)");
    await admin().query(
      `insert into public.contract_template_versions (number, sections) values (1, '[{"key":"0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e","title":"Scope","text":"Scope text.","initial":false},{"key":"${INITIALED}","title":"Changes","text":"Changes text.","initial":true}]')`,
    );
  }

  async function storedPdf(kind: "contract" | "invoice"): Promise<string> {
    const id = randomUUID();
    await admin().query(
      `insert into public.files (id, bucket, path, audience, status, mime_type, byte_size, sha256, document_kind)
       values ($1, 'private-files', $2, 'named_users', 'ready', 'application/pdf', 1000, $3, $4)`,
      [id, `${id}/${kind}.pdf`, SHA, kind],
    );
    return id;
  }

  async function login(email: string): Promise<Homeowner> {
    const id = randomUUID();
    await admin().query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
    return { id, email, client: await database().connectAs(id, [{ method: "otp", timestamp: 1 }]) };
  }

  /** A won job's contract, sent for signing. */
  async function sentContract(opts: { schedule?: ScheduleItem[]; signers?: number } = {}): Promise<SentContract> {
    const owner = await fx.person("owner");
    const office = await fx.person("office");
    const { estimate, version } = await p.savedVersion(office);
    const sent = await p.send(office, version, { email: `dana-${randomUUID().slice(0, 8)}@example.test` });
    const pick = await p.one(
      admin().query<{ section: string; option: string }>(
        `select s.id as section, o.id as option from public.estimate_version_sections s join public.estimate_version_options o on o.section_id = s.id
         where s.version_id = $1 and s.name = 'Cabinets' and o.name = 'Better'`,
        [version],
      ),
    );
    const lead = await p.one(admin().query<{ lead_id: string }>("select lead_id from public.estimates where id = $1", [estimate]));
    const job = (
      await p.one(
        (await as(owner)).query<{ id: string }>("select public.win_lead(p_lead => $1, p_job_name => 'Miller Kitchen', p_in_person => $2::jsonb) as id", [
          lead.lead_id,
          JSON.stringify({ proposal: sent.proposal, picks: { [pick.section]: pick.option } }),
        ]),
      )
    ).id;
    const names = ["Dana Miller", "Sam Miller"].slice(0, opts.signers ?? 1);
    const draft = {
      source: null,
      schedule: opts.schedule ?? SCHEDULE,
      start_on: null,
      finish_on: null,
      signers: names.map((name) => ({ name, email: `${name.slice(0, 3).toLowerCase()}-${randomUUID().slice(0, 8)}@example.test` })),
      include_insurance: false,
      trade_partner_ids: [],
    };
    const client = await as(office);
    const contract = (await p.one(client.query<{ id: string }>("select public.save_contract_draft($1, $2::jsonb) as id", [job, JSON.stringify(draft)]))).id;
    const revision = (await p.one(client.query<{ id: string }>("select public.prepare_contract($1) as id", [contract]))).id;
    const { r } = await p.one(
      client.query<{ r: { requests: SentContract["requests"] } }>("select public.finish_contract_send($1, $2, $3) as r", [revision, await storedPdf("contract"), SHA]),
    );
    return { owner, office, job, contract, revision, requests: r.requests };
  }

  async function sign(sent: SentContract): Promise<Homeowner[]> {
    const homeowners: Homeowner[] = [];
    for (const r of sent.requests.filter((x) => x.role === "homeowner")) {
      const who = await login(r.email ?? "");
      await who.client.query("select public.redeem_signing_link($1)", [r.link_key]);
      await who.client.query("select public.sign_document($1, $2, 'Dana Miller', 'typed', null, $3::jsonb)", [r.id, SHA, JSON.stringify({ [INITIALED]: "DM" })]);
      homeowners.push(who);
    }
    await (await as(sent.owner)).query("select public.sign_document($1, $2, 'John Osborn', 'typed')", [sent.requests.find((x) => x.role === "owner")?.id, SHA]);
    return homeowners;
  }

  async function execute(sent: SentContract): Promise<void> {
    await admin().query("select public.finish_contract_execution($1, $2, $3)", [sent.revision, await storedPdf("contract"), "c".repeat(64)]);
  }

  async function executedContract(opts: { schedule?: ScheduleItem[]; signers?: number } = {}): Promise<ExecutedContract> {
    const sent = await sentContract(opts);
    const homeowners = await sign(sent);
    await execute(sent);
    return { ...sent, homeowners };
  }

  async function bill(actor: string, contract: string, sort: number): Promise<string> {
    return (await p.one((await as(actor)).query<{ id: string }>("select public.bill_payment($1, $2::smallint) as id", [contract, sort]))).id;
  }

  /** Prepare, PDF, finish, as sendInvoice does. */
  async function sendInvoice(actor: string, invoice: string): Promise<{ view: Record<string, unknown>; file: string }> {
    const client = await as(actor);
    const { view } = await p.one(client.query<{ view: Record<string, unknown> }>("select public.prepare_invoice_send($1) as view", [invoice]));
    const file = await storedPdf("invoice");
    await client.query("select public.finish_invoice_send($1, $2::date, $3, $4)", [invoice, view.day, file, SHA]);
    return { view, file };
  }

  /** Runs one statement as the server key, the way the cron and the webhook call the database. */
  async function asServer<T extends Record<string, unknown>>(sql: string, values: unknown[] = []): Promise<T[]> {
    await admin().query("set role service_role");
    try {
      return (await admin().query<T>(sql, values)).rows;
    } finally {
      await admin().query("reset role");
    }
  }

  return { company, storedPdf, sentContract, sign, execute, executedContract, bill, sendInvoice, asServer };
}
