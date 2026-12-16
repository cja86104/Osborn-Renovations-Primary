import { describe, expect, it } from "vitest";
import { defaultPicks, PRICE_VIEW_LABELS, pickedTotalCents, ProposalShapeError, shapeProposalView } from "~/lib/proposals";
import { raw } from "./support/proposal-fixture";

describe("proposal shaping", () => {
  it("labels both price views", () => {
    expect(PRICE_VIEW_LABELS).toEqual({ option_totals: "One price per option", line_items: "Every line with its price" });
  });

  it("totals the recommended picks", () => {
    const view = shapeProposalView(raw("option_totals"));
    expect(pickedTotalCents(view, defaultPicks(view))).toBe(2048000);
  });

  it("totals Best and Best", () => {
    const view = shapeProposalView(raw("option_totals"));
    expect(pickedTotalCents(view, { cab: "cab-best", ctr: "ctr-best" })).toBe(2755000);
  });

  it("has no total while a choice section has no pick", () => {
    const view = shapeProposalView(raw("option_totals"));
    expect(pickedTotalCents(view, { cab: "cab-best" })).toBeNull();
  });

  it("has no total for an option from another section", () => {
    const view = shapeProposalView(raw("option_totals"));
    expect(pickedTotalCents(view, { cab: "ctr-best", ctr: "ctr-best" })).toBeNull();
  });

  it("marks one-option sections fixed and needs no pick for them", () => {
    const view = shapeProposalView(raw("option_totals"));
    expect(view.sections.map((s) => s.fixed)).toEqual([false, false, true, true]);
    expect(Object.keys(defaultPicks(view))).toEqual(["cab", "ctr"]);
  });

  it("no cost keys at any depth", () => {
    for (const key of ["cost_cents", "unit_cost_cents", "markup_bps", "margin_bps", "overhead_bps"]) {
      const payload = raw("line_items");
      const sections = payload.sections as { options: { lines: Record<string, unknown>[] }[] }[];
      const line = sections[0]?.options[1]?.lines[0];
      if (line === undefined) throw new Error("fixture");
      line[key] = 1;
      expect(() => shapeProposalView(payload), key).toThrow(ProposalShapeError);
    }
    const top = raw("option_totals");
    top.cost_cents = 1;
    expect(() => shapeProposalView(top)).toThrow(ProposalShapeError);
  });

  it("gives option totals no lines", () => {
    const view = shapeProposalView(raw("option_totals"));
    expect(view.sections.every((s) => s.options.every((o) => o.lines === undefined))).toBe(true);
    expect(view.sections[0]?.options[1]?.includes).toEqual([
      { description: "Shaker cabinets, maple", allowanceCents: null },
      { description: "Hardware allowance", allowanceCents: 29000 },
    ]);
  });

  it("keeps credit lines negative in the every-line view", () => {
    const view = shapeProposalView(raw("line_items"));
    const credit = view.sections[2]?.options[0]?.lines?.[1];
    expect(credit).toEqual({ description: "Keep existing range hood", qtyMilli: 1000, unit: "lump_sum", kind: "credit", priceCents: -20000, specialOrder: false });
  });

  it("refuses an every-line payload without lines", () => {
    const payload = raw("option_totals");
    payload.price_view = "line_items";
    expect(() => shapeProposalView(payload)).toThrow(ProposalShapeError);
  });

  it("refuses an unknown price view or a malformed field", () => {
    const a = raw("option_totals");
    a.price_view = "everything";
    expect(() => shapeProposalView(a)).toThrow(ProposalShapeError);
    const b = raw("option_totals");
    b.recommended_total_cents = "2048000";
    expect(() => shapeProposalView(b)).toThrow(ProposalShapeError);
  });

  it("carries the PDF's file id, or null when there is none", () => {
    expect(shapeProposalView(raw("option_totals")).pdfFileId).toBe("f0000000-0000-4000-8000-000000000001");
    expect(shapeProposalView({ ...raw("option_totals"), pdf_file_id: null }).pdfFileId).toBeNull();
  });

  it("carries status, expiry and an acceptance", () => {
    const payload = raw("option_totals");
    payload.status = "accepted";
    payload.acceptance = { kind: "homeowner", picks: { cab: "cab-better", ctr: "ctr-better" }, total_cents: 2048000, typed_name: "Dana Miller", accepted_at: "2026-12-18T00:42:00Z" };
    const view = shapeProposalView(payload);
    expect(view.status).toBe("accepted");
    expect(view.expired).toBe(false);
    expect(view.acceptance).toEqual({ kind: "homeowner", picks: { cab: "cab-better", ctr: "ctr-better" }, totalCents: 2048000, typedName: "Dana Miller", acceptedAt: "2026-12-18T00:42:00Z" });
  });
});
