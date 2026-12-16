// The office side of proposals (Phase 3B Task 8): the Proposal card's status label, the picks line, the Send preview
// built from a saved version, and the default expiry date.
import { describe, expect, it } from "vitest";
import type { VersionDetail, VersionLine } from "~/lib/estimates";
import {
  defaultExpiryOn,
  picksText,
  previewFromVersion,
  proposalStatusLabel,
  shapeProposalView,
} from "~/lib/proposals";
import { raw } from "./support/proposal-fixture";

function line(description: string, kind: VersionLine["kind"], priceCents: number): VersionLine {
  return {
    kind,
    itemKind: kind === "item" ? "material" : null,
    description,
    unit: "each",
    qtyMilli: 2000,
    unitCostCents: 100,
    markupBps: 2500,
    costCodeId: null,
    specialOrder: kind === "item",
    specialOrderNote: null,
    sourceItemId: null,
    sourceAssemblyId: null,
    assemblyGroup: null,
    archivedSource: false,
    costCodeCode: null,
    costCodeName: null,
    lineCostCents: 200,
    linePriceCents: priceCents,
  };
}

const version: VersionDetail = {
  id: "v1",
  number: 3,
  label: null,
  savedAt: "2026-12-16T12:00:00Z",
  savedBy: null,
  title: "Kitchen remodel",
  defaultMarkupBps: 2500,
  overheadBps: 1000,
  costCents: 9000,
  priceCents: 13400,
  lowPriceCents: 12000,
  highPriceCents: 18250,
  estimateId: "e1",
  exclusions: "Permits",
  notes: "Thanks",
  sections: [
    {
      name: "Cabinets",
      recommendedOptionIndex: 1,
      options: [
        { name: "Good", costCents: 1, priceCents: 8400, lines: [line("Painted shaker", "item", 8400)] },
        { name: "Better", costCents: 1, priceCents: 11950, lines: [line("Maple shaker", "item", 11450), line("Hardware", "allowance", 500)] },
      ],
    },
    { name: "Demolition", recommendedOptionIndex: 0, options: [{ name: "Standard", costCents: 1, priceCents: 1450, lines: [line("Haul-away", "item", 1450)] }] },
  ],
};

describe("proposal status label", () => {
  it("names open proposals by what happened", () => {
    expect(proposalStatusLabel({ status: "open", expired: false, firstOpenedAt: null })).toBe("Sent");
    expect(proposalStatusLabel({ status: "open", expired: false, firstOpenedAt: "2026-12-16T01:05:00Z" })).toBe("Opened");
    expect(proposalStatusLabel({ status: "open", expired: true, firstOpenedAt: "2026-12-16T01:05:00Z" })).toBe("Expired");
  });

  it("names closed proposals by their status", () => {
    expect(proposalStatusLabel({ status: "accepted", expired: false, firstOpenedAt: null })).toBe("Accepted");
    expect(proposalStatusLabel({ status: "declined", expired: false, firstOpenedAt: null })).toBe("Declined");
    expect(proposalStatusLabel({ status: "replaced", expired: false, firstOpenedAt: null })).toBe("Replaced");
    expect(proposalStatusLabel({ status: "withdrawn", expired: false, firstOpenedAt: null })).toBe("Withdrawn");
  });
});

describe("picks text", () => {
  it("names each choice section's pick and leaves fixed sections out", () => {
    const view = shapeProposalView(raw("option_totals"));
    expect(picksText(view.sections, { cab: "cab-better", ctr: "ctr-best" })).toBe("Cabinets · Better · Countertops · Best");
  });

  it("skips a section whose pick is not one of its options", () => {
    const view = shapeProposalView(raw("option_totals"));
    expect(picksText(view.sections, { cab: "ctr-best", ctr: "ctr-good" })).toBe("Countertops · Good");
  });
});

describe("Send preview from a saved version", () => {
  const preview = previewFromVersion(version, { customerName: "Dana Miller", address: "12 Elm St, Carlisle, PA" });

  it("carries the version's sections, options and totals", () => {
    expect(preview.title).toBe("Kitchen remodel");
    expect(preview.versionNumber).toBe(3);
    expect(preview.recommendedTotalCents).toBe(13400);
    expect(preview.lowTotalCents).toBe(12000);
    expect(preview.highTotalCents).toBe(18250);
    expect(preview.exclusions).toBe("Permits");
    expect(preview.sections.map((s) => [s.name, s.fixed, s.options.map((o) => o.name)])).toEqual([
      ["Cabinets", false, ["Good", "Better"]],
      ["Demolition", true, ["Standard"]],
    ]);
    const cabinets = preview.sections[0];
    expect(cabinets?.recommendedOptionId).toBe(cabinets?.options[1]?.id);
  });

  it("lists what each option includes, with allowance prices, and every line with its price", () => {
    const better = preview.sections[0]?.options[1];
    expect(better?.includes).toEqual([
      { description: "Maple shaker", allowanceCents: null },
      { description: "Hardware", allowanceCents: 500 },
    ]);
    expect(better?.lines).toEqual([
      { description: "Maple shaker", qtyMilli: 2000, unit: "each", kind: "item", priceCents: 11450, specialOrder: true },
      { description: "Hardware", qtyMilli: 2000, unit: "each", kind: "allowance", priceCents: 500, specialOrder: false },
    ]);
  });

  it("gives every section and option its own id", () => {
    const ids = preview.sections.flatMap((s) => [s.id, ...s.options.map((o) => o.id)]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("carries no cost, markup, margin or overhead", () => {
    expect(JSON.stringify(preview)).not.toMatch(/cost|markup|margin|overhead/i);
  });

  it("leaves the estimate's office-only notes out", () => {
    expect(preview).not.toHaveProperty("notes");
    expect(JSON.stringify(preview)).not.toContain("Thanks");
  });
});

describe("default expiry date", () => {
  it("adds the setting's days to the company's today", () => {
    expect(defaultExpiryOn("2026-12-16", 30)).toBe("2027-01-15");
    expect(defaultExpiryOn("2027-02-27", 2)).toBe("2027-03-01");
  });
});
