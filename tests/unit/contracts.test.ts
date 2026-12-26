import { describe, expect, it } from "vitest";
import {
  type PaymentRow,
  datesText,
  dueText,
  initialKeys,
  numberedTerms,
  percentOf,
  scheduleRemainderCents,
  shapeContractView,
  splitByPercent,
} from "~/lib/contracts";
import { ProposalShapeError } from "~/lib/proposals";
import { rawContract } from "./support/contract-fixture";

const row = (amountCents: number): PaymentRow => ({ name: "Payment", amountCents, dueKind: "on_signing", dueOn: null, stage: null });

describe("contract payment schedule", () => {
  it("the mockup schedule adds up to the price", () => {
    expect(scheduleRemainderCents([row(682667), row(682667), row(682666)], 2048000)).toBe(0);
  });

  it("three typed thirds a cent over are surfaced", () => {
    expect(scheduleRemainderCents([row(682667), row(682667), row(682667)], 2048000)).toBe(-1);
  });

  it("percents that don't make 100 leave a remainder", () => {
    const amounts = splitByPercent(2048000, [33.33, 33.33, 33.33]);
    expect(amounts).toEqual([682598, 682598, 682598]);
    expect(scheduleRemainderCents(amounts.map(row), 2048000)).toBe(206);
  });

  it("splitByPercent puts the remainder on the last row", () => {
    const amounts = splitByPercent(2048000, [33.33, 33.33, 33.34]);
    expect(amounts).toEqual([682598, 682598, 682804]);
    expect(amounts.reduce((a, b) => a + b, 0)).toBe(2048000);
  });

  it("shows a row's share of the price with two decimals", () => {
    expect(percentOf(682667, 2048000)).toBe("33.33");
    expect(percentOf(0, 0)).toBe("0.00");
  });
});

describe("contract shaping", () => {
  it("reads the mockup contract", () => {
    const view = shapeContractView(rawContract());
    expect(view.totalCents).toBe(2048000);
    expect(view.parties.homeowners.map((h) => h.name)).toEqual(["Dana Miller", "Sam Miller"]);
    expect(view.schedule[1]).toEqual({ name: "Cabinets installed", amountCents: 682667, dueKind: "at_stage", dueOn: null, stage: "Cabinets set and level" });
    expect(view.sections.every((s) => s.fixed)).toBe(true);
    expect(view.parties.company.insurer).toEqual({ name: "Keystone Mutual", policy: "KM-1" });
  });

  it("refuses a cost key nested in a section", () => {
    const payload = rawContract();
    const sections = payload.sections as { options: Record<string, unknown>[] }[];
    const option = sections[0]?.options[0];
    if (option === undefined) throw new Error("fixture");
    option.unit_cost_cents = 1;
    expect(() => shapeContractView(payload)).toThrow(ProposalShapeError);
  });

  it("returns the marked terms as initial keys", () => {
    const view = shapeContractView(rawContract());
    expect(initialKeys(view)).toEqual(["t1", "t2", "t3", "warranty"]);
    expect(initialKeys({ ...view, terms: view.terms.map((t) => (t.key === "t1" ? { ...t, initial: false } : t)) })).toEqual(["t2", "t3", "warranty"]);
  });
});

describe("contract wording", () => {
  it("says when each payment is due", () => {
    const row = { name: "Deposit", amountCents: 100, dueKind: "on_signing" as const, dueOn: null, stage: null };
    expect(dueText(row)).toBe("On signing");
    expect(dueText({ ...row, dueKind: "at_stage", stage: "Cabinets set and level" })).toBe("Cabinets set and level");
    expect(dueText({ ...row, dueKind: "on_date", dueOn: "2027-03-26" })).toBe("Mar 26, 2027");
  });
  it("gives the dates it has, and nothing when it has none", () => {
    expect(datesText({ startOn: "2027-02-08", finishOn: "2027-03-26" })).toBe("Work starts about Feb 8, 2027 and finishes about Mar 26, 2027.");
    expect(datesText({ startOn: null, finishOn: "2027-03-26" })).toBe("Work finishes about Mar 26, 2027.");
    expect(datesText({ startOn: null, finishOn: null })).toBeNull();
  });
  it("numbers the terms, with an older contract's separate warranty last and never initialed", () => {
    const term = { key: "a", title: "Scope of work", text: "x", initial: true };
    expect(numberedTerms({ terms: [term], warrantyTerms: null }).map((t) => [t.heading, t.initial])).toEqual([["1 · Scope of work", true]]);
    expect(numberedTerms({ terms: [term], warrantyTerms: "One year." }).map((t) => [t.heading, t.text, t.initial])).toEqual([
      ["1 · Scope of work", "x", true],
      ["2 · Warranty", "One year.", false],
    ]);
  });
});
