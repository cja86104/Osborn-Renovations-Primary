// 0044 (Task 5) on a throwaway Postgres: the shared signing engine. A document (a contract now; change orders,
// selections and lien waivers later) gets one request per homeowner signer (order 1) and one for an owner (order 2);
// homeowners redeem their emailed link, then sign with initials, a typed or drawn signature and the fingerprint they
// were shown (plan docs/superpowers/plans/2026-12-17-phase-4-contracts.md Task 5; spec §9).
import { randomUUID } from "node:crypto";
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
const admin = () => database().admin;
const SHA = "5f2c8d4e1b9a7c3f60e2d815ab4c9f71e03d6b28c4a5f9170d2e6b83a1c4a91e";
const DRAWING = "M10 20 L30 40 C 40 50 60 50 70 40";

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await admin().query(
    "insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary, trades) values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878', array['Kitchens'])",
  );
});
afterAll(async () => {
  await started?.stop();
});

type Request = { id: string; link_key: string | null; signer_email: string | null; signer_order: number; signer_role: string };
type Result = { ok: boolean; reason: string | null; last: boolean };

/** Opens a document's requests the way the contract functions do (internal: the secret key here). */
async function openDocument(emails: string[], opts: { initials?: string[]; file?: string | null } = {}): Promise<{ document: string; homeowners: Request[]; owner: Request }> {
  const document = randomUUID();
  const signers = emails.map((email, i) => ({ name: `Signer ${String(i + 1)}`, email }));
  const { rows } = await admin().query<Request>(
    "select id, link_key, signer_email, signer_order, signer_role from public.open_signing_requests('contract', $1, $2, $3, $4::jsonb, $5::text[])",
    [document, SHA, opts.file ?? null, JSON.stringify(signers), opts.initials ?? []],
  );
  const owner = rows.find((r) => r.signer_role === "owner");
  if (owner === undefined) throw new Error("no owner request");
  return { document, homeowners: rows.filter((r) => r.signer_role === "homeowner"), owner };
}
async function login(email: string): Promise<{ id: string; client: Client }> {
  const id = randomUUID();
  await admin().query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
  return { id, client: await database().connectAs(id, [{ method: "otp", timestamp: 1 }]) };
}
async function redeem(client: Client, key: string | null): Promise<{ kind: string; document: string; request: string; status: string }> {
  const { rows } = await client.query<{ r: { kind: string; document: string; request: string; status: string } }>("select public.redeem_signing_link($1) as r", [key]);
  const r = rows[0]?.r;
  if (r === undefined) throw new Error("redeem returned nothing");
  return r;
}
function sign(client: Client, request: string, opts: { sha?: string; method?: string; drawing?: string | null; initials?: Record<string, string>; name?: string } = {}) {
  return client.query<{ r: Result }>(
    "select public.sign_document($1, $2, $3, $4, $5, $6::jsonb, '203.0.113.24', 'Safari on iPhone') as r",
    [request, opts.sha ?? SHA, opts.name ?? "Dana Miller", opts.method ?? "typed", opts.drawing ?? null, JSON.stringify(opts.initials ?? {})],
  );
}
async function signed(client: Client, request: string, opts: Parameters<typeof sign>[2] = {}): Promise<Result> {
  const r = (await sign(client, request, opts)).rows[0]?.r;
  if (r === undefined) throw new Error("sign returned nothing");
  return r;
}
const homeowner = (doc: { homeowners: Request[] }, i: number): Request => {
  const r = doc.homeowners[i];
  if (r === undefined) throw new Error(`no homeowner request ${String(i)}`);
  return r;
};

describe("the signing engine", () => {
  it("redeeming as the signer binds the request and grants the file", async () => {
    const file = await fx.file("named_users");
    const doc = await openDocument(["dana-redeem@example.test"], { file: file.id });
    const dana = await login("dana-redeem@example.test");
    const r = await redeem(dana.client, homeowner(doc, 0).link_key);
    expect(r).toEqual({ kind: "contract", document: doc.document, request: homeowner(doc, 0).id, status: "pending" });
    const bound = await admin().query("select user_id from public.signing_requests where id = $1", [homeowner(doc, 0).id]);
    expect(bound.rows[0]).toEqual({ user_id: dana.id });
    const grants = await admin().query("select 1 from public.file_grants where file_id = $1 and user_id = $2", [file.id, dana.id]);
    expect(grants.rows).toHaveLength(1);
    const profile = await admin().query("select role from public.profiles where id = $1", [dana.id]);
    expect(profile.rows[0]).toEqual({ role: "homeowner" });
  });

  it("another email can't redeem", async () => {
    const doc = await openDocument(["dana-other@example.test"]);
    const sam = await login("sam-other@example.test");
    expect(await sqlState(redeem(sam.client, homeowner(doc, 0).link_key))).toBe("42501");
  });

  it("a homeowner signs only after redeeming, and sign twice records once", async () => {
    const doc = await openDocument(["dana-twice@example.test", "sam-twice@example.test"]);
    const dana = await login("dana-twice@example.test");
    expect(await sqlState(sign(dana.client, homeowner(doc, 0).id))).toBe("42501");
    await redeem(dana.client, homeowner(doc, 0).link_key);
    expect(await signed(dana.client, homeowner(doc, 0).id)).toEqual({ ok: true, reason: null, last: false });
    expect(await signed(dana.client, homeowner(doc, 0).id, { name: "Someone Else" })).toEqual({ ok: true, reason: null, last: false });
    const rows = await admin().query<{ typed_name: string; ip: string; user_agent: string; document_sha256: string }>(
      "select typed_name, ip, user_agent, document_sha256 from public.signatures where request_id = $1",
      [homeowner(doc, 0).id],
    );
    expect(rows.rows).toEqual([{ typed_name: "Dana Miller", ip: "203.0.113.24", user_agent: "Safari on iPhone", document_sha256: SHA }]);
  });

  it("signing a voided request is refused", async () => {
    const doc = await openDocument(["dana-void@example.test"]);
    const dana = await login("dana-void@example.test");
    await redeem(dana.client, homeowner(doc, 0).link_key);
    await admin().query("select public.void_signing_requests('contract', $1, 'Revised')", [doc.document]);
    expect(await signed(dana.client, homeowner(doc, 0).id)).toEqual({ ok: false, reason: "voided", last: false });
    expect((await admin().query("select 1 from public.signatures where request_id = $1", [homeowner(doc, 0).id])).rows).toHaveLength(0);
    expect((await redeem(dana.client, homeowner(doc, 0).link_key)).status).toBe("voided");
  });

  it("the owner can't sign before every homeowner, and office can't sign for the owner", async () => {
    const doc = await openDocument(["dana-order@example.test", "sam-order@example.test"]);
    const owner = await fx.as(await fx.person("owner"));
    expect(await signed(owner, doc.owner.id, { name: "John Osborn" })).toEqual({ ok: false, reason: "not_your_turn", last: false });
    const dana = await login("dana-order@example.test");
    await redeem(dana.client, homeowner(doc, 0).link_key);
    await signed(dana.client, homeowner(doc, 0).id);
    expect((await signed(owner, doc.owner.id, { name: "John Osborn" })).reason).toBe("not_your_turn");
    const office = await fx.as(await fx.person("office"));
    expect(await sqlState(sign(office, doc.owner.id, { name: "Office Person" }))).toBe("42501");
  });

  it("a homeowner can't sign the owner's request", async () => {
    const doc = await openDocument(["dana-own@example.test"]);
    const dana = await login("dana-own@example.test");
    await redeem(dana.client, homeowner(doc, 0).link_key);
    await signed(dana.client, homeowner(doc, 0).id);
    expect(await sqlState(sign(dana.client, doc.owner.id))).toBe("42501");
  });

  it("a wrong hash is refused", async () => {
    const doc = await openDocument(["dana-hash@example.test"]);
    const dana = await login("dana-hash@example.test");
    await redeem(dana.client, homeowner(doc, 0).link_key);
    expect(await signed(dana.client, homeowner(doc, 0).id, { sha: "0".repeat(64) })).toEqual({ ok: false, reason: "changed", last: false });
  });

  it("a missing initial is refused", async () => {
    const doc = await openDocument(["dana-init@example.test"], { initials: ["t2", "t3"] });
    const dana = await login("dana-init@example.test");
    await redeem(dana.client, homeowner(doc, 0).link_key);
    expect(await sqlState(sign(dana.client, homeowner(doc, 0).id, { initials: { t2: "DM" } }))).toBe("22023");
    expect(await sqlState(sign(dana.client, homeowner(doc, 0).id, { initials: { t2: "DM", t3: "D1" } }))).toBe("22023");
    expect((await signed(dana.client, homeowner(doc, 0).id, { initials: { t2: "dm", t3: "DM" } })).ok).toBe(true);
    const row = await admin().query<{ initials: Record<string, { initials: string }> }>("select initials from public.signatures where request_id = $1", [homeowner(doc, 0).id]);
    expect(row.rows[0]?.initials.t2?.initials).toBe("DM");
  });

  it("empty and oversized drawings are refused", async () => {
    const doc = await openDocument(["dana-draw@example.test"]);
    const dana = await login("dana-draw@example.test");
    await redeem(dana.client, homeowner(doc, 0).link_key);
    const id = homeowner(doc, 0).id;
    expect(await sqlState(sign(dana.client, id, { method: "drawn", drawing: null }))).toBe("22023");
    expect(await sqlState(sign(dana.client, id, { method: "drawn", drawing: "" }))).toBe("22023");
    expect(await sqlState(sign(dana.client, id, { method: "drawn", drawing: `M0 0 L${"1 ".repeat(10001)}` }))).toBe("22023");
    expect(await sqlState(sign(dana.client, id, { method: "drawn", drawing: "<script>" }))).toBe("22023");
    expect(await sqlState(sign(dana.client, id, { method: "typed", name: " " }))).toBe("22023");
    expect((await signed(dana.client, id, { method: "drawn", drawing: DRAWING })).ok).toBe(true);
  });

  it("signatures can't change", async () => {
    const doc = await openDocument(["dana-frozen@example.test"]);
    const dana = await login("dana-frozen@example.test");
    await redeem(dana.client, homeowner(doc, 0).link_key);
    await signed(dana.client, homeowner(doc, 0).id);
    expect(await sqlState(admin().query("update public.signatures set typed_name = 'Changed' where request_id = $1", [homeowner(doc, 0).id]))).toBe("42501");
    expect(await sqlState(admin().query("update public.signing_requests set document_sha256 = $2 where id = $1", [homeowner(doc, 0).id, "1".repeat(64)]))).toBe("42501");
    expect(await sqlState(admin().query("update public.signing_requests set status = 'pending' where id = $1", [homeowner(doc, 0).id]))).toBe("42501");
  });

  it("last is true only on the final signature, and the owner signs last", async () => {
    const doc = await openDocument(["dana-last@example.test", "sam-last@example.test"]);
    const dana = await login("dana-last@example.test");
    const sam = await login("sam-last@example.test");
    await redeem(dana.client, homeowner(doc, 0).link_key);
    await redeem(sam.client, homeowner(doc, 1).link_key);
    expect((await signed(sam.client, homeowner(doc, 1).id, { name: "Sam Miller" })).last).toBe(false);
    expect((await signed(dana.client, homeowner(doc, 0).id)).last).toBe(false);
    const ownerId = await fx.person("owner");
    expect(await signed(await fx.as(ownerId), doc.owner.id, { name: "John Osborn" })).toEqual({ ok: true, reason: null, last: true });
    const owner = await admin().query("select user_id, status from public.signing_requests where id = $1", [doc.owner.id]);
    expect(owner.rows[0]).toEqual({ user_id: ownerId, status: "signed" });
  });

  it("the first open is recorded once, by the signer only", async () => {
    const doc = await openDocument(["dana-open@example.test"]);
    const dana = await login("dana-open@example.test");
    const other = await login("other-open@example.test");
    expect(await sqlState(other.client.query("select public.record_signing_open($1)", [homeowner(doc, 0).id]))).toBe("42501");
    await redeem(dana.client, homeowner(doc, 0).link_key);
    const first = await dana.client.query<{ r: boolean }>("select public.record_signing_open($1) as r", [homeowner(doc, 0).id]);
    const again = await dana.client.query<{ r: boolean }>("select public.record_signing_open($1) as r", [homeowner(doc, 0).id]);
    expect([first.rows[0]?.r, again.rows[0]?.r]).toEqual([true, false]);
  });

  it("only owner and office read the signing tables", async () => {
    await openDocument(["dana-read@example.test"]);
    for (const role of ["owner", "office"] as const) {
      const client = await fx.as(await fx.person(role));
      expect((await client.query("select id from public.signing_requests")).rows.length, role).toBeGreaterThan(0);
    }
    for (const role of ["crew_lead", "crew", "sub", "homeowner"] as const) {
      const client = await fx.as(await fx.person(role));
      for (const table of ["signing_requests", "signatures", "document_deliveries"]) {
        expect((await client.query(`select 1 from public.${table}`)).rows, `${role} ${table}`).toHaveLength(0);
      }
      expect(await sqlState(client.query("select public.open_signing_requests('contract', gen_random_uuid(), $1, null, '[]'::jsonb, '{}')", [SHA])), `${role} open`).toBe("42501");
    }
  });
});
