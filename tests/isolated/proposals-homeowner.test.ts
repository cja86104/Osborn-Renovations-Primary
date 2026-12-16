// 0038 part 2 on a throwaway Postgres: the homeowner side — opening a proposal's link, reading it (never a cost),
// accepting, declining, asking, and refusing actions on a proposal that is no longer open
// (plan docs/superpowers/plans/2026-12-15-phase-3b-proposals.md Task 3; spec §5–§7).
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { defaultPicks, pickedTotalCents, shapeProposalView } from "~/lib/proposals";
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

/** A login with no profile yet (a homeowner who just signed in by email link), signed in by email link. */
async function newLogin(email: string): Promise<{ id: string; client: Client }> {
  const id = randomUUID();
  await admin().query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
  return { id, client: await database().connectAs(id, [{ method: "otp", timestamp: 1 }]) };
}

async function sentTo(email: string, opts: { priceView?: string } = {}) {
  const office = await fx.person("office");
  const { estimate, version } = await p.savedVersion(office);
  const sent = await p.send(office, version, { email, priceView: opts.priceView ?? null });
  return { office, estimate, ...sent };
}

async function redeem(client: Client, key: string): Promise<string> {
  return (await p.one(client.query<{ id: string }>("select public.redeem_proposal_link($1) as id", [key]))).id;
}

async function read(client: Client, proposal: string): Promise<Record<string, unknown>> {
  return (await p.one(client.query<{ v: Record<string, unknown> }>("select public.proposal_for_homeowner($1) as v", [proposal]))).v;
}

type Result = { ok: boolean; reason?: string; acceptance?: Record<string, unknown> };
async function accept(client: Client, proposal: string, picks: Record<string, string>, total: number, name = "Dana Miller"): Promise<Result> {
  return (
    await p.one(
      client.query<{ r: Result }>(
        "select public.accept_proposal(p_proposal => $1, p_picks => $2::jsonb, p_total_cents => $3, p_typed_name => $4, p_ip => '203.0.113.7', p_user_agent => 'iPhone Safari') as r",
        [proposal, JSON.stringify(picks), total, name],
      ),
    )
  ).r;
}

function allKeys(value: unknown, into: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => allKeys(v, into));
  else if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      into.push(k);
      allKeys(v, into);
    }
  }
  return into;
}

async function staffNotifications(recipient: string, kind: string): Promise<number> {
  const { n } = await p.one(admin().query<{ n: string }>("select count(*) as n from public.notifications where recipient_id = $1 and kind = $2", [recipient, kind]));
  return Number(n);
}

describe("the homeowner side", () => {
  it("redeeming as the recipient grants the proposal and its PDF, no job", async () => {
    const sent = await sentTo("dana1@example.test");
    const home = await newLogin("dana1@example.test");
    expect(await redeem(home.client, sent.key)).toBe(sent.proposal);
    const profile = await p.one(admin().query<{ role: string; display_name: string }>("select role, display_name from public.profiles where id = $1", [home.id]));
    expect(profile).toEqual({ role: "homeowner", display_name: "Dana Miller" });
    const grant = await p.one(admin().query<{ n: string }>("select count(*) as n from public.file_grants where file_id = $1 and user_id = $2", [sent.file, home.id]));
    expect(Number(grant.n)).toBe(1);
    const jobs = await p.one(admin().query<{ n: string }>("select count(*) as n from public.job_members where user_id = $1", [home.id]));
    expect(Number(jobs.n)).toBe(0);
    const canRead = await p.one(home.client.query<{ ok: boolean }>("select public.can_read_file($1) as ok", [sent.file]));
    expect(canRead.ok).toBe(true);
    // A second redeem changes nothing.
    expect(await redeem(home.client, sent.key)).toBe(sent.proposal);
  });

  it("another email can't redeem", async () => {
    const sent = await sentTo("dana2@example.test");
    const other = await newLogin("someone@example.test");
    expect(await sqlState(redeem(other.client, sent.key))).toBe("42501");
    expect(await sqlState(redeem(other.client, "0".repeat(64)))).toBe("22023");
  });

  it("homeowner read has no cost fields and matches the shared shape", async () => {
    for (const view of ["option_totals", "line_items"]) {
      const email = `dana-${view}@example.test`;
      const sent = await sentTo(email, { priceView: view });
      const home = await newLogin(email);
      await redeem(home.client, sent.key);
      const raw = await read(home.client, sent.proposal);
      expect(raw.pdf_file_id, view).toBe(sent.file);
      expect(allKeys(raw).filter((k) => /cost|markup|margin|overhead/i.test(k)), view).toEqual([]);
      // The estimate's notes are office only (Chris, 16 Dec 2026): never on a proposal.
      expect(allKeys(raw).filter((k) => k === "notes"), view).toEqual([]);
      const shaped = shapeProposalView(raw);
      expect(shaped.priceView).toBe(view);
      expect(shaped.sections.map((s) => s.name)).toEqual(["Cabinets", "Demolition"]);
      expect(shaped.recommendedTotalCents).toBe(1195000 + 145000);
      expect(pickedTotalCents(shaped, defaultPicks(shaped))).toBe(1340000);
      expect(shaped.address).toBe("418 Walnut St, Carlisle, PA");
      const better = shaped.sections[0]?.options[1];
      expect(better?.includes).toEqual([
        { description: "Shaker cabinets, maple", allowanceCents: null },
        { description: "Hardware allowance", allowanceCents: 29000 },
      ]);
      if (view === "line_items") {
        expect(shaped.sections[1]?.options[0]?.lines?.map((l) => l.priceCents)).toEqual([165000, -20000]);
      } else {
        expect(better?.lines).toBeUndefined();
      }
    }
  });

  it("a homeowner reads only their own proposals, by email link only", async () => {
    const sent = await sentTo("dana3@example.test");
    const home = await newLogin("dana3@example.test");
    await redeem(home.client, sent.key);
    const stranger = await fx.as(await fx.person("homeowner"));
    expect(await sqlState(read(stranger, sent.proposal))).toBe("42501");
    const { rows } = await stranger.query("select * from public.my_proposals()");
    expect(rows).toHaveLength(0);
    const mine = await home.client.query<{ id: string; status: string; expired: boolean }>("select id, status, expired from public.my_proposals()");
    expect(mine.rows).toEqual([{ id: sent.proposal, status: "open", expired: false }]);
    const password = await database().connectAs(home.id, [{ method: "password", timestamp: 1 }]);
    expect(await sqlState(read(password, sent.proposal))).toBe("42501");
    for (const role of ["crew_lead", "crew", "sub"] as const) {
      expect(await sqlState(read(await fx.as(await fx.person(role)), sent.proposal)), role).toBe("42501");
    }
  });

  it("first open notifies once", async () => {
    const sent = await sentTo("dana4@example.test");
    const home = await newLogin("dana4@example.test");
    await redeem(home.client, sent.key);
    await home.client.query("select public.record_proposal_open($1)", [sent.proposal]);
    await home.client.query("select public.record_proposal_open($1)", [sent.proposal]);
    expect(await staffNotifications(sent.office, "proposal_opened")).toBe(1);
    expect((await p.proposalRow(sent.proposal)).first_opened_at).not.toBeNull();
  });

  it("accept twice records once", async () => {
    const sent = await sentTo("dana5@example.test");
    const home = await newLogin("dana5@example.test");
    await redeem(home.client, sent.key);
    const raw = shapeProposalView(await read(home.client, sent.proposal));
    const picks = { [raw.sections[0]?.id ?? ""]: raw.sections[0]?.options[2]?.id ?? "" };
    const first = await accept(home.client, sent.proposal, picks, 1680000 + 145000);
    expect(first.ok).toBe(true);
    const second = await accept(home.client, sent.proposal, picks, 1680000 + 145000);
    expect(second).toEqual(first);
    const row = await p.one(
      admin().query<{ n: string; total: string; ip: string; name: string }>(
        "select count(*) over () as n, total_cents as total, ip, typed_name as name from public.proposal_acceptances where proposal_id = $1",
        [sent.proposal],
      ),
    );
    expect(row).toEqual({ n: "1", total: "1825000", ip: "203.0.113.7", name: "Dana Miller" });
    expect((await p.proposalRow(sent.proposal)).status).toBe("accepted");
    expect(await staffNotifications(sent.office, "proposal_accepted")).toBe(1);
  });

  it("wrong total, a missing pick, a foreign option or no name is refused", async () => {
    const sent = await sentTo("dana6@example.test");
    const home = await newLogin("dana6@example.test");
    await redeem(home.client, sent.key);
    const raw = shapeProposalView(await read(home.client, sent.proposal));
    const cab = raw.sections[0];
    const demo = raw.sections[1];
    if (cab === undefined || demo === undefined) throw new Error("fixture");
    const best = { [cab.id]: cab.options[2]?.id ?? "" };
    expect(await sqlState(accept(home.client, sent.proposal, best, 1))).toBe("22023");
    expect(await sqlState(accept(home.client, sent.proposal, {}, 1825000))).toBe("22023");
    expect(await sqlState(accept(home.client, sent.proposal, { [cab.id]: demo.options[0]?.id ?? "" }, 1825000))).toBe("22023");
    expect(await sqlState(accept(home.client, sent.proposal, best, 1825000, "   "))).toBe("22023");
    expect((await p.proposalRow(sent.proposal)).status).toBe("open");
  });

  it("expires at the end of the company day", async () => {
    const sent = await sentTo("dana7@example.test");
    const home = await newLogin("dana7@example.test");
    await redeem(home.client, sent.key);
    const raw = shapeProposalView(await read(home.client, sent.proposal));
    const picks = defaultPicks(raw);
    await admin().query("update public.proposals set expires_on = public.company_today() - 1 where id = $1", [sent.proposal]);
    expect(await accept(home.client, sent.proposal, picks, 1340000)).toEqual({ ok: false, reason: "expired" });
    expect(shapeProposalView(await read(home.client, sent.proposal)).expired).toBe(true);
    await admin().query("update public.proposals set expires_on = public.company_today() where id = $1", [sent.proposal]);
    expect((await accept(home.client, sent.proposal, picks, 1340000)).ok).toBe(true);
  });

  it("accepting a replaced proposal is refused and tells the office", async () => {
    const sent = await sentTo("dana8@example.test");
    const home = await newLogin("dana8@example.test");
    await redeem(home.client, sent.key);
    const raw = shapeProposalView(await read(home.client, sent.proposal));
    const second = await p.savedVersion(sent.office, sent.estimate, "Kitchen remodel, revised");
    const newer = await p.send(sent.office, second.version, { email: "dana8@example.test" });
    expect(await accept(home.client, sent.proposal, defaultPicks(raw), 1340000)).toEqual({ ok: false, reason: "replaced" });
    const events = await p.one(admin().query<{ n: string }>("select count(*) as n from public.proposal_events where proposal_id = $1 and kind = 'stale_attempt'", [sent.proposal]));
    expect(Number(events.n)).toBe(1);
    expect(await staffNotifications(sent.office, "proposal_stale_attempt")).toBe(1);
    // The same recipient can open the newer one straight away.
    const old = shapeProposalView(await read(home.client, sent.proposal));
    expect(old.status).toBe("replaced");
    expect(old.newerProposalId).toBe(newer.proposal);
    expect(shapeProposalView(await read(home.client, newer.proposal)).status).toBe("open");
  });

  it("withdrawn and declined can't be accepted; declined can still ask", async () => {
    const one = await sentTo("dana9@example.test");
    const home = await newLogin("dana9@example.test");
    await redeem(home.client, one.key);
    const raw = shapeProposalView(await read(home.client, one.proposal));
    const declined = await p.one(home.client.query<{ r: Result }>("select public.decline_proposal($1, $2) as r", [one.proposal, "  Went with another bid  "]));
    expect(declined.r.ok).toBe(true);
    expect((await p.proposalRow(one.proposal)).status).toBe("declined");
    expect(await staffNotifications(one.office, "proposal_declined")).toBe(1);
    expect(await accept(home.client, one.proposal, defaultPicks(raw), 1340000)).toEqual({ ok: false, reason: "declined" });
    const asked = await p.one(home.client.query<{ r: Result }>("select public.ask_proposal_question($1, $2) as r", [one.proposal, "Could the Best counters work?"]));
    expect(asked.r.ok).toBe(true);
    expect(await staffNotifications(one.office, "proposal_question")).toBe(1);
    const bodies = await admin().query<{ kind: string; body: string | null }>("select kind, body from public.proposal_events where proposal_id = $1 order by created_at", [one.proposal]);
    expect(bodies.rows).toEqual([
      { kind: "declined", body: "Went with another bid" },
      // Accepting after declining is an action on a proposal that is no longer open (spec §6.5).
      { kind: "stale_attempt", body: null },
      { kind: "question", body: "Could the Best counters work?" },
    ]);

    const two = await sentTo("dana10@example.test");
    const home2 = await newLogin("dana10@example.test");
    await redeem(home2.client, two.key);
    await (await fx.as(two.office)).query("select public.withdraw_proposal($1)", [two.proposal]);
    expect(await accept(home2.client, two.proposal, defaultPicks(raw), 1340000)).toEqual({ ok: false, reason: "withdrawn" });
    expect(await sqlState(home2.client.query("select public.ask_proposal_question($1, $2)", [two.proposal, " "]))).toBe("22023");
  });

  it("a declined reason and a question keep to their lengths", async () => {
    const sent = await sentTo("dana11@example.test");
    const home = await newLogin("dana11@example.test");
    await redeem(home.client, sent.key);
    expect(await sqlState(home.client.query("select public.decline_proposal($1, $2)", [sent.proposal, "x".repeat(1001)]))).toBe("22023");
    expect(await sqlState(home.client.query("select public.ask_proposal_question($1, $2)", [sent.proposal, "x".repeat(2001)]))).toBe("22023");
  });

  it("a staff account can't redeem a proposal link", async () => {
    const sent = await sentTo("dana12@example.test");
    const crewId = await fx.person("crew");
    await admin().query("update auth.users set email = 'dana12@example.test' where id = $1", [crewId]);
    expect(await sqlState(redeem(await fx.as(crewId), sent.key))).toBe("22023");
  });
});
