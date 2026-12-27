import { describe, expect, it } from "vitest";
import { commitAmount, draftOf, formFromCard, formTotalCents, scheduleState, whyNotSend, type PriceChoice, type ScheduleRow } from "~/lib/contract-form";
import type { ContractCard } from "~/lib/contracts";

const CHOICE: PriceChoice = {
  versionId: "v2",
  number: 2,
  title: "Kitchen remodel",
  sections: [
    { id: "s1", name: "Cabinets", recommendedOptionId: "o1", options: [{ id: "o1", name: "Standard", priceCents: 1000000 }, { id: "o2", name: "Better", priceCents: 1195000 }] },
    { id: "s2", name: "Demolition", recommendedOptionId: "o3", options: [{ id: "o3", name: "Standard", priceCents: 145000 }] },
  ],
};

function card(over: Partial<ContractCard> = {}): ContractCard {
  return {
    customer: { name: "Dana Miller", email: "dana@example.test" },
    proposal: {
      id: "p1",
      versionId: "v2",
      versionNumber: 2,
      title: "Kitchen remodel",
      totalCents: 2048000,
      priceView: "option_totals",
      picks: {},
      acceptanceKind: "homeowner",
      paymentSchedule: null,
      timing: null,
    },
    versions: [{ id: "v2", number: 2, title: "Kitchen remodel", totalCents: 2048000 }],
    tradePartners: [{ id: "t1", name: "Keystone Plumbing", trade: "Plumbing" }],
    insuranceSet: true,
    depositRules: null,
    templateSaved: true,
    messagesOn: true,
    contract: null,
    ...over,
  };
}
const saved = (draft: NonNullable<ContractCard["contract"]>["draft"]): ContractCard["contract"] => ({
  id: "c1",
  status: "draft",
  draft,
  draftSavedAt: null,
  emailHeld: false,
  emailQueuedAt: null,
  withdrawn: null,
  executedAt: null,
  cancelled: null,
  revision: null,
  signers: [],
  deliveries: [],
});
const row = (key: string, amount: string, over: Partial<ScheduleRow> = {}): ScheduleRow => ({ key, name: key, amount, percent: null, dueKind: "on_signing", dueOn: "", stage: "", ...over });

describe("prepare contract form", () => {
  it("starts from the customer, the company's insurance and the trade partners on the job", () => {
    const form = formFromCard(card(), []);
    expect(form.signers.map((s) => [s.name, s.email])).toEqual([["Dana Miller", "dana@example.test"]]);
    expect(form.includeInsurance).toBe(true);
    expect(form.tradePartnerIds).toEqual(["t1"]);
    expect(form.source).toBeNull();
    expect(form.rows).toHaveLength(1);
  });

  it("comes back as it was saved, without trade partners who have left the job", () => {
    const form = formFromCard(
      card({
        contract: saved({
          source: null,
          schedule: [{ name: "Deposit", amountCents: 682667, dueKind: "at_stage", dueOn: null, stage: "Cabinets set" }],
          startOn: "2027-02-08",
          finishOn: null,
          signers: [{ name: "Sam Miller", email: "sam@example.test" }],
          includeInsurance: false,
          tradePartnerIds: ["t1", "gone"],
        }),
      }),
      [],
    );
    expect(form.rows[0]).toMatchObject({ name: "Deposit", amount: "$6,826.67", dueKind: "at_stage", stage: "Cabinets set" });
    expect([form.startOn, form.finishOn, form.includeInsurance, form.tradePartnerIds]).toEqual(["2027-02-08", "", false, ["t1"]]);
    expect(form.signers.map((s) => s.name)).toEqual(["Sam Miller"]);
  });

  it("prices a job won with no proposal from the options agreed, starting at the recommended ones", () => {
    const won = card({ proposal: null });
    const form = formFromCard(won, [CHOICE]);
    expect(form.source).toEqual({ version: "v2", picks: { s1: "o1" } });
    expect(formTotalCents(won, form, [CHOICE])).toBe(1145000);
    expect(formTotalCents(won, { ...form, source: { version: "v2", picks: { s1: "o2" } } }, [CHOICE])).toBe(1340000);
    expect(formTotalCents(won, { ...form, source: { version: "v2", picks: {} } }, [CHOICE])).toBeNull();
    expect(formTotalCents(card(), form, [CHOICE])).toBe(2048000);
  });

  it("turns a percent into dollars, and percents that make 100 add up to the cent", () => {
    const thirds = [row("a", "33.33%"), row("b", "33.33%"), row("c", "33.34 %")];
    const done = thirds.reduce((rows, r) => commitAmount(rows, r.key, 2048000), thirds);
    expect(done.map((r) => r.amount)).toEqual(["$6,825.98", "$6,825.98", "$6,828.04"]);
    expect(scheduleState(done, 2048000).leftCents).toBe(0);
    expect(commitAmount([row("a", "1234.5")], "a", 2048000)[0]?.amount).toBe("$1,234.50");
    expect(commitAmount([row("a", "about half")], "a", 2048000)[0]?.amount).toBe("about half");
    // A dollar amount typed over a percent is no longer a percent.
    const typed = commitAmount(done.map((r) => (r.key === "a" ? { ...r, amount: "5000" } : r)), "a", 2048000);
    expect(typed[0]).toMatchObject({ amount: "$5,000.00", percent: null });
    expect(typed[1]?.amount).toBe("$6,825.98");
  });

  it("says what is left, what is over and when it adds up", () => {
    const state = (amount: string) => scheduleState([row("a", amount)], 2048000).text;
    expect(state("$20,479.99")).toBe("$0.01 left to schedule");
    expect(state("$20,480.01")).toBe("$0.01 over the price");
    expect(state("$20,480.00")).toBe("Adds up to the price");
    expect(state("lots")).toBe("Check the amounts");
  });

  it("Send waits for the price, the schedule and the contract template", () => {
    const form = { ...formFromCard(card(), []), rows: [row("Deposit", "$20,480.00")] };
    expect(whyNotSend(card(), form, [])).toBeNull();
    expect(whyNotSend(card(), { ...form, rows: [row("Deposit", "$20,479.99")] }, [])).toBe("$0.01 left to schedule");
    expect(whyNotSend(card({ templateSaved: false }), form, [])).toMatch(/template/);
    expect(whyNotSend(card({ proposal: null, versions: [] }), { ...form, source: null }, [])).toMatch(/version/);
  });

  it("posts cents and only the due field that applies; an amount it can't read stops it", () => {
    const form = { ...formFromCard(card(), []), rows: [row("Deposit", "$6,826.67", { dueKind: "on_date", dueOn: "2027-03-26", stage: "left over" }), row("Rest", "")] };
    const draft = draftOf(form);
    expect(draft?.schedule).toEqual([
      { name: "Deposit", amountCents: 682667, dueKind: "on_date", dueOn: "2027-03-26", stage: null },
      { name: "Rest", amountCents: 0, dueKind: "on_signing", dueOn: null, stage: null },
    ]);
    expect([draft?.startOn, draft?.finishOn, draft?.source]).toEqual([null, null, null]);
    expect(draftOf({ ...form, rows: [row("Deposit", "lots")] })).toBeNull();
  });
});
