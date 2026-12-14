// 0034 on a throwaway Postgres: a trade partner company's contact details (owner and office write; the company's own
// people may read their row) and office notes (owner and office only), saved together by save_trade_partner
// (spec docs/superpowers/specs/2026-12-14-trade-partner-details-design.md, Chris 14 Dec 2026).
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

const DETAILS = {
  contact_name: "Pat Rivera",
  phone: "7175550148",
  email: "office@pipes.example",
  address_line1: "221 Walnut Bottom Rd",
  address_line2: "Suite 2",
  city: "Mechanicsburg",
  region: "PA",
  postal_code: "17055",
};
const EMPTY = Object.fromEntries(Object.keys(DETAILS).map((k) => [k, null]));

async function save(
  client: Client,
  company: string | null,
  name: string,
  details: Record<string, string | null> | null,
  notes: string | null,
  trade: string | null = "Plumbing",
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    "select public.save_trade_partner(p_company => $1, p_name => $2, p_trade => $3, p_details => $4::jsonb, p_notes => $5) as id",
    [company, name, trade, details === null ? null : JSON.stringify(details), notes],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("no company id");
  return id;
}

type Stored = Record<string, string | null> & { notes: string | null };
async function stored(companyId: string): Promise<Stored> {
  const { rows } = await database().admin.query<Record<string, string | null>>(
    "select name, trade, status, contact_name, phone, email, address_line1, address_line2, city, region, postal_code from public.sub_companies where id = $1",
    [companyId],
  );
  const { rows: notes } = await database().admin.query<{ body: string }>("select body from public.sub_company_notes where sub_company_id = $1", [
    companyId,
  ]);
  return { ...(rows[0] ?? {}), notes: notes[0]?.body ?? null };
}

async function personAt(companyId: string): Promise<string> {
  const id = await fx.person("sub");
  await database().admin.query("update public.profiles set sub_company_id = $2 where id = $1", [id, companyId]);
  return id;
}

describe("trade partner details and office notes", () => {
  it("saves and clears every detail and the notes in one call", async () => {
    const office = await fx.as(await fx.person("office"));
    const id = await save(office, null, "  Pipes & Co  ", DETAILS, "  Slow to call back\nGood work ");
    expect(await stored(id)).toMatchObject({ name: "Pipes & Co", trade: "Plumbing", status: "active", ...DETAILS, notes: "Slow to call back\nGood work" });
    await save(office, id, "Pipes & Co", { ...EMPTY, phone: "" }, " \n ", null);
    expect(await stored(id)).toMatchObject({ name: "Pipes & Co", trade: null, ...EMPTY, notes: null });
    await save(office, id, "Pipes & Co", null, null);
    expect(await stored(id)).toMatchObject({ ...EMPTY, notes: null });
  });

  it("the company's own person reads its details but no notes; others read neither", async () => {
    const office = await fx.as(await fx.person("office"));
    const id = await save(office, null, "Sparks LLC", DETAILS, "Pay on the 15th");
    const own = await fx.as(await personAt(id));
    const { rows } = await own.query<{ phone: string | null }>("select phone from public.sub_companies where id = $1", [id]);
    expect(rows[0]?.phone).toBe("7175550148");
    const ownNotes = await own.query<{ n: string }>("select count(*) as n from public.sub_company_notes");
    expect(Number(ownNotes.rows[0]?.n)).toBe(0);
    for (const role of ["sub", "crew", "crew_lead", "homeowner"] as const) {
      const other = await fx.as(await fx.person(role));
      const company = await other.query<{ n: string }>("select count(*) as n from public.sub_companies where id = $1", [id]);
      const notes = await other.query<{ n: string }>("select count(*) as n from public.sub_company_notes");
      expect({ role, company: Number(company.rows[0]?.n), notes: Number(notes.rows[0]?.n) }).toEqual({ role, company: 0, notes: 0 });
    }
    const owner = await fx.as(await fx.person("owner"));
    const ownerNotes = await owner.query<{ body: string }>("select body from public.sub_company_notes where sub_company_id = $1", [id]);
    expect(ownerNotes.rows[0]?.body).toBe("Pay on the 15th");
  });

  it("only owner and office can save", async () => {
    const office = await fx.as(await fx.person("office"));
    const id = await save(office, null, "Tile Pros", DETAILS, "Note");
    const sub = await fx.as(await personAt(id));
    const crew = await fx.as(await fx.person("crew_lead"));
    expect(await sqlState(save(sub, id, "Tile Pros", { ...DETAILS, phone: "7175550000" }, "Mine now"))).toBe("42501");
    expect(await sqlState(save(crew, null, "Sneaky Co", null, null))).toBe("42501");
    expect(await sqlState(sub.query("insert into public.sub_company_notes (sub_company_id, body) values ($1, 'x')", [id]))).toBe("42501");
    expect(await sqlState(sub.query("update public.sub_companies set phone = '7175550000' where id = $1", [id]))).toBe("42501");
    expect(await stored(id)).toMatchObject({ phone: "7175550148", notes: "Note" });
  });

  it("owner and office can't add or rename a company directly, only change its status (review M1)", async () => {
    const office = await fx.as(await fx.person("office"));
    const id = await save(office, null, "Direct Co", null, null);
    expect(await sqlState(office.query("insert into public.sub_companies (name, phone) values ('Sneaky', '7175550148')"))).toBe("42501");
    expect(await sqlState(office.query("update public.sub_companies set name = 'Renamed' where id = $1", [id]))).toBe("42501");
    expect(await sqlState(office.query("update public.sub_companies set trade = 'Roofing' where id = $1", [id]))).toBe("42501");
    await office.query("update public.sub_companies set status = 'inactive' where id = $1", [id]);
    expect(await stored(id)).toMatchObject({ name: "Direct Co", status: "inactive" });
  });

  it("bad phone, email and over-long text are refused", async () => {
    const office = await fx.as(await fx.person("office"));
    const id = await save(office, null, "Roof Co", null, null);
    expect(await sqlState(save(office, id, "Roof Co", { ...EMPTY, phone: "555-0148" }, null))).toBe("23514");
    expect(await sqlState(save(office, id, "Roof Co", { ...EMPTY, email: "Office@Roof.example" }, null))).toBe("23514");
    expect(await sqlState(save(office, id, "Roof Co", { ...EMPTY, email: "roof.example" }, null))).toBe("23514");
    expect(await sqlState(save(office, id, "Roof Co", { ...EMPTY, contact_name: "a".repeat(121) }, null))).toBe("23514");
    expect(await sqlState(save(office, id, "Roof Co", { ...EMPTY, postal_code: "1".repeat(21) }, null))).toBe("23514");
    expect(await sqlState(save(office, id, "Roof Co", null, "a".repeat(2001)))).toBe("23514");
    await save(office, id, "Roof Co", null, "😀".repeat(2000));
    expect((await stored(id)).notes).toHaveLength(4000);
  });

  it("editing keeps the status, and an unknown company is refused", async () => {
    const office = await fx.as(await fx.person("office"));
    const id = await save(office, null, "Gone Co", null, null);
    await database().admin.query("update public.sub_companies set status = 'removed' where id = $1", [id]);
    await save(office, id, "Gone Company", DETAILS, null);
    expect(await stored(id)).toMatchObject({ name: "Gone Company", status: "removed", phone: "7175550148" });
    expect(await sqlState(save(office, "00000000-0000-4000-8000-000000000000", "Nobody", null, null))).toBe("P0002");
  });

  it("adding through the function still tells the other owners and office", async () => {
    const officeId = await fx.person("office");
    const otherOffice = await fx.person("office");
    const id = await save(await fx.as(officeId), null, "Notify Co", null, null);
    const { rows } = await database().admin.query<{ recipient_id: string }>(
      "select recipient_id from public.notifications where kind = 'trade_partner_added' and entity_id = $1",
      [id],
    );
    const recipients = rows.map((r) => r.recipient_id);
    expect(recipients).toContain(otherOffice);
    expect(recipients).not.toContain(officeId);
  });

  it("the audit log records the details and the notes, notes keyed by company", async () => {
    const office = await fx.as(await fx.person("office"));
    const id = await save(office, null, "Audit Co", null, null);
    await save(office, id, "Audit Co", DETAILS, "Lockbox at the shop");
    const { rows: company } = await database().admin.query<{ after: { phone?: string } }>(
      "select after from public.audit_log where table_name = 'sub_companies' and row_id = $1 and action = 'update' order by id desc limit 1",
      [id],
    );
    expect(company[0]?.after.phone).toBe("7175550148");
    const { rows: notes } = await database().admin.query<{ after: { body?: string } }>(
      "select after from public.audit_log where table_name = 'sub_company_notes' and row_id = $1 and action = 'insert'",
      [id],
    );
    expect(notes[0]?.after.body).toBe("Lockbox at the shop");
  });
});
