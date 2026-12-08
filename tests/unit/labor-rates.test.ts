import { describe, expect, it } from "vitest";
import { currentRateIds } from "~/lib/labor-rates";

const rates = [
  { id: "a", role: "crew", effective_from: "2026-01-01" },
  { id: "b", role: "crew", effective_from: "2026-06-01" },
  { id: "c", role: "crew", effective_from: "2027-01-01" },
  { id: "d", role: "crew_lead", effective_from: "2026-12-08" },
  { id: "e", role: "office", effective_from: "2026-12-09" },
] as const;

describe("currentRateIds", () => {
  it("picks, per role, the latest rate that has started by today", () => {
    expect([...currentRateIds(rates, "2026-12-08")].sort()).toEqual(["b", "d"]);
  });
  it("has no current rate for a role whose only rate starts later", () => {
    expect(currentRateIds(rates, "2026-12-08").has("e")).toBe(false);
  });
});
