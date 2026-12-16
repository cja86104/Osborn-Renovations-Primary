// 0039 on a throwaway Postgres: owner and office read a proposal (preparing included) in the same shape the homeowner
// gets, so Send can draw the PDF from exactly what the page will show (plan Task 6; ledger ruling 0039).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { shapeProposalView } from "~/lib/proposals";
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

describe("the office view of a proposal", () => {
  it("is what the homeowner reads, for every price view", async () => {
    for (const view of ["option_totals", "line_items"]) {
      const office = await fx.person("office");
      const { version } = await p.savedVersion(office);
      const email = `office-view-${view}@example.test`;
      const sent = await p.send(office, version, { email, priceView: view });
      const id = randomUUID();
      await admin().query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
      const home = await database().connectAs(id, [{ method: "otp", timestamp: 1 }]);
      await home.query("select public.redeem_proposal_link($1)", [sent.key]);
      const homeowner = (await p.one(home.query<{ v: unknown }>("select public.proposal_for_homeowner($1) as v", [sent.proposal]))).v;
      const officeView = (await p.one((await fx.as(office)).query<{ v: unknown }>("select public.proposal_for_office($1) as v", [sent.proposal]))).v;
      expect(officeView, view).toEqual(homeowner);
    }
  });

  it("reads a preparing proposal, for owner and office only", async () => {
    const office = await fx.person("office");
    const { version } = await p.savedVersion(office);
    const proposal = await p.prepare(await fx.as(office), version);
    const raw = (await p.one((await fx.as(office)).query<{ v: Record<string, unknown> }>("select public.proposal_for_office($1) as v", [proposal]))).v;
    // A preparing proposal has no sent time yet; the PDF uses the time it is drawn.
    expect(raw.status).toBe("preparing");
    expect(shapeProposalView({ ...raw, status: "open", sent_at: new Date().toISOString() }).sections).toHaveLength(2);
    for (const role of ["crew_lead", "crew", "sub", "homeowner"] as const) {
      expect(await sqlState((await fx.as(await fx.person(role))).query("select public.proposal_for_office($1)", [proposal])), role).toBe("42501");
    }
  });
});
