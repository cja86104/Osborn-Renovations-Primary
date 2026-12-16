// Shared steps for the Phase 3B proposal tests (plan docs/superpowers/plans/2026-12-15-phase-3b-proposals.md):
// a lead with a saved estimate version, a ready proposal PDF, and send = prepare + finish, the way the server sends.
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import type { IsolatedDatabase } from "./postgres";

type Line = Record<string, string | number | boolean | null>;
type Section = { name: string; recommended_option_index: number; options: { name: string; lines: Line[] }[] };

export function proposalSteps(database: () => IsolatedDatabase, as: (userId: string) => Promise<Client>) {
  const admin = () => database().admin;

  async function one<T>(run: Promise<{ rows: T[] }>): Promise<T> {
    const { rows } = await run;
    const row = rows[0];
    if (row === undefined) throw new Error("no row returned");
    return row;
  }

  let codeId: string | undefined;
  async function code(): Promise<string> {
    if (codeId !== undefined) return codeId;
    codeId = (await one(admin().query<{ id: string }>("insert into public.cost_codes (code, name) values ('PROP', 'Proposal tests') returning id"))).id;
    return codeId;
  }

  async function line(description: string, unitCostCents: number, kind: "item" | "allowance" | "credit" = "item"): Promise<Line> {
    return {
      kind,
      item_kind: kind === "item" ? "material" : null,
      description,
      unit: kind === "item" ? "each" : "lump_sum",
      qty_milli: 1000,
      unit_cost_cents: unitCostCents,
      markup_bps: 0,
      cost_code_id: await code(),
      special_order: false,
      special_order_note: null,
      source_item_id: null,
      source_assembly_id: null,
      assembly_group: null,
      archived_source: false,
    };
  }

  /** Cabinets Good/Better/Best (840000/1195000/1680000, Better recommended) and a fixed Demolition (145000). */
  async function kitchen(): Promise<Section[]> {
    return [
      {
        name: "Cabinets",
        recommended_option_index: 1,
        options: [
          { name: "Good", lines: [await line("Painted shaker cabinets", 840000)] },
          { name: "Better", lines: [await line("Shaker cabinets, maple", 1166000), await line("Hardware allowance", 29000, "allowance")] },
          { name: "Best", lines: [await line("Custom inset cabinets", 1680000)] },
        ],
      },
      {
        name: "Demolition",
        recommended_option_index: 0,
        options: [{ name: "Standard", lines: [await line("Demolition and haul-away", 165000), await line("Keep range hood", 20000, "credit")] }],
      },
    ];
  }

  async function newLead(actorId: string, opts: { name?: string; email?: string } = {}): Promise<{ lead: string; customer: string }> {
    const client = await as(actorId);
    const lead = (
      await one(
        client.query<{ id: string }>(
          `select public.create_lead(p_customer_name => $2, p_phone => '7175550148', p_email => $4, p_address => $3,
             p_description => 'Kitchen remodel', p_source => 'repeat_customer', p_owner => $1, p_next_step => 'Call back',
             p_next_step_due => now() + interval '1 day') as id`,
          [actorId, opts.name ?? "Dana Miller", JSON.stringify({ address_line1: "418 Walnut St", city: "Carlisle", region: "PA" }), opts.email ?? null],
        ),
      )
    ).id;
    const { customer_id } = await one(admin().query<{ customer_id: string }>("select customer_id from public.leads where id = $1", [lead]));
    return { lead, customer: customer_id };
  }

  async function stamp(estimateId: string): Promise<Date> {
    return (await one(admin().query<{ at: Date }>("select draft_saved_at as at from public.estimates where id = $1", [estimateId]))).at;
  }

  /** A lead with an estimate and its version 1 (or a further version when called again with the estimate). */
  async function savedVersion(actorId: string, estimateId?: string, title = "Kitchen remodel"): Promise<{ estimate: string; version: string }> {
    const client = await as(actorId);
    let estimate = estimateId;
    if (estimate === undefined) {
      const { lead } = await newLead(actorId);
      estimate = (await one(client.query<{ id: string }>("select public.start_estimate(p_lead => $1) as id", [lead]))).id;
    }
    await client.query(
      "select public.save_estimate_draft(p_estimate => $1, p_expected => $2, p_title => $3, p_sections => $4::jsonb, p_exclusions => 'Appliances', p_notes => null)",
      [estimate, await stamp(estimate), title, JSON.stringify(await kitchen())],
    );
    const version = (
      await one(client.query<{ id: string }>("select public.save_estimate_version(p_estimate => $1, p_expected => $2) as id", [estimate, await stamp(estimate)]))
    ).id;
    return { estimate, version };
  }

  /** Saves the kitchen draft under a new title (an unsaved change against the latest version). */
  async function changeDraft(actorId: string, estimateId: string, title: string): Promise<void> {
    await (await as(actorId)).query(
      "select public.save_estimate_draft(p_estimate => $1, p_expected => $2, p_title => $3, p_sections => $4::jsonb, p_exclusions => 'Appliances', p_notes => null)",
      [estimateId, await stamp(estimateId), title, JSON.stringify(await kitchen())],
    );
  }

  /** A ready proposal PDF as the server stores it (named_users, document_kind estimate). */
  async function pdf(uploadedBy: string | null = null): Promise<{ id: string; path: string }> {
    const id = randomUUID();
    const path = `${id}/proposal.pdf`;
    await admin().query(
      `insert into public.files (id, bucket, path, audience, status, mime_type, byte_size, sha256, document_kind, uploaded_by)
       values ($1, 'private-files', $2, 'named_users', 'ready', 'application/pdf', 1000, $3, 'estimate', $4)`,
      [id, path, "b".repeat(64), uploadedBy],
    );
    return { id, path };
  }

  type SendOpts = { email?: string; priceView?: string | null; schedule?: string | null; timing?: string | null; expiresOn?: string | null };

  async function prepare(client: Client, versionId: string, opts: SendOpts = {}): Promise<string> {
    return (
      await one(
        client.query<{ id: string }>(
          `select public.prepare_proposal(p_version => $1, p_email => $2, p_price_view => $3, p_payment_schedule => $4,
             p_timing => $5, p_expires_on => $6::date) as id`,
          [versionId, opts.email ?? "dana@example.test", opts.priceView ?? null, opts.schedule ?? null, opts.timing ?? null, opts.expiresOn ?? null],
        ),
      )
    ).id;
  }

  async function finish(client: Client, proposalId: string, fileId: string): Promise<string> {
    return (await one(client.query<{ key: string }>("select public.finish_proposal(p_proposal => $1, p_pdf_file => $2) as key", [proposalId, fileId]))).key;
  }

  /** Prepare + PDF + finish, as sendProposal does. */
  async function send(actorId: string, versionId: string, opts: SendOpts = {}): Promise<{ proposal: string; key: string; file: string }> {
    const client = await as(actorId);
    const proposal = await prepare(client, versionId, opts);
    const file = await pdf(actorId);
    const key = await finish(client, proposal, file.id);
    return { proposal, key, file: file.id };
  }

  async function proposalRow(id: string): Promise<Record<string, unknown>> {
    return one(admin().query<Record<string, unknown>>("select * from public.proposals where id = $1", [id]));
  }

  return { one, newLead, savedVersion, changeDraft, pdf, prepare, finish, send, proposalRow, stamp };
}
